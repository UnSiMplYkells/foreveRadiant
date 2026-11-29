-- =============================================================
-- Migration: Fix RLS recursion & permissive policies, sync products
--            sequence, filter KPIs/trends to paid orders, revoke anon
--            execute on privileged SECURITY DEFINER RPCs
-- =============================================================

-- ─── 1. SECURITY DEFINER ROLE HELPERS (NO RLS RECURSION) ───
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT COALESCE(
    (
      SELECT (role = 'admin')
      FROM public.users
      WHERE user_id = auth.uid()
      LIMIT 1
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT COALESCE(
    (
      SELECT role
      FROM public.users
      WHERE user_id = auth.uid()
      LIMIT 1
    ),
    'customer'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_my_role() FROM PUBLIC, anon;

-- Defense-in-depth trigger preventing non-admins from changing their role
CREATE OR REPLACE FUNCTION public.prevent_non_admin_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permission denied: cannot modify user role.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_non_admin_role_change ON public.users;
CREATE TRIGGER trg_prevent_non_admin_role_change
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_non_admin_role_change();

-- ─── 2. DROP ALL LEFTOVER / RECURSIVE / PERMISSIVE POLICIES ──
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('users', 'orders', 'order_items', 'cart', 'products')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- ─── 3. USERS TABLE POLICIES ────────────────────────────────
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_select_own_or_admin"
  ON public.users FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "users_insert_own"
  ON public.users FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (role = 'customer' OR public.is_admin())
  );

CREATE POLICY "users_update_own_no_role"
  ON public.users FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (
    public.is_admin()
    OR (auth.uid() = user_id AND role = public.get_my_role())
  );

CREATE POLICY "users_delete_admin_only"
  ON public.users FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ─── 4. ORDERS & ORDER_ITEMS POLICIES ───────────────────────
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "orders_select_own_or_admin"
  ON public.orders FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

CREATE POLICY "orders_insert_own"
  ON public.orders FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "orders_update_own_or_admin"
  ON public.orders FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "order_items_select_own_or_admin"
  ON public.order_items FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

CREATE POLICY "order_items_insert_own"
  ON public.order_items FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

-- ─── 5. CART POLICIES ───────────────────────────────────────
ALTER TABLE public.cart ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cart_manage_own"
  ON public.cart FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ─── 6. PRODUCTS POLICIES ───────────────────────────────────
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "products_select_public"
  ON public.products FOR SELECT
  USING (true);

CREATE POLICY "products_insert_admin_only"
  ON public.products FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "products_update_admin_only"
  ON public.products FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "products_delete_admin_only"
  ON public.products FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ─── 7. SYNC PRODUCTS ID SEQUENCE ───────────────────────────
SELECT setval(
  pg_get_serial_sequence('products', 'id'),
  COALESCE((SELECT MAX(id) FROM public.products), 1)
);

-- ─── 8. FIX ADMIN KPI & TRENDS RPCS (PAID ORDERS ONLY) ──────
CREATE OR REPLACE FUNCTION public.get_admin_kpis()
RETURNS TABLE (
  total_revenue numeric,
  total_orders bigint,
  average_order_value numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator privileges required.';
  END IF;

  RETURN QUERY
  SELECT
    COALESCE(SUM(o.total_price), 0)::numeric AS total_revenue,
    COUNT(o.id)::bigint AS total_orders,
    COALESCE(ROUND(AVG(o.total_price), 2), 0)::numeric AS average_order_value
  FROM public.orders o
  WHERE o.created_at >= (CURRENT_DATE - INTERVAL '29 days')
    AND (
      o.is_paid = true
      OR lower(coalesce(o.payment_status, '')) = 'paid'
      OR lower(coalesce(o.status, '')) IN ('paid', 'shipped', 'delivered')
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_sales_trends()
RETURNS TABLE (
  sale_date text,
  formatted_date text,
  daily_revenue numeric,
  orders_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator privileges required.';
  END IF;

  RETURN QUERY
  WITH date_series AS (
    SELECT generate_series(
      (CURRENT_DATE - INTERVAL '29 days')::date,
      CURRENT_DATE::date,
      '1 day'::interval
    )::date AS day
  ),
  daily_sales AS (
    SELECT
      created_at::date AS order_day,
      COALESCE(SUM(total_price), 0) AS revenue,
      COUNT(id) AS orders_count
    FROM public.orders
    WHERE created_at >= (CURRENT_DATE - INTERVAL '29 days')
      AND (
        is_paid = true
        OR lower(coalesce(payment_status, '')) = 'paid'
        OR lower(coalesce(status, '')) IN ('paid', 'shipped', 'delivered')
      )
    GROUP BY created_at::date
  )
  SELECT
    TO_CHAR(ds.day, 'YYYY-MM-DD') AS sale_date,
    TO_CHAR(ds.day, 'Mon DD') AS formatted_date,
    COALESCE(s.revenue, 0)::numeric AS daily_revenue,
    COALESCE(s.orders_count, 0)::bigint AS orders_count
  FROM date_series ds
  LEFT JOIN daily_sales s ON ds.day = s.order_day
  ORDER BY ds.day ASC;
END;
$$;

-- ─── 9. REVOKE PUBLIC & ANON ACCESS FROM PRIVILEGED SECURITY DEFINER RPCS
DO $$
DECLARE
  fn_sig text;
  privileged_fns text[] := ARRAY[
    'public.get_admin_kpis()',
    'public.get_sales_trends()',
    'public.process_order_checkout(text, jsonb)',
    'public.restore_order_inventory(jsonb)',
    'public.handle_payment_webhook(text, text, text, text, jsonb, jsonb)',
    'public.admin_confirm_order_payment(text, text)',
    'public.redeem_promo_code(text)',
    'public.has_user_purchased_product(uuid, bigint)'
  ];
  trigger_fns text[] := ARRAY[
    'public.handle_new_user()',
    'public.trigger_order_confirmation_email()',
    'public.prevent_non_admin_role_change()',
    'public.check_review_verified_buyer()',
    'public.check_order_payment_before_fulfillment()'
  ];
BEGIN
  FOREACH fn_sig IN ARRAY privileged_fns
  LOOP
    IF to_regprocedure(fn_sig) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn_sig);
    END IF;
  END LOOP;

  IF to_regprocedure('public.handle_payment_webhook(text, text, text, text, jsonb, jsonb)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.handle_payment_webhook(text, text, text, text, jsonb, jsonb) FROM authenticated;
    GRANT EXECUTE ON FUNCTION public.handle_payment_webhook(text, text, text, text, jsonb, jsonb) TO service_role;
  END IF;

  FOREACH fn_sig IN ARRAY trigger_fns
  LOOP
    IF to_regprocedure(fn_sig) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn_sig);
    END IF;
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.get_admin_kpis() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_sales_trends() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.process_order_checkout(text, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.restore_order_inventory(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.redeem_promo_code(text) TO authenticated, service_role;
DO $$
BEGIN
  IF to_regprocedure('public.admin_confirm_order_payment(text, text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.admin_confirm_order_payment(text, text) TO authenticated;
  END IF;
  IF to_regprocedure('public.has_user_purchased_product(uuid, bigint)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.has_user_purchased_product(uuid, bigint) TO authenticated;
  END IF;
END $$;

-- Tighten reviews insert policy so anon role cannot attempt direct inserts
DROP POLICY IF EXISTS "Insert reviews" ON public.reviews;
CREATE POLICY "Insert reviews"
  ON public.reviews FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND product_id IS NOT NULL AND rating >= 1 AND rating <= 5);

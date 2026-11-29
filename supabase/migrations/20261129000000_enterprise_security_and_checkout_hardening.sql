-- Migration: 20261129000000_enterprise_security_and_checkout_hardening.sql
-- Description: Move checkout creation & promo redemption strictly server-side, revoke client execute on payment/inventory RPCs, eliminate reviewer PII leak & review spoofing, harden avatars storage bucket/policies, authenticate pg_net -> send-email with Vault secret, relocate pg_net extension, and add strict CHECK constraints.

-- ─── 1. VAULT SECRET ACCESSOR (SERVICE_ROLE ONLY) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.get_internal_secret(p_name text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_secret text;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin')
     AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Permission denied: internal secrets require service_role privilege.';
  END IF;

  SELECT decrypted_secret
  INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = p_name
  ORDER BY created_at DESC
  LIMIT 1;

  RETURN v_secret;
END;
$$;

REVOKE ALL ON FUNCTION public.get_internal_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_internal_secret(text) TO service_role;

-- ─── 2. MOVE pg_net OUT OF public SCHEMA & AUTHENTICATE ORDER EMAIL TRIGGER ────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_net' AND n.nspname = 'public'
  ) THEN
    DROP EXTENSION pg_net;
    CREATE EXTENSION pg_net WITH SCHEMA extensions;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_net relocation skipped cleanly: %', SQLERRM;
  CREATE EXTENSION IF NOT EXISTS pg_net;
END $$;

CREATE OR REPLACE FUNCTION public.trigger_order_confirmation_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, net
AS $$
DECLARE
  v_items jsonb;
  v_payload jsonb;
  v_project_ref text;
  v_functions_url text;
  v_anon_key text;
  v_email_secret text;
BEGIN
  IF (TG_OP = 'INSERT' AND (NEW.is_paid = true OR NEW.status = 'paid')) OR
     (TG_OP = 'UPDATE' AND (
       ((OLD.is_paid IS DISTINCT FROM true) AND NEW.is_paid = true) OR
       ((OLD.status IS DISTINCT FROM 'paid') AND NEW.status = 'paid')
     )) THEN

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'name', oi.product_name,
          'quantity', oi.product_quantity,
          'price', oi.product_price,
          'size', oi.product_size_ml
        )
      ),
      '[]'::jsonb
    )
    INTO v_items
    FROM public.order_items oi
    WHERE oi.order_id = NEW.order_id;

    v_payload := jsonb_build_object(
      'email', NEW.email,
      'fullName', NEW.full_name,
      'orderId', NEW.order_id,
      'totalPrice', NEW.total_price,
      'shippingAddress', NEW.shipping_address,
      'subject', 'Your Forever Radiant Order Receipt #' || NEW.order_id,
      'message', 'Thank you for your purchase! Your order has been confirmed and is being prepared.',
      'order_items', v_items
    );

    v_project_ref := COALESCE(
      nullif(current_setting('app.settings.project_ref', true), ''),
      'dncqfwbhphbhudkwerlt'
    );

    v_functions_url := 'https://' || v_project_ref || '.supabase.co/functions/v1/send-email';

    v_anon_key := COALESCE(
      nullif(current_setting('app.settings.service_role_key', true), ''),
      nullif(current_setting('app.settings.anon_key', true), ''),
      ''
    );

    v_email_secret := COALESCE(
      nullif(public.get_internal_secret('INTERNAL_EMAIL_SECRET'), ''),
      ''
    );

    BEGIN
      PERFORM net.http_post(
        url := v_functions_url,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || v_anon_key,
          'x-email-secret', v_email_secret
        ),
        body := v_payload,
        timeout_milliseconds := 5000
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Failed to enqueue order email notification for order %: %', NEW.order_id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
END;
$$;

-- ─── 3. SERVER-SIDE VERIFIED ORDER CREATION RPC ───────────────────────────────
CREATE OR REPLACE FUNCTION public.create_verified_order(
  p_cart_item_ids bigint[],
  p_shipping_address text,
  p_zip_code text,
  p_contact text,
  p_promo_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid;
  v_user_email text;
  v_full_name text;
  v_ship_to text;
  v_zip text;
  v_contact text;
  v_promo_clean text;
  v_requested_count int;
  v_matched_count int := 0;
  v_cart record;
  v_product record;
  v_size_clean text;
  v_base_price numeric;
  v_unit_price numeric;
  v_subtotal numeric := 0;
  v_promo record;
  v_validated_promo text := NULL;
  v_discount_amount numeric := 0;
  v_total_price numeric := 0;
  v_order_id text;
  v_order_row record;
  v_stock_check record;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to place an order.';
  END IF;

  IF p_cart_item_ids IS NULL OR COALESCE(array_length(p_cart_item_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Please select items to order in your cart.';
  END IF;

  SELECT COUNT(DISTINCT id) INTO v_requested_count
  FROM unnest(p_cart_item_ids) AS id;

  v_ship_to := TRIM(COALESCE(p_shipping_address, ''));
  IF char_length(v_ship_to) < 5 THEN
    RAISE EXCEPTION 'Shipping address must be at least 5 characters.';
  END IF;

  v_zip := TRIM(COALESCE(p_zip_code, ''));
  IF v_zip !~ '^\d{6}$' THEN
    RAISE EXCEPTION 'Zipcode must be exactly 6 digits.';
  END IF;

  v_contact := TRIM(regexp_replace(COALESCE(p_contact, ''), '[\s\-()]', '', 'g'));
  IF v_contact !~ '^\+?[0-9]{10,15}$' THEN
    RAISE EXCEPTION 'Contact number must be between 10 and 15 digits.';
  END IF;

  SELECT
    u.email,
    COALESCE(
      NULLIF(TRIM(u.raw_user_meta_data->>'fullName'), ''),
      NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''),
      NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
      'Valued Customer'
    )
  INTO v_user_email, v_full_name
  FROM auth.users u
  WHERE u.id = v_user_id;

  CREATE TEMP TABLE tmp_verified_order_items (
    cart_id bigint,
    product_id bigint,
    product_name text,
    quantity int,
    size_label text,
    unit_price numeric
  ) ON COMMIT DROP;

  FOR v_cart IN
    SELECT c.id AS cart_id, c.product_id, c.quantity::int AS quantity, c.size
    FROM public.cart c
    WHERE c.user_id = v_user_id
      AND c.id = ANY(p_cart_item_ids)
    ORDER BY c.product_id ASC, c.id ASC
  LOOP
    v_matched_count := v_matched_count + 1;

    IF v_cart.quantity IS NULL OR v_cart.quantity <= 0 THEN
      RAISE EXCEPTION 'Cart item quantity must be positive.';
    END IF;

    SELECT id, name, price, discount, available, size::jsonb AS size_json
    INTO v_product
    FROM public.products
    WHERE id = v_cart.product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product ID % is no longer available.', v_cart.product_id;
    END IF;

    v_size_clean := lower(trim(COALESCE(v_cart.size, '')));
    v_base_price := NULL;

    IF v_size_clean <> '' AND v_product.size_json IS NOT NULL AND jsonb_typeof(v_product.size_json) = 'array' THEN
      SELECT (elem->>'price')::numeric
      INTO v_base_price
      FROM jsonb_array_elements(v_product.size_json) elem
      WHERE (
        lower(trim(COALESCE(elem->>'size', ''))) = v_size_clean
        OR lower(trim(COALESCE(elem->>'size', ''))) = v_size_clean || 'ml'
        OR lower(trim(COALESCE(elem->>'size', ''))) = v_size_clean || 'g'
      )
      AND (elem->>'price') ~ '^[0-9]+(\.[0-9]+)?$'
      LIMIT 1;
    END IF;

    v_base_price := COALESCE(NULLIF(v_base_price, 0), v_product.price, 0);
    v_unit_price := ROUND(
      v_base_price * (1.0 - LEAST(GREATEST(COALESCE(v_product.discount, 0), 0), 100) / 100.0),
      2
    );

    IF v_unit_price <= 0 THEN
      RAISE EXCEPTION 'Invalid product price configuration for "%".', v_product.name;
    END IF;

    INSERT INTO tmp_verified_order_items (
      cart_id, product_id, product_name, quantity, size_label, unit_price
    ) VALUES (
      v_cart.cart_id, v_product.id, v_product.name, v_cart.quantity, v_cart.size, v_unit_price
    );

    v_subtotal := v_subtotal + ROUND(v_unit_price * v_cart.quantity, 2);
  END LOOP;

  IF v_matched_count = 0 OR v_matched_count < v_requested_count THEN
    RAISE EXCEPTION 'One or more selected cart items could not be verified.';
  END IF;

  -- Check cumulative stock across variants of the same product
  FOR v_stock_check IN
    SELECT
      t.product_id,
      MAX(p.name) AS product_name,
      MAX(p.available) AS available,
      SUM(t.quantity)::int AS requested_qty
    FROM tmp_verified_order_items t
    JOIN public.products p ON p.id = t.product_id
    GROUP BY t.product_id
  LOOP
    IF COALESCE(v_stock_check.available, 0) < v_stock_check.requested_qty THEN
      RAISE EXCEPTION 'Insufficient stock for "%". Only % remaining.',
        v_stock_check.product_name, COALESCE(v_stock_check.available, 0);
    END IF;
  END LOOP;

  v_subtotal := ROUND(v_subtotal, 2);
  v_promo_clean := UPPER(TRIM(COALESCE(p_promo_code, '')));

  IF v_promo_clean <> '' THEN
    SELECT *
    INTO v_promo
    FROM public.promo_codes
    WHERE UPPER(TRIM(code)) = v_promo_clean
    FOR UPDATE;

    IF NOT FOUND OR NOT v_promo.is_active THEN
      RAISE EXCEPTION 'Promo code "%" is invalid or paused.', v_promo_clean;
    END IF;

    IF v_promo.starts_at IS NOT NULL AND v_promo.starts_at > now() THEN
      RAISE EXCEPTION 'Promo code "%" is not active yet.', v_promo.code;
    END IF;

    IF v_promo.mode = 'timed' AND (v_promo.expires_at IS NULL OR v_promo.expires_at <= now()) THEN
      RAISE EXCEPTION 'Promo code "%" has expired.', v_promo.code;
    END IF;

    IF v_promo.max_uses IS NOT NULL AND v_promo.usage_count >= v_promo.max_uses THEN
      RAISE EXCEPTION 'Promo code "%" has reached its maximum usage limit.', v_promo.code;
    END IF;

    IF v_promo.discount_percent <= 0 OR v_promo.discount_percent >= 100 THEN
      RAISE EXCEPTION 'Invalid promo discount percentage configuration.';
    END IF;

    v_discount_amount := ROUND((v_subtotal * v_promo.discount_percent) / 100.0, 2);
    v_validated_promo := v_promo.code;

    UPDATE public.promo_codes
    SET usage_count = usage_count + 1,
        updated_at = now()
    WHERE id = v_promo.id;
  END IF;

  v_total_price := GREATEST(0, ROUND(v_subtotal - v_discount_amount, 2));
  IF v_total_price <= 0 THEN
    RAISE EXCEPTION 'Promo code cannot reduce order total to ₦0.';
  END IF;

  v_order_id := gen_random_uuid()::text || to_char(now() AT TIME ZONE 'UTC', 'MonDD,YYYYHH24MISS');

  INSERT INTO public.orders (
    user_id,
    order_id,
    total_price,
    status,
    is_paid,
    payment_status,
    inventory_deducted,
    zip_code,
    shipping_address,
    email,
    full_name,
    contact,
    promo_code,
    discount_amount
  ) VALUES (
    v_user_id,
    v_order_id,
    v_total_price,
    'pending',
    false,
    'unpaid',
    false,
    v_zip,
    v_ship_to,
    v_user_email,
    v_full_name,
    v_contact,
    v_validated_promo,
    v_discount_amount
  )
  RETURNING * INTO v_order_row;

  INSERT INTO public.order_items (
    user_id,
    order_id,
    product_id,
    product_name,
    product_quantity,
    product_price,
    product_size_ml
  )
  SELECT
    v_user_id,
    v_order_row.order_id,
    t.product_id,
    t.product_name,
    t.quantity,
    t.unit_price,
    t.size_label
  FROM tmp_verified_order_items t;

  DELETE FROM public.cart
  WHERE user_id = v_user_id
    AND id = ANY(p_cart_item_ids);

  RETURN jsonb_build_object(
    'id', v_order_row.id,
    'order_id', v_order_row.order_id,
    'total_price', v_order_row.total_price,
    'promo_code', v_order_row.promo_code,
    'discount_amount', v_order_row.discount_amount,
    'status', v_order_row.status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_verified_order(bigint[], text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_verified_order(bigint[], text, text, text, text) TO authenticated;

-- ─── 4. HARDEN WEBHOOK HANDLER & LOCK DOWN PRIVILEGED RPCS ────────────────────
CREATE OR REPLACE FUNCTION public.handle_payment_webhook(
  p_idempotency_key text,
  p_provider text,
  p_event_type text,
  p_order_id text,
  p_payload jsonb,
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_status text;
  v_order record;
  v_order_items_json jsonb;
BEGIN
  SELECT status INTO v_existing_status
  FROM public.payment_events
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'duplicate', true,
      'status', v_existing_status,
      'message', 'Webhook event already processed or currently processing'
    );
  END IF;

  INSERT INTO public.payment_events (
    idempotency_key, provider, event_type, order_id, payload, status
  ) VALUES (
    p_idempotency_key, p_provider, p_event_type, p_order_id, p_payload, 'processing'
  );

  IF p_order_id IS NOT NULL AND p_order_id <> '' THEN
    SELECT *
    INTO v_order
    FROM public.orders
    WHERE order_id = p_order_id
       OR (p_order_id ~ '^[0-9]+$' AND id = p_order_id::bigint)
    FOR UPDATE;
  END IF;

  IF p_items IS NOT NULL AND jsonb_array_length(p_items) > 0 THEN
    PERFORM public.process_order_checkout(p_order_id, p_items);
  ELSIF v_order.id IS NOT NULL THEN
    IF v_order.inventory_deducted IS NOT TRUE THEN
      SELECT jsonb_agg(
        jsonb_build_object(
          'product_id', oi.product_id,
          'quantity', oi.product_quantity
        )
      )
      INTO v_order_items_json
      FROM public.order_items oi
      WHERE oi.order_id = v_order.order_id
        AND oi.product_id IS NOT NULL;

      IF v_order_items_json IS NOT NULL AND jsonb_array_length(v_order_items_json) > 0 THEN
        PERFORM public.deduct_inventory_batch(v_order_items_json);
      END IF;
    END IF;

    UPDATE public.orders
    SET is_paid = true,
        payment_status = 'paid',
        paid_at = COALESCE(paid_at, now()),
        payment_method = COALESCE(payment_method, p_provider),
        inventory_deducted = true,
        status = CASE
          WHEN lower(COALESCE(status, '')) IN ('not paid', 'pending') OR status IS NULL THEN 'processing'
          ELSE status
        END
    WHERE id = v_order.id;
  END IF;

  UPDATE public.payment_events
  SET status = 'processed',
      processed_at = now()
  WHERE idempotency_key = p_idempotency_key;

  RETURN jsonb_build_object(
    'success', true,
    'duplicate', false,
    'status', 'processed',
    'order_id', COALESCE(v_order.order_id, p_order_id)
  );

EXCEPTION WHEN OTHERS THEN
  UPDATE public.payment_events
  SET status = 'failed',
      error_message = SQLERRM,
      processed_at = now()
  WHERE idempotency_key = p_idempotency_key;

  RAISE;
END;
$$;

-- Revoke direct client execution on privileged payment / stock / promo redemption RPCs
REVOKE ALL ON FUNCTION public.process_order_checkout(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_order_checkout(text, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.restore_order_inventory(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_order_inventory(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.redeem_promo_code(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_promo_code(text) TO service_role;

REVOKE ALL ON FUNCTION public.handle_payment_webhook(text, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_payment_webhook(text, text, text, text, jsonb, jsonb) TO service_role;

-- ─── 5. LOCK DIRECT CLIENT ORDER / ORDER_ITEMS REST MUTATIONS ─────────────────
DROP POLICY IF EXISTS "orders_insert_own" ON public.orders;
DROP POLICY IF EXISTS "Users can insert own orders" ON public.orders;
DROP POLICY IF EXISTS "orders_insert_admin_only" ON public.orders;
CREATE POLICY "orders_insert_admin_only"
  ON public.orders FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "orders_update_own_or_admin" ON public.orders;
DROP POLICY IF EXISTS "Admins can update orders" ON public.orders;
DROP POLICY IF EXISTS "orders_update_admin_only" ON public.orders;
CREATE POLICY "orders_update_admin_only"
  ON public.orders FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "order_items_insert_own" ON public.order_items;
DROP POLICY IF EXISTS "Users can insert own order items" ON public.order_items;
DROP POLICY IF EXISTS "order_items_insert_admin_only" ON public.order_items;
CREATE POLICY "order_items_insert_admin_only"
  ON public.order_items FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- ─── 6. ELIMINATE REVIEWER EMAIL PII & HARDEN REVIEWS + PURCHASE CHECK ────────
UPDATE public.reviews SET user_email = NULL WHERE user_email IS NOT NULL;
ALTER TABLE public.reviews DROP COLUMN IF EXISTS user_email;

CREATE OR REPLACE FUNCTION public.has_user_purchased_product(p_user_id uuid, p_product_id bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_purchased boolean := false;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS NULL OR p_product_id IS NULL THEN
    RETURN false;
  END IF;

  -- Prevent querying another customer's purchase history
  IF NOT public.is_admin() AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN false;
  END IF;

  IF public.is_admin() THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.order_items oi
    JOIN public.orders o ON (oi.order_id = o.order_id OR oi.order_id = o.id::text)
    WHERE (oi.user_id = p_user_id OR o.user_id = p_user_id)
      AND oi.product_id = p_product_id
      AND (
        o.is_paid = true
        OR lower(coalesce(o.status, '')) IN ('paid', 'processing', 'shipped', 'delivered')
      )
  ) INTO v_has_purchased;

  RETURN v_has_purchased;
END;
$$;

REVOKE ALL ON FUNCTION public.has_user_purchased_product(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_user_purchased_product(uuid, bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.protect_review_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NOT public.is_admin() THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.product_id IS DISTINCT FROM OLD.product_id
       OR NEW.is_verified_buyer IS DISTINCT FROM OLD.is_verified_buyer THEN
      RAISE EXCEPTION 'Permission denied: cannot reassign review ownership, product, or verification status.';
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_review_immutable_fields ON public.reviews;
CREATE TRIGGER trg_protect_review_immutable_fields
BEFORE UPDATE
ON public.reviews
FOR EACH ROW
EXECUTE FUNCTION public.protect_review_immutable_fields();

DROP POLICY IF EXISTS "Users update own reviews" ON public.reviews;
CREATE POLICY "Users update own reviews"
  ON public.reviews FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users and admins delete reviews" ON public.reviews;
CREATE POLICY "Users and admins delete reviews"
  ON public.reviews FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

-- ─── 7. HARDEN AVATARS STORAGE BUCKET & OWNER-SCOPED OBJECT POLICIES ───────────
UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'avatars';

DROP POLICY IF EXISTS "allow access for auth users 1oj01fe_0" ON storage.objects;
DROP POLICY IF EXISTS "allow access for auth users 1oj01fe_1" ON storage.objects;
DROP POLICY IF EXISTS "allow access for auth users 1oj01fe_2" ON storage.objects;
DROP POLICY IF EXISTS "allow access for auth users 1oj01fe_3" ON storage.objects;
DROP POLICY IF EXISTS "Public read for avatars" ON storage.objects;
DROP POLICY IF EXISTS "Users upload own avatar folder" ON storage.objects;
DROP POLICY IF EXISTS "Users update own avatars" ON storage.objects;
DROP POLICY IF EXISTS "Users delete own avatars" ON storage.objects;

CREATE POLICY "Public read for avatars"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'avatars');

CREATE POLICY "Users upload own avatar folder"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users update own avatars"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR owner_id = auth.uid()::text
    )
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users delete own avatars"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR owner_id = auth.uid()::text
    )
  );

-- ─── 8. TABLE-LEVEL DATA INTEGRITY CONSTRAINTS (CHECK) ────────────────────────
ALTER TABLE public.cart DROP CONSTRAINT IF EXISTS cart_quantity_positive_check;
ALTER TABLE public.cart ADD CONSTRAINT cart_quantity_positive_check
  CHECK (quantity > 0 AND quantity <= 50);

ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS order_items_quantity_price_check;
ALTER TABLE public.order_items ADD CONSTRAINT order_items_quantity_price_check
  CHECK (product_quantity > 0 AND product_price >= 0);

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_total_discount_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_total_discount_check
  CHECK (total_price > 0 AND discount_amount >= 0);

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_price_stock_discount_check;
ALTER TABLE public.products ADD CONSTRAINT products_price_stock_discount_check
  CHECK (price > 0 AND available >= 0 AND discount >= 0 AND discount <= 100);

ALTER TABLE public.promo_codes DROP CONSTRAINT IF EXISTS promo_codes_discount_percent_check;
ALTER TABLE public.promo_codes ADD CONSTRAINT promo_codes_discount_percent_check
  CHECK (discount_percent > 0 AND discount_percent < 100);

ALTER TABLE public.newsletter_subscribers DROP CONSTRAINT IF EXISTS newsletter_subscribers_email_format_check;
ALTER TABLE public.newsletter_subscribers ADD CONSTRAINT newsletter_subscribers_email_format_check
  CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');

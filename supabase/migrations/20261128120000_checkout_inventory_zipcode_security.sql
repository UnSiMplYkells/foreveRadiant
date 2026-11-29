-- Migration: 20261128120000_checkout_inventory_zipcode_security.sql
-- Description: Preserve leading zeros in orders.zip_code, synchronize inventory deduction across admin manual confirmation and checkout RPC with idempotency, and guard orders financial/payment fields against non-admin client tampering.

-- 1. Convert orders.zip_code from numeric to text while restoring 6-digit zero-padded historical zip codes
ALTER TABLE public.orders
ALTER COLUMN zip_code TYPE text
USING CASE
  WHEN zip_code IS NULL THEN NULL
  WHEN length(trunc(zip_code)::text) < 6 THEN LPAD(trunc(zip_code)::text, 6, '0')
  ELSE trunc(zip_code)::text
END;

-- 2. Track one-time inventory deduction cleanly on orders
ALTER TABLE public.orders
ADD COLUMN IF NOT EXISTS inventory_deducted boolean NOT NULL DEFAULT false;

-- Backfill already-paid or already-fulfilled historical orders so stock is never double-deducted
UPDATE public.orders
SET inventory_deducted = true
WHERE is_paid = true
   OR lower(COALESCE(payment_status, '')) = 'paid'
   OR lower(COALESCE(status, '')) IN ('paid', 'processing', 'shipped', 'delivered');

-- 3. Protect sensitive order financial, payment, and fulfillment columns from direct non-admin REST tampering
CREATE OR REPLACE FUNCTION public.protect_order_financial_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Allow trusted SECURITY DEFINER RPCs / postgres / service_role and verified admins
  IF current_user IN ('authenticated', 'anon') AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.is_paid IS TRUE
         OR lower(COALESCE(NEW.payment_status, 'unpaid')) <> 'unpaid'
         OR NEW.paid_at IS NOT NULL
         OR NEW.inventory_deducted IS TRUE
         OR lower(COALESCE(NEW.status, 'pending')) NOT IN ('pending', 'not paid') THEN
        RAISE EXCEPTION 'Permission denied: cannot initialize order with paid, deducted, or fulfilled state.';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.is_paid IS DISTINCT FROM OLD.is_paid
         OR NEW.payment_status IS DISTINCT FROM OLD.payment_status
         OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
         OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
         OR NEW.inventory_deducted IS DISTINCT FROM OLD.inventory_deducted
         OR NEW.total_price IS DISTINCT FROM OLD.total_price
         OR NEW.promo_code IS DISTINCT FROM OLD.promo_code
         OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NEW.order_id IS DISTINCT FROM OLD.order_id THEN
        RAISE EXCEPTION 'Permission denied: cannot modify protected order payment, pricing, or status fields.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_order_financial_fields ON public.orders;

CREATE TRIGGER trg_protect_order_financial_fields
BEFORE INSERT OR UPDATE
ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.protect_order_financial_fields();

-- 4. Internal helper: lock products deterministically and decrement stock atomically
CREATE OR REPLACE FUNCTION public.deduct_inventory_batch(p_items jsonb)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item record;
  v_product_name text;
  v_current_stock int;
  v_items_processed int := 0;
BEGIN
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Item list cannot be empty for inventory deduction';
  END IF;

  FOR v_item IN
    SELECT
      (value->>'product_id')::bigint AS product_id,
      SUM((value->>'quantity')::int)::int AS quantity
    FROM jsonb_array_elements(p_items)
    WHERE value->>'product_id' IS NOT NULL
    GROUP BY (value->>'product_id')::bigint
    ORDER BY (value->>'product_id')::bigint ASC
  LOOP
    IF v_item.quantity <= 0 THEN
      RAISE EXCEPTION 'Quantity for product % must be greater than zero', v_item.product_id;
    END IF;

    -- Pessimistic row lock in deterministic product_id order prevents deadlocks
    SELECT name, available
    INTO v_product_name, v_current_stock
    FROM public.products
    WHERE id = v_item.product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product with ID % does not exist', v_item.product_id;
    END IF;

    IF v_current_stock < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient inventory for "%" (ID: %). Available: %, Requested: %',
        v_product_name, v_item.product_id, v_current_stock, v_item.quantity;
    END IF;

    UPDATE public.products
    SET available = available - v_item.quantity
    WHERE id = v_item.product_id;

    v_items_processed := v_items_processed + 1;
  END LOOP;

  RETURN v_items_processed;
END;
$$;

REVOKE ALL ON FUNCTION public.deduct_inventory_batch(jsonb) FROM PUBLIC, anon, authenticated;

-- 5. Update process_order_checkout with ownership enforcement and idempotent stock deduction
CREATE OR REPLACE FUNCTION public.process_order_checkout(p_order_id text, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order record;
  v_order_items_json jsonb;
  v_items_processed int := 0;
BEGIN
  IF p_order_id IS NOT NULL AND p_order_id <> '' THEN
    SELECT *
    INTO v_order
    FROM public.orders
    WHERE order_id = p_order_id
       OR (p_order_id ~ '^[0-9]+$' AND id = p_order_id::bigint)
    FOR UPDATE;

    IF FOUND THEN
      IF auth.uid() IS NOT NULL AND NOT public.is_admin() AND v_order.user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Permission denied: cannot verify checkout for another user order.';
      END IF;

      -- Idempotency: skip inventory deduction if already deducted
      IF v_order.inventory_deducted IS TRUE THEN
        UPDATE public.orders
        SET is_paid = true,
            payment_status = 'paid',
            paid_at = COALESCE(paid_at, now()),
            payment_method = COALESCE(payment_method, 'flutterwave'),
            status = CASE
              WHEN lower(COALESCE(status, '')) IN ('not paid', 'pending') OR status IS NULL THEN 'processing'
              ELSE status
            END
        WHERE id = v_order.id;

        RETURN jsonb_build_object(
          'success', true,
          'order_id', v_order.order_id,
          'already_deducted', true,
          'items_processed', 0,
          'message', 'Order already paid and inventory previously updated'
        );
      END IF;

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
    END IF;
  END IF;

  v_items_processed := public.deduct_inventory_batch(
    COALESCE(v_order_items_json, p_items)
  );

  IF v_order.id IS NOT NULL THEN
    UPDATE public.orders
    SET is_paid = true,
        payment_status = 'paid',
        paid_at = COALESCE(paid_at, now()),
        payment_method = COALESCE(payment_method, 'flutterwave'),
        inventory_deducted = true,
        status = CASE
          WHEN lower(COALESCE(status, '')) IN ('not paid', 'pending') OR status IS NULL THEN 'processing'
          ELSE status
        END
    WHERE id = v_order.id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', COALESCE(v_order.order_id, p_order_id),
    'already_deducted', false,
    'items_processed', v_items_processed,
    'message', 'Inventory locked, payment confirmed, and fulfillment started'
  );
END;
$$;

-- 6. Update admin_confirm_order_payment to atomically lock & deduct stock if not yet deducted
CREATE OR REPLACE FUNCTION public.admin_confirm_order_payment(
  p_order_id text,
  p_payment_method text DEFAULT 'manual_bank_transfer'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order record;
  v_order_items_json jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Administrator privileges required.';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE order_id = p_order_id
     OR (p_order_id ~ '^[0-9]+$' AND id = p_order_id::bigint)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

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
      payment_method = p_payment_method,
      inventory_deducted = true,
      status = CASE
        WHEN lower(COALESCE(status, '')) IN ('pending', 'not paid') OR status IS NULL THEN 'processing'
        ELSE status
      END
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_order.order_id,
    'is_paid', true,
    'inventory_deducted', v_order.inventory_deducted,
    'status', v_order.status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_order_checkout(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_confirm_order_payment(text, text) TO authenticated;

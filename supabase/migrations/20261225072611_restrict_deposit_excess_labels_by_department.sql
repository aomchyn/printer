BEGIN;

CREATE OR REPLACE FUNCTION public.deposit_excess_label_stock(
  p_order_id bigint,
  p_qty integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_product_id text;
  v_lot_number text;
  v_department text;
  v_production_date date;
  v_expiry_date date;
  v_quantity integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN
    RAISE EXCEPTION 'Manager permission is required';
  END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Deposit quantity must be positive';
  END IF;

  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;

  SELECT product_id, btrim(lot_number), created_by_department, production_date, expiry_date
  INTO v_product_id, v_lot_number, v_department, v_production_date, v_expiry_date
  FROM public.orders
  WHERE id = p_order_id;

  IF v_product_id IS NULL OR v_lot_number IS NULL THEN
    RAISE EXCEPTION 'Order not found or has no product';
  END IF;

  -- เช็คสิทธิ์แผนกก่อนฝากเข้าคลัง
  IF NOT public.excess_label_department_allowed(v_department) THEN
    RETURN 0;
  END IF;

  INSERT INTO public.excess_label_stock(
    product_id, lot_number, production_date, expiry_date, quantity, updated_at, updated_by
  )
  VALUES (
    v_product_id, v_lot_number, v_production_date, v_expiry_date, p_qty, now(), auth.uid()
  )
  ON CONFLICT (product_id, lot_number) DO UPDATE SET
    quantity = public.excess_label_stock.quantity + p_qty,
    production_date = CASE
      WHEN public.excess_label_stock.deleted_at IS NOT NULL OR public.excess_label_stock.quantity = 0
      THEN EXCLUDED.production_date
      ELSE public.excess_label_stock.production_date
    END,
    expiry_date = CASE
      WHEN public.excess_label_stock.deleted_at IS NOT NULL OR public.excess_label_stock.quantity = 0
      THEN EXCLUDED.expiry_date
      ELSE public.excess_label_stock.expiry_date
    END,
    deleted_at = NULL,
    deleted_by = NULL,
    delete_reason = NULL,
    updated_at = now(),
    updated_by = auth.uid()
  RETURNING quantity, production_date, expiry_date
  INTO v_quantity, v_production_date, v_expiry_date;

  INSERT INTO public.excess_label_transactions(
    product_id, lot_number, production_date, expiry_date, change_qty, source, order_id, created_at, created_by
  )
  VALUES (
    v_product_id, v_lot_number, v_production_date, v_expiry_date, p_qty, 'reconcile_in', p_order_id, now(), auth.uid()
  );

  RETURN v_quantity;
END;
$function$;

COMMIT;
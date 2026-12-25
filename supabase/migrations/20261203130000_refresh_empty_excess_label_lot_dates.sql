BEGIN;

CREATE OR REPLACE FUNCTION public.deposit_excess_label_stock(p_order_id bigint, p_qty integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_product_id text; v_lot_number text; v_production_date date; v_expiry_date date; v_quantity integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN RAISE EXCEPTION 'Manager permission is required'; END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'Deposit quantity must be positive'; END IF;
  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;
  SELECT product_id, btrim(lot_number), production_date, expiry_date INTO v_product_id, v_lot_number, v_production_date, v_expiry_date FROM public.orders WHERE id = p_order_id;
  IF v_product_id IS NULL OR v_lot_number IS NULL THEN RAISE EXCEPTION 'Order not found or has no product'; END IF;
  INSERT INTO public.excess_label_stock(product_id, lot_number, production_date, expiry_date, quantity, updated_at, updated_by) VALUES (v_product_id, v_lot_number, v_production_date, v_expiry_date, p_qty, now(), auth.uid())
  ON CONFLICT (product_id, lot_number) DO UPDATE SET quantity = public.excess_label_stock.quantity + p_qty,
    production_date = CASE WHEN public.excess_label_stock.deleted_at IS NOT NULL OR public.excess_label_stock.quantity = 0 THEN EXCLUDED.production_date ELSE public.excess_label_stock.production_date END,
    expiry_date = CASE WHEN public.excess_label_stock.deleted_at IS NOT NULL OR public.excess_label_stock.quantity = 0 THEN EXCLUDED.expiry_date ELSE public.excess_label_stock.expiry_date END,
    deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now(), updated_by = auth.uid()
  RETURNING quantity, production_date, expiry_date INTO v_quantity, v_production_date, v_expiry_date;
  INSERT INTO public.excess_label_transactions(product_id, lot_number, production_date, expiry_date, change_qty, source, order_id, created_at, created_by) VALUES (v_product_id, v_lot_number, v_production_date, v_expiry_date, p_qty, 'reconcile_in', p_order_id, now(), auth.uid());
  RETURN v_quantity;
END;
$function$;

CREATE OR REPLACE FUNCTION public.adjust_excess_label_stock(p_product_id text, p_lot_number text, p_production_date date, p_expiry_date date, p_change_qty integer, p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_lot_number text; v_id bigint; v_current integer; v_new integer; v_deleted_at timestamptz; v_production_date date; v_expiry_date date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN RAISE EXCEPTION 'Manager permission is required'; END IF;
  IF p_change_qty IS NULL OR p_change_qty = 0 THEN RAISE EXCEPTION 'Change quantity must not be zero'; END IF;
  IF btrim(COALESCE(p_reason, '')) = '' THEN RAISE EXCEPTION 'Reason is required'; END IF;
  v_lot_number := btrim(COALESCE(p_lot_number, ''));
  IF v_lot_number = '' THEN RAISE EXCEPTION 'Lot number is required'; END IF;
  IF p_production_date IS NULL OR p_expiry_date IS NULL THEN RAISE EXCEPTION 'Production date and expiry date are required'; END IF;
  IF p_expiry_date < p_production_date THEN RAISE EXCEPTION 'Expiry date must be on or after production date'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fgcode WHERE id = p_product_id) THEN RAISE EXCEPTION 'Product not found'; END IF;
  SELECT id, quantity, deleted_at, production_date, expiry_date INTO v_id, v_current, v_deleted_at, v_production_date, v_expiry_date FROM public.excess_label_stock WHERE product_id = p_product_id AND lot_number = v_lot_number FOR UPDATE;
  IF v_id IS NULL THEN
    IF p_change_qty < 0 THEN RAISE EXCEPTION 'Excess label stock cannot be negative'; END IF;
    v_new := p_change_qty; v_production_date := p_production_date; v_expiry_date := p_expiry_date;
    INSERT INTO public.excess_label_stock(product_id, lot_number, production_date, expiry_date, quantity, updated_at, updated_by) VALUES (p_product_id, v_lot_number, v_production_date, v_expiry_date, v_new, now(), auth.uid());
  ELSIF v_deleted_at IS NOT NULL THEN
    IF p_change_qty < 0 THEN RAISE EXCEPTION 'Excess label stock cannot be negative'; END IF;
    v_new := p_change_qty; v_production_date := p_production_date; v_expiry_date := p_expiry_date;
    UPDATE public.excess_label_stock SET quantity = v_new, production_date = v_production_date, expiry_date = v_expiry_date, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now(), updated_by = auth.uid() WHERE id = v_id;
  ELSE
    v_new := v_current + p_change_qty;
    IF v_new < 0 THEN RAISE EXCEPTION 'Excess label stock cannot be negative'; END IF;
    IF v_current = 0 AND p_change_qty > 0 THEN
      v_production_date := p_production_date;
      v_expiry_date := p_expiry_date;
    END IF;
    UPDATE public.excess_label_stock SET quantity = v_new, production_date = v_production_date, expiry_date = v_expiry_date, updated_at = now(), updated_by = auth.uid() WHERE id = v_id;
  END IF;
  INSERT INTO public.excess_label_transactions(product_id, lot_number, production_date, expiry_date, change_qty, reason, source, created_at, created_by) VALUES (p_product_id, v_lot_number, v_production_date, v_expiry_date, p_change_qty, btrim(p_reason), 'manual', now(), auth.uid());
  RETURN v_new;
END;
$function$;

COMMIT;

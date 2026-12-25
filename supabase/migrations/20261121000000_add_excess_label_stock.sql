BEGIN;

CREATE TABLE public.excess_label_stock (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id text NOT NULL REFERENCES public.fgcode(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  lot_number text NOT NULL CHECK (btrim(lot_number) <> '' AND lot_number = btrim(lot_number)),
  production_date date NOT NULL,
  expiry_date date NOT NULL CHECK (expiry_date >= production_date),
  quantity integer NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  deleted_by uuid,
  delete_reason text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL DEFAULT auth.uid(),
  CONSTRAINT excess_label_stock_quantity_nonnegative CHECK (quantity >= 0),
  CONSTRAINT excess_label_stock_deleted_quantity_check CHECK (deleted_at IS NULL OR quantity = 0),
  UNIQUE (product_id, lot_number)
);

CREATE TABLE public.excess_label_transactions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id text NOT NULL REFERENCES public.fgcode(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  lot_number text NOT NULL CHECK (btrim(lot_number) <> '' AND lot_number = btrim(lot_number)),
  production_date date NOT NULL,
  expiry_date date NOT NULL CHECK (expiry_date >= production_date),
  change_qty integer NOT NULL,
  reason text,
  source text NOT NULL,
  order_id bigint REFERENCES public.orders(id) ON UPDATE RESTRICT ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  reversed_at timestamptz DEFAULT NULL,
  CONSTRAINT excess_label_transactions_source_check CHECK (source IN ('reconcile_in', 'reconcile_out', 'manual', 'reconcile_reverse', 'delete')),
  CONSTRAINT excess_label_transactions_manual_reason_required CHECK (source <> 'manual' OR btrim(reason) <> ''),
  CONSTRAINT excess_label_transactions_signed_source_check CHECK ((source = 'reconcile_out' AND change_qty < 0) OR (source = 'reconcile_in' AND change_qty > 0) OR (source = 'delete' AND change_qty < 0) OR source IN ('manual', 'reconcile_reverse'))
);

ALTER TABLE public.excess_label_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.excess_label_transactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.excess_label_stock FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.excess_label_transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.excess_label_stock TO authenticated;
GRANT SELECT ON TABLE public.excess_label_transactions TO authenticated;
CREATE POLICY excess_label_stock_select_manager ON public.excess_label_stock FOR SELECT TO authenticated USING (public.is_user_manager());
CREATE POLICY excess_label_transactions_select_manager ON public.excess_label_transactions FOR SELECT TO authenticated USING (public.is_user_manager());
CREATE INDEX excess_label_transactions_order_id_idx ON public.excess_label_transactions (order_id);
CREATE INDEX excess_label_transactions_product_lot_created_at_idx ON public.excess_label_transactions (product_id, lot_number, created_at);

CREATE OR REPLACE FUNCTION public.deduct_excess_label_stock(p_order_id bigint, p_requested_qty integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_product_id text; v_lot_number text; v_available integer; v_used integer; v_production_date date; v_expiry_date date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN RAISE EXCEPTION 'Manager permission is required'; END IF;
  IF p_requested_qty IS NULL OR p_requested_qty < 0 THEN RAISE EXCEPTION 'Requested quantity must be non-negative'; END IF;
  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;
  SELECT product_id, btrim(lot_number) INTO v_product_id, v_lot_number FROM public.orders WHERE id = p_order_id;
  IF v_product_id IS NULL OR v_lot_number IS NULL THEN RAISE EXCEPTION 'Order not found or has no product'; END IF;
  SELECT quantity, production_date, expiry_date INTO v_available, v_production_date, v_expiry_date FROM public.excess_label_stock WHERE product_id = v_product_id AND lot_number = v_lot_number AND deleted_at IS NULL FOR UPDATE;
  IF v_available IS NULL THEN RETURN 0; END IF;
  v_used := LEAST(v_available, p_requested_qty);
  IF v_used > 0 THEN
    UPDATE public.excess_label_stock SET quantity = quantity - v_used, updated_at = now(), updated_by = auth.uid() WHERE product_id = v_product_id AND lot_number = v_lot_number;
    INSERT INTO public.excess_label_transactions(product_id, lot_number, production_date, expiry_date, change_qty, source, order_id, created_at, created_by) VALUES (v_product_id, v_lot_number, v_production_date, v_expiry_date, -v_used, 'reconcile_out', p_order_id, now(), auth.uid());
  END IF;
  RETURN v_used;
END;
$function$;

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
    production_date = CASE WHEN public.excess_label_stock.deleted_at IS NOT NULL THEN EXCLUDED.production_date ELSE public.excess_label_stock.production_date END,
    expiry_date = CASE WHEN public.excess_label_stock.deleted_at IS NOT NULL THEN EXCLUDED.expiry_date ELSE public.excess_label_stock.expiry_date END,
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
    UPDATE public.excess_label_stock SET quantity = v_new, updated_at = now(), updated_by = auth.uid() WHERE id = v_id;
  END IF;
  INSERT INTO public.excess_label_transactions(product_id, lot_number, production_date, expiry_date, change_qty, reason, source, created_at, created_by) VALUES (p_product_id, v_lot_number, v_production_date, v_expiry_date, p_change_qty, btrim(p_reason), 'manual', now(), auth.uid());
  RETURN v_new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_excess_label_for_order(p_order_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_product_id text; v_lot_number text; v_distinct_key_count integer; v_net_change integer; v_production_date date; v_expiry_date date; v_deleted_at timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN RAISE EXCEPTION 'Manager permission is required'; END IF;
  IF p_order_id IS NULL THEN RAISE EXCEPTION 'Order ID is required'; END IF;
  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;
  SELECT count(*) INTO v_distinct_key_count FROM (SELECT DISTINCT product_id, lot_number FROM public.excess_label_transactions WHERE order_id = p_order_id AND source IN ('reconcile_out', 'reconcile_in') AND reversed_at IS NULL AND change_qty <> 0) keys;
  IF v_distinct_key_count > 1 THEN RAISE EXCEPTION 'Order has inconsistent excess label product references'; END IF;
  IF v_distinct_key_count = 0 THEN RETURN; END IF;
  SELECT product_id, lot_number, COALESCE(SUM(change_qty), 0) INTO v_product_id, v_lot_number, v_net_change FROM public.excess_label_transactions WHERE order_id = p_order_id AND source IN ('reconcile_out', 'reconcile_in') AND reversed_at IS NULL AND change_qty <> 0 GROUP BY product_id, lot_number;
  IF v_net_change = 0 THEN UPDATE public.excess_label_transactions SET reversed_at = now() WHERE order_id = p_order_id AND source IN ('reconcile_out', 'reconcile_in') AND reversed_at IS NULL AND change_qty <> 0; RETURN; END IF;
  SELECT production_date, expiry_date, deleted_at INTO v_production_date, v_expiry_date, v_deleted_at FROM public.excess_label_stock WHERE product_id = v_product_id AND lot_number = v_lot_number FOR UPDATE;
  UPDATE public.excess_label_stock SET quantity = quantity - v_net_change, deleted_at = CASE WHEN v_net_change < 0 AND v_deleted_at IS NOT NULL THEN NULL ELSE deleted_at END, deleted_by = CASE WHEN v_net_change < 0 AND v_deleted_at IS NOT NULL THEN NULL ELSE deleted_by END, delete_reason = CASE WHEN v_net_change < 0 AND v_deleted_at IS NOT NULL THEN NULL ELSE delete_reason END, updated_at = now(), updated_by = auth.uid() WHERE product_id = v_product_id AND lot_number = v_lot_number;
  IF NOT FOUND THEN RAISE EXCEPTION 'Excess label stock cannot be negative' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.excess_label_transactions(product_id, lot_number, production_date, expiry_date, change_qty, source, order_id, created_at, created_by) VALUES (v_product_id, v_lot_number, v_production_date, v_expiry_date, -v_net_change, 'reconcile_reverse', p_order_id, now(), auth.uid());
  UPDATE public.excess_label_transactions SET reversed_at = now() WHERE order_id = p_order_id AND source IN ('reconcile_out', 'reconcile_in') AND reversed_at IS NULL AND change_qty <> 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_excess_label_lot(p_stock_id bigint, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_product_id text; v_lot_number text; v_production_date date; v_expiry_date date; v_quantity integer; v_deleted_at timestamptz; v_reason text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN RAISE EXCEPTION 'Manager permission is required'; END IF;
  v_reason := btrim(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'Reason is required'; END IF;
  SELECT product_id, lot_number, production_date, expiry_date, quantity, deleted_at INTO v_product_id, v_lot_number, v_production_date, v_expiry_date, v_quantity, v_deleted_at FROM public.excess_label_stock WHERE id = p_stock_id FOR UPDATE;
  IF v_product_id IS NULL THEN RAISE EXCEPTION 'Lot not found'; END IF;
  IF v_deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Lot already deleted'; END IF;
  IF v_quantity > 0 THEN INSERT INTO public.excess_label_transactions(product_id, lot_number, production_date, expiry_date, change_qty, reason, source, created_at, created_by) VALUES (v_product_id, v_lot_number, v_production_date, v_expiry_date, -v_quantity, v_reason, 'delete', now(), auth.uid()); END IF;
  UPDATE public.excess_label_stock SET quantity = 0, deleted_at = now(), deleted_by = auth.uid(), delete_reason = v_reason, updated_at = now(), updated_by = auth.uid() WHERE id = p_stock_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.deduct_excess_label_stock(bigint, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.deposit_excess_label_stock(bigint, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.adjust_excess_label_stock(text, text, date, date, integer, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reverse_excess_label_for_order(bigint) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_excess_label_lot(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deduct_excess_label_stock(bigint, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.deposit_excess_label_stock(bigint, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_excess_label_stock(text, text, date, date, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_excess_label_for_order(bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_excess_label_lot(bigint, text) TO authenticated;

COMMIT;

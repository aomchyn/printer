CREATE OR REPLACE FUNCTION public.hard_delete_excess_label_lot(p_stock_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_deleted_at timestamptz;
  v_quantity integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN
    RAISE EXCEPTION 'Manager permission is required';
  END IF;

  SELECT deleted_at, quantity
  INTO v_deleted_at, v_quantity
  FROM public.excess_label_stock
  WHERE id = p_stock_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lot not found';
  END IF;

  IF v_deleted_at IS NULL AND COALESCE(v_quantity, 0) > 0 THEN
    RAISE EXCEPTION 'Only soft-deleted or zero-quantity lots can be permanently deleted';
  END IF;

  DELETE FROM public.excess_label_stock
  WHERE id = p_stock_id;
END;
$function$;
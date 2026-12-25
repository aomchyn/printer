BEGIN;

ALTER TABLE public.departments
  ADD COLUMN can_use_excess_labels boolean NOT NULL DEFAULT false;

UPDATE public.departments
SET can_use_excess_labels = true
WHERE code = 'PD';

CREATE OR REPLACE FUNCTION public.excess_label_department_allowed(
  p_department_value text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    (
      SELECT d.can_use_excess_labels
      FROM public.departments d
      WHERE d.code = split_part(
        btrim(COALESCE(p_department_value, '')),
        ' ',
        1
      )
    ),
    false
  );
$function$;

REVOKE ALL
ON FUNCTION public.excess_label_department_allowed(text)
FROM PUBLIC, anon;
GRANT EXECUTE
ON FUNCTION public.excess_label_department_allowed(text)
TO authenticated;

CREATE OR REPLACE FUNCTION public.set_department_excess_label_access(
  p_code text,
  p_enabled boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN
    RAISE EXCEPTION 'Manager permission is required';
  END IF;

  IF p_code IS NULL OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'Department code and access value are required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.departments d
    WHERE d.code = p_code
  ) THEN
    RAISE EXCEPTION 'Department not found';
  END IF;

  UPDATE public.departments
  SET can_use_excess_labels = p_enabled,
      updated_at = now()
  WHERE code = p_code;
END;
$function$;

REVOKE ALL
ON FUNCTION public.set_department_excess_label_access(text, boolean)
FROM PUBLIC, anon;
GRANT EXECUTE
ON FUNCTION public.set_department_excess_label_access(text, boolean)
TO authenticated;

CREATE OR REPLACE FUNCTION public.deduct_excess_label_stock(
  p_order_id bigint,
  p_requested_qty integer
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
  v_available integer;
  v_used integer;
  v_production_date date;
  v_expiry_date date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN
    RAISE EXCEPTION 'Manager permission is required';
  END IF;
  IF p_requested_qty IS NULL OR p_requested_qty < 0 THEN
    RAISE EXCEPTION 'Requested quantity must be non-negative';
  END IF;

  PERFORM 1
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  SELECT product_id, btrim(lot_number), created_by_department
  INTO v_product_id, v_lot_number, v_department
  FROM public.orders
  WHERE id = p_order_id;

  IF v_product_id IS NULL OR v_lot_number IS NULL THEN
    RAISE EXCEPTION 'Order not found or has no product';
  END IF;

  IF NOT public.excess_label_department_allowed(v_department) THEN
    RETURN 0;
  END IF;

  SELECT quantity, production_date, expiry_date
  INTO v_available, v_production_date, v_expiry_date
  FROM public.excess_label_stock
  WHERE product_id = v_product_id
    AND lot_number = v_lot_number
    AND deleted_at IS NULL
  FOR UPDATE;

  IF v_available IS NULL THEN
    RETURN 0;
  END IF;

  v_used := LEAST(v_available, p_requested_qty);

  IF v_used > 0 THEN
    UPDATE public.excess_label_stock
    SET quantity = quantity - v_used,
        updated_at = now(),
        updated_by = auth.uid()
    WHERE product_id = v_product_id
      AND lot_number = v_lot_number;

    INSERT INTO public.excess_label_transactions(
      product_id,
      lot_number,
      production_date,
      expiry_date,
      change_qty,
      source,
      order_id,
      created_at,
      created_by
    )
    VALUES (
      v_product_id,
      v_lot_number,
      v_production_date,
      v_expiry_date,
      -v_used,
      'reconcile_out',
      p_order_id,
      now(),
      auth.uid()
    );
  END IF;

  RETURN v_used;
END;
$function$;

COMMIT;

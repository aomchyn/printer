BEGIN;

ALTER TABLE public.excess_label_transactions ADD COLUMN paper_report_id bigint; -- ไม่ทำ FK: ประวัติต้องอยู่ต่อหลังรีเซ็ตรายสัปดาห์
CREATE INDEX excess_label_transactions_paper_report_id_idx
  ON public.excess_label_transactions (paper_report_id);

-- คืนยอดของรายการเดิม (ใช้ภายในเท่านั้น) : มีออเดอร์ใช้ order_id, Manual ใช้ paper_report_id
CREATE FUNCTION public.reverse_excess_label_for_report(p_order_id bigint, p_report_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT product_id, lot_number, SUM(change_qty)::integer AS net, array_agg(id) AS ids
    FROM public.excess_label_transactions
    WHERE source IN ('reconcile_in','reconcile_out') AND reversed_at IS NULL
      AND CASE WHEN p_order_id IS NOT NULL THEN order_id = p_order_id
               ELSE paper_report_id = p_report_id END
    GROUP BY product_id, lot_number
  LOOP
    IF r.net <> 0 THEN
      -- ติดลบ = ของที่รับเข้าถูกใช้ไปแล้ว: constraint จะยกเลิกทั้ง transaction
      UPDATE public.excess_label_stock SET
        quantity = quantity - r.net,
        deleted_at = CASE WHEN r.net < 0 THEN NULL ELSE deleted_at END,
        deleted_by = CASE WHEN r.net < 0 THEN NULL ELSE deleted_by END,
        delete_reason = CASE WHEN r.net < 0 THEN NULL ELSE delete_reason END,
        updated_at = now(), updated_by = auth.uid()
      WHERE product_id = r.product_id AND lot_number = r.lot_number;

      INSERT INTO public.excess_label_transactions(
        product_id, lot_number, production_date, expiry_date, change_qty, source, order_id, paper_report_id)
      SELECT r.product_id, r.lot_number, s.production_date, s.expiry_date, -r.net,
             'reconcile_reverse', p_order_id, p_report_id
      FROM public.excess_label_stock s
      WHERE s.product_id = r.product_id AND s.lot_number = r.lot_number;
    END IF;
    UPDATE public.excess_label_transactions SET reversed_at = now() WHERE id = ANY(r.ids);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.reverse_excess_label_for_report(bigint, bigint) FROM PUBLIC, anon, authenticated;

-- คืนของเดิม + ตัดของเก่า + รับเข้า ใน transaction เดียว
CREATE FUNCTION public.apply_paper_report_excess(
  p_report_id bigint, p_product_id text, p_lot_number text, p_department text,
  p_use_qty integer, p_deposit_qty integer, p_production_date date, p_expiry_date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order bigint; v_lot text := btrim(COALESCE(p_lot_number, ''));
  v_prod date; v_exp date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN
    RAISE EXCEPTION 'Manager permission is required';
  END IF;
  IF p_use_qty IS NULL OR p_use_qty < 0 OR p_deposit_qty IS NULL OR p_deposit_qty < 0 THEN
    RAISE EXCEPTION 'Requested quantity must be non-negative';
  END IF;
  SELECT order_id INTO v_order FROM public.paper_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paper report not found'; END IF;

  PERFORM public.reverse_excess_label_for_report(v_order, p_report_id);

  IF p_use_qty = 0 AND p_deposit_qty = 0 THEN RETURN; END IF;
  IF v_lot = '' THEN RAISE EXCEPTION 'Lot number is required'; END IF;
  IF NOT public.excess_label_department_allowed(p_department) THEN
    RAISE EXCEPTION 'Department is not allowed to use excess labels';
  END IF;

  IF p_use_qty > 0 THEN
    UPDATE public.excess_label_stock
    SET quantity = quantity - p_use_qty, updated_at = now(), updated_by = auth.uid()
    WHERE product_id = p_product_id AND lot_number = v_lot
      AND deleted_at IS NULL AND quantity >= p_use_qty
    RETURNING production_date, expiry_date INTO v_prod, v_exp;
    IF NOT FOUND THEN RAISE EXCEPTION 'Excess label stock changed, please save again'; END IF;
    INSERT INTO public.excess_label_transactions(
      product_id, lot_number, production_date, expiry_date, change_qty, source, order_id, paper_report_id)
    VALUES (p_product_id, v_lot, v_prod, v_exp, -p_use_qty, 'reconcile_out', v_order, p_report_id);
  END IF;

  IF p_deposit_qty > 0 THEN
    v_prod := p_production_date; v_exp := p_expiry_date;
    IF v_order IS NOT NULL THEN
      SELECT COALESCE(v_prod, o.production_date), COALESCE(v_exp, o.expiry_date)
      INTO v_prod, v_exp FROM public.orders o WHERE o.id = v_order;
    END IF;
    SELECT COALESCE(v_prod, s.production_date), COALESCE(v_exp, s.expiry_date)
    INTO v_prod, v_exp FROM (SELECT 1) x
    LEFT JOIN public.excess_label_stock s ON s.product_id = p_product_id AND s.lot_number = v_lot;
    IF v_prod IS NULL OR v_exp IS NULL THEN
      RAISE EXCEPTION 'Production date and expiry date are required';
    END IF;

    INSERT INTO public.excess_label_stock AS s(
      product_id, lot_number, production_date, expiry_date, quantity, updated_by)
    VALUES (p_product_id, v_lot, v_prod, v_exp, p_deposit_qty, auth.uid())
    ON CONFLICT (product_id, lot_number) DO UPDATE SET
      quantity = s.quantity + p_deposit_qty,
      production_date = CASE WHEN s.quantity = 0 THEN EXCLUDED.production_date ELSE s.production_date END,
      expiry_date = CASE WHEN s.quantity = 0 THEN EXCLUDED.expiry_date ELSE s.expiry_date END,
      deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
      updated_at = now(), updated_by = auth.uid()
    RETURNING production_date, expiry_date INTO v_prod, v_exp;
    INSERT INTO public.excess_label_transactions(
      product_id, lot_number, production_date, expiry_date, change_qty, source, order_id, paper_report_id)
    VALUES (p_product_id, v_lot, v_prod, v_exp, p_deposit_qty, 'reconcile_in', v_order, p_report_id);
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.apply_paper_report_excess(bigint,text,text,text,integer,integer,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_paper_report_excess(bigint,text,text,text,integer,integer,date,date) TO authenticated;

-- ลบรายการ = คืนยอดฉลากเกินด้วย (การรีเซ็ตรายสัปดาห์ไม่ผ่านฟังก์ชันนี้ จึงไม่คืนยอด)
CREATE OR REPLACE FUNCTION public.delete_paper_reports_individually(p_report_ids bigint[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_ids bigint[]; v_refs bigint[]; r record;
BEGIN
    IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN
        RAISE EXCEPTION 'Not allowed to delete paper reports' USING ERRCODE = '42501';
    END IF;
    IF p_report_ids IS NULL THEN
        RAISE EXCEPTION 'Supply report IDs' USING ERRCODE = '22023';
    END IF;
    SELECT array_agg(x.id), array_agg(x.order_id) INTO v_ids, v_refs
    FROM (SELECT id, order_id FROM public.paper_reports
        WHERE id = ANY(p_report_ids) ORDER BY id FOR UPDATE) x;
    -- คืนรายการที่ "ใช้" ฉลากเกินก่อน แล้วค่อยถอนรายการที่ "รับเข้า" กันยอดติดลบชั่วคราว
    FOR r IN
        SELECT p.id, p.order_id FROM public.paper_reports p
        WHERE p.id = ANY(v_ids)
        ORDER BY (SELECT COALESCE(SUM(t.change_qty), 0) FROM public.excess_label_transactions t
                  WHERE t.source IN ('reconcile_in','reconcile_out') AND t.reversed_at IS NULL
                    AND CASE WHEN p.order_id IS NOT NULL THEN t.order_id = p.order_id
                             ELSE t.paper_report_id = p.id END), p.id DESC
    LOOP
        PERFORM public.reverse_excess_label_for_report(r.order_id, r.id);
    END LOOP;
    DELETE FROM public.paper_transactions WHERE reference_id = ANY(v_ids || v_refs);
    DELETE FROM public.special_job_paper_reports WHERE source_paper_report_id = ANY(v_ids);
    DELETE FROM public.paper_reports WHERE id = ANY(v_ids);
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;

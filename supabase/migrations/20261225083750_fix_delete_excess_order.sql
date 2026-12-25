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

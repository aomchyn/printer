ALTER TABLE public.fgcode DROP CONSTRAINT fgcode_special_monthly_job_check;
ALTER TABLE public.fgcode ADD CONSTRAINT fgcode_special_monthly_job_check CHECK (
  (special_monthly_job_type IS NULL OR special_monthly_job_type IN ('business_card','brochure','sticker'))
  AND (NOT special_monthly_report_enabled OR special_monthly_job_type IS NOT NULL)
);

ALTER TABLE public.special_job_paper_reports DROP CONSTRAINT special_job_paper_reports_classification_check;
ALTER TABLE public.special_job_paper_reports ADD CONSTRAINT special_job_paper_reports_classification_check CHECK (
  (source_kind = 'product_classified' AND job_type IN ('business_card','brochure','sticker'))
  OR (source_kind = 'note_matched' AND job_type = 'note_based')
);
CREATE OR REPLACE FUNCTION public.get_special_job_paper_details(
    p_month date, p_job_type text, p_paper_type text, p_after_id bigint DEFAULT 0
) RETURNS TABLE(snapshot_id text, report_date date, product_name_snapshot text,
    paper_type text, paper_used_a3 bigint, job_type text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT public.is_user_manager() THEN
        RAISE EXCEPTION 'Not allowed to read monthly details' USING ERRCODE = '42501';
    END IF;
    IF p_month IS NULL OR extract(day FROM p_month) <> 1 OR NOT isfinite(p_month)
       OR p_job_type IS NULL OR p_job_type NOT IN ('business_card','brochure','sticker','note_based')
       OR p_paper_type IS NULL OR p_after_id IS NULL OR p_after_id < 0 THEN
        RAISE EXCEPTION 'Invalid monthly detail selection' USING ERRCODE = '22023';
    END IF;
    RETURN QUERY SELECT s.id::text, s.report_date, s.product_name_snapshot,
        s.paper_type, s.paper_used_a3, s.job_type
    FROM public.special_job_paper_reports s
    WHERE s.report_date >= p_month AND s.report_date < (p_month + interval '1 month')::date
      AND s.job_type = p_job_type AND s.paper_type = p_paper_type AND s.id > p_after_id
    ORDER BY s.id LIMIT 200;
END;
$$;

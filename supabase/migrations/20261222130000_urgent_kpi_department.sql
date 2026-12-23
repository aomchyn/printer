BEGIN;

CREATE OR REPLACE VIEW public.urgent_kpi_jobs WITH (security_invoker = true) AS
SELECT 'dashboard'::text AS source, o.id::text AS job_id, o.lot_number::text,
       o.product_id::text, o.required_at AS due_at,
       CASE WHEN o.is_verified THEN o.verified_at END AS completed_at,
       o.created_by_department::text AS department
FROM public.orders o
WHERE o.is_urgent AND o.required_at IS NOT NULL
  AND NOT COALESCE(o.is_cancelled, false) AND NOT COALESCE(o.is_deleted, false)
UNION ALL
SELECT 'paper_report', r.id::text, r.lot_number::text, r.product_id::text,
       r.urgent_due_at, r.completed_at, r.department::text
FROM (
  SELECT id, order_id, lot_number, product_id, is_urgent, urgent_due_at, completed_at, department
  FROM public.paper_reports
  UNION ALL
  SELECT id, order_id, lot_number, product_id, is_urgent, urgent_due_at, completed_at, department
  FROM public.paper_reports_archive
) r
WHERE r.is_urgent AND r.urgent_due_at IS NOT NULL
  -- งานที่นับจาก orders แล้ว ไม่นับซ้ำ
  AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id::text = r.order_id::text AND o.is_urgent);

GRANT SELECT ON public.urgent_kpi_jobs TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

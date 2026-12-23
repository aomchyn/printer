CREATE OR REPLACE VIEW public.urgent_kpi_jobs AS
 SELECT 'dashboard'::text AS source,
    o.id::text AS job_id,
    o.lot_number,
    o.product_id,
    o.required_at AS due_at,
        CASE
            WHEN o.created_at < '2026-12-23T14:26:00+07:00'::timestamptz THEN
                CASE
                    WHEN COALESCE(o.is_verified, false) THEN o.verified_at
                    ELSE NULL::timestamp with time zone
                END
            ELSE
                CASE
                    WHEN COALESCE(o.is_received, false) THEN o.received_at
                    ELSE NULL::timestamp with time zone
                END
        END AS completed_at,
    o.created_by_department AS department
   FROM orders o
  WHERE o.is_urgent
    AND o.required_at IS NOT NULL
    AND NOT COALESCE(o.is_cancelled, false)
    AND NOT COALESCE(o.is_deleted, false)
UNION ALL
 SELECT 'paper_report'::text AS source,
    r.id::text AS job_id,
    r.lot_number,
    r.product_id,
    r.urgent_due_at AS due_at,
    r.completed_at,
    r.department
   FROM ( SELECT paper_reports.id,
            paper_reports.order_id,
            paper_reports.lot_number,
            paper_reports.product_id,
            paper_reports.is_urgent,
            paper_reports.urgent_due_at,
            paper_reports.completed_at,
            paper_reports.department
           FROM paper_reports
        UNION ALL
         SELECT paper_reports_archive.id,
            paper_reports_archive.order_id,
            paper_reports_archive.lot_number,
            paper_reports_archive.product_id,
            paper_reports_archive.is_urgent,
            paper_reports_archive.urgent_due_at,
            paper_reports_archive.completed_at,
            paper_reports_archive.department
           FROM paper_reports_archive) r
  WHERE r.is_urgent
    AND r.urgent_due_at IS NOT NULL
    AND NOT (EXISTS ( SELECT 1
           FROM orders o
          WHERE o.id::text = r.order_id::text AND o.is_urgent));
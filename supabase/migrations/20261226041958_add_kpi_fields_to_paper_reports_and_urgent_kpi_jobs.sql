-- 1. เพิ่มคอลัมน์ให้ทั้งตารางหลักและตาราง archive
ALTER TABLE public.paper_reports
  ADD COLUMN IF NOT EXISTS kpi_late_reason text,
  ADD COLUMN IF NOT EXISTS kpi_late_note text,
  ADD COLUMN IF NOT EXISTS kpi_excluded boolean NOT NULL DEFAULT false;

ALTER TABLE public.paper_reports_archive
  ADD COLUMN IF NOT EXISTS kpi_late_reason text,
  ADD COLUMN IF NOT EXISTS kpi_late_note text,
  ADD COLUMN IF NOT EXISTS kpi_excluded boolean NOT NULL DEFAULT false;

-- 2. อัปเดต View ให้ส่ง kpi_excluded, kpi_late_reason, kpi_late_note ออกมาทั้ง 2 ฝั่ง
CREATE OR REPLACE VIEW public.urgent_kpi_jobs AS
SELECT 'dashboard'::text AS source,
    o.id::text AS job_id,
    o.lot_number,
    o.product_id,
    o.required_at AS due_at,
    CASE
        WHEN o.created_at < '2026-12-23 07:26:00+00'::timestamp with time zone THEN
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
    o.created_by_department AS department,
    COALESCE(o.kpi_excluded, false) AS kpi_excluded,
    o.kpi_late_reason,
    o.kpi_late_note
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
    r.department,
    (COALESCE(r.kpi_excluded, false) OR EXISTS (
        SELECT 1
        FROM orders o
        WHERE o.id::text = r.order_id::text
          AND COALESCE(o.kpi_excluded, false)
    )) AS kpi_excluded,
    r.kpi_late_reason,
    r.kpi_late_note
FROM (
    SELECT id, order_id, lot_number, product_id, is_urgent, urgent_due_at, completed_at, department,
           kpi_excluded, kpi_late_reason, kpi_late_note
    FROM paper_reports
    UNION ALL
    SELECT id, order_id, lot_number, product_id, is_urgent, urgent_due_at, completed_at, department,
           kpi_excluded, kpi_late_reason, kpi_late_note
    FROM paper_reports_archive
) r
WHERE r.is_urgent
  AND r.urgent_due_at IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM orders o
      WHERE o.id::text = r.order_id::text
        AND o.is_urgent
  );
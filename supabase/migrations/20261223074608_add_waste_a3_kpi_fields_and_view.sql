-- 1. เพิ่มคอลัมน์ในตารางปัจจุบันและตาราง archive
ALTER TABLE public.paper_reports
  ADD COLUMN IF NOT EXISTS waste_a3_reason TEXT,
  ADD COLUMN IF NOT EXISTS waste_a3_is_kpi BOOLEAN DEFAULT false;

ALTER TABLE public.paper_reports_archive
  ADD COLUMN IF NOT EXISTS waste_a3_reason TEXT,
  ADD COLUMN IF NOT EXISTS waste_a3_is_kpi BOOLEAN DEFAULT false;

-- 2. สร้าง View รวมข้อมูลปัจจุบัน + archive สำหรับหน้า Statistics
CREATE OR REPLACE VIEW public.paper_waste_kpi_records AS
SELECT
  id,
  created_at,
  department,
  lot_number,
  product_id,
  paper_type,
  COALESCE(good_a3, 0) AS good_a3,
  COALESCE(waste_a3, 0) AS waste_a3,
  COALESCE(good_a3, 0) + COALESCE(waste_a3, 0) AS total_a3,
  waste_a3_reason,
  waste_a3_remark,
  COALESCE(waste_a3_is_kpi, false) AS waste_a3_is_kpi
FROM public.paper_reports
UNION ALL
SELECT
  id,
  created_at,
  department,
  lot_number,
  product_id,
  paper_type,
  COALESCE(good_a3, 0) AS good_a3,
  COALESCE(waste_a3, 0) AS waste_a3,
  COALESCE(good_a3, 0) + COALESCE(waste_a3, 0) AS total_a3,
  waste_a3_reason,
  waste_a3_remark,
  COALESCE(waste_a3_is_kpi, false) AS waste_a3_is_kpi
FROM public.paper_reports_archive;
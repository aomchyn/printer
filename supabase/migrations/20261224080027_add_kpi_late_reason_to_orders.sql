ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS kpi_late_reason text,
  ADD COLUMN IF NOT EXISTS kpi_late_note text,
  ADD COLUMN IF NOT EXISTS kpi_excluded boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS kpi_reason_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS kpi_reason_updated_by text;
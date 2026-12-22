ALTER TABLE paper_reports
  ADD COLUMN IF NOT EXISTS is_urgent boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS urgent_due_at timestamptz NULL;

-- บังคับให้ PostgREST รีเฟรช schema cache ทันที
NOTIFY pgrst, 'reload schema';
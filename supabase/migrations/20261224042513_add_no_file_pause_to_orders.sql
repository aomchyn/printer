ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS no_file_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS no_file_paused_ms bigint DEFAULT 0;
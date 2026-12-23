BEGIN;

ALTER TABLE public.paper_reports ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE public.paper_reports_archive
  ADD COLUMN IF NOT EXISTS is_urgent boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS urgent_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- ใช้เวลาของเซิร์ฟเวอร์เสมอ
CREATE OR REPLACE FUNCTION public.stamp_paper_report_completed()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.completed_at IS NOT NULL AND NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
    NEW.completed_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_stamp_paper_report_completed ON public.paper_reports;
CREATE TRIGGER trg_stamp_paper_report_completed BEFORE UPDATE ON public.paper_reports
FOR EACH ROW EXECUTE FUNCTION public.stamp_paper_report_completed();

-- แก้ reset: คัดลอกตามชื่อคอลัมน์ (เดิมใช้ select * ซึ่งคอลัมน์ไม่ตรงกับ archive)
CREATE OR REPLACE FUNCTION public.reset_paper_weekly()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if not exists (select 1 from public.users
      where id = auth.uid() and role in ('moderator','assistant_moderator')) then
    raise exception 'forbidden';
  end if;

  insert into public.paper_reports_archive
    select (jsonb_populate_record(null::public.paper_reports_archive,
              to_jsonb(r) || jsonb_build_object('archived_at', now()))).*
    from public.paper_reports r
  on conflict (id) do nothing;

  drop table if exists _paper_bal;
  create temp table _paper_bal on commit drop as
    select paper_type, sum(case when transaction_type = 'IN' then qty else -qty end) as bal
    from public.paper_transactions where paper_type is not null group by paper_type;

  delete from public.paper_transactions where true;
  delete from public.paper_reports where true;

  insert into public.paper_transactions (paper_type, transaction_type, qty, description, date)
  select paper_type, 'IN', bal, 'ยกยอดสต็อคคงเหลือจากการรีเซ็ตประจำสัปดาห์',
         (now() at time zone 'Asia/Bangkok')::date
  from _paper_bal where bal > 0;
end $$;

CREATE OR REPLACE VIEW public.urgent_kpi_jobs WITH (security_invoker = true) AS
SELECT 'dashboard'::text AS source, o.id::text AS job_id, o.lot_number::text,
       o.product_id::text, o.required_at AS due_at,
       CASE WHEN o.is_verified THEN o.verified_at END AS completed_at
FROM public.orders o
WHERE o.is_urgent AND o.required_at IS NOT NULL
  AND NOT COALESCE(o.is_cancelled, false) AND NOT COALESCE(o.is_deleted, false)
UNION ALL
SELECT 'paper_report', r.id::text, r.lot_number::text, r.product_id::text,
       r.urgent_due_at, r.completed_at
FROM (
  SELECT id, order_id, lot_number, product_id, is_urgent, urgent_due_at, completed_at
  FROM public.paper_reports
  UNION ALL
  SELECT id, order_id, lot_number, product_id, is_urgent, urgent_due_at, completed_at
  FROM public.paper_reports_archive
) r
WHERE r.is_urgent AND r.urgent_due_at IS NOT NULL
  -- งานที่นับจาก orders แล้ว ไม่นับซ้ำ
  AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id::text = r.order_id::text AND o.is_urgent);

GRANT SELECT ON public.urgent_kpi_jobs TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

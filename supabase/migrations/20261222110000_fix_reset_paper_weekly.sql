BEGIN;

ALTER TABLE public.paper_reports_archive
  ADD COLUMN IF NOT EXISTS is_urgent boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS urgent_due_at timestamptz;

-- คัดลอกตามชื่อคอลัมน์ แทน select *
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

NOTIFY pgrst, 'reload schema';
COMMIT;

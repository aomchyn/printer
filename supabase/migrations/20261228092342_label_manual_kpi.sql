create or replace view public.label_manual_kpi_jobs
with (security_invoker = true) as
select r.* from (
  select id, created_at, lot_number, product_id, department, report_type, is_urgent,
         completed_at, kpi_late_reason, kpi_late_note, kpi_excluded, false as archived
  from public.paper_reports
  union all
  select id, created_at, lot_number, product_id, department, report_type, is_urgent,
         completed_at, kpi_late_reason, kpi_late_note, kpi_excluded, true
  from public.paper_reports_archive a
  where not exists (select 1 from public.paper_reports p where p.id = a.id)
) r
where r.report_type = 'MANUAL'
  and not coalesce(r.is_urgent, false)
  and r.created_at >= '2026-12-28 00:00+07'
  and not exists (select 1 from public.mint_kpi_jobs m
                  where m.paper_report_id::text = r.id::text);

revoke all on public.label_manual_kpi_jobs from anon;
grant select on public.label_manual_kpi_jobs to authenticated;

create or replace function public.reset_paper_weekly()
returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if not exists (select 1 from public.users
      where id = auth.uid() and role in ('moderator','assistant_moderator')) then
    raise exception 'forbidden';
  end if;

  -- งานด่วนและงาน 2 ชม. ที่ยังไม่เสร็จ ให้ค้างไว้
  drop table if exists _keep;
  create temp table _keep on commit drop as
    select id from public.paper_reports
    where completed_at is null
      and (coalesce(is_urgent, false)
           or id in (select id from public.label_manual_kpi_jobs));

  -- ล้างสำเนาเก่าใน archive ของรายการที่ยังอยู่ตารางหลัก
  delete from public.paper_reports_archive a
  where exists (select 1 from public.paper_reports p where p.id = a.id);

  insert into public.paper_reports_archive
    select (jsonb_populate_record(null::public.paper_reports_archive,
              to_jsonb(r) || jsonb_build_object('archived_at', now()))).*
    from public.paper_reports r
    where r.id not in (select id from _keep);

  drop table if exists _paper_bal;
  create temp table _paper_bal on commit drop as
    select paper_type, sum(case when transaction_type = 'IN' then qty else -qty end) as bal
    from public.paper_transactions where paper_type is not null group by paper_type;

  delete from public.paper_transactions where true;
  delete from public.paper_reports where id not in (select id from _keep);

  insert into public.paper_transactions (paper_type, transaction_type, qty, description, date)
  select paper_type, 'IN', bal, 'ยกยอดสต็อคคงเหลือจากการรีเซ็ตประจำสัปดาห์',
         (now() at time zone 'Asia/Bangkok')::date
  from _paper_bal where bal > 0;
end $$;
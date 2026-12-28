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
  and btrim(r.department) ~* '^(PD|QA)'
  and r.created_at >= '2026-12-28 00:00+07'
  and not exists (select 1 from public.mint_kpi_jobs m
                  where m.paper_report_id::text = r.id::text);
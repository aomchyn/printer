begin;

-- ให้ view ใช้ RLS ของผู้เรียก
alter view public.paper_waste_kpi_records set (security_invoker = true);
alter view public.urgent_kpi_jobs set (security_invoker = true);

-- ผู้ไม่ล็อกอินอ่านไม่ได้ ผู้ล็อกอินอ่านได้อย่างเดียว
revoke all on public.paper_waste_kpi_records, public.urgent_kpi_jobs
  from anon, authenticated;
grant select on public.paper_waste_kpi_records, public.urgent_kpi_jobs
  to authenticated;

-- ให้ operator ยังเห็น KPI ครบ
drop policy if exists "operator can read reports" on public.paper_reports;
create policy "operator can read reports" on public.paper_reports
  for select to authenticated
  using (
    exists (
      select 1 from public.users
      where id = auth.uid() and role = 'operator'
    )
  );

notify pgrst, 'reload schema';

commit;
-- ให้ view ใช้ RLS ของผู้เรียก และไม่เปิดให้คนที่ยังไม่ล็อกอิน
alter view public.urgent_kpi_jobs set (security_invoker = true);
revoke all on public.urgent_kpi_jobs from anon;
notify pgrst, 'reload schema';

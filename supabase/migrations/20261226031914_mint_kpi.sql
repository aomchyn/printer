create table public.mint_kpi_jobs (
  paper_report_id bigint primary key,
  ordered_date date not null,
  requested_date date not null check (requested_date >= ordered_date),
  completed_at timestamptz,
  lot_number text, product_id text, department text
);
alter table public.mint_kpi_jobs enable row level security;
revoke all on public.mint_kpi_jobs from anon, authenticated;
grant select, insert, update, delete on public.mint_kpi_jobs to authenticated;
create policy mint_kpi_jobs_manager on public.mint_kpi_jobs for all to authenticated
  using (public.is_user_manager()) with check (public.is_user_manager());
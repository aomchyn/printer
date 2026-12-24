create table if not exists public.company_holidays (
  holiday_date date primary key,
  name text not null
);

alter table public.company_holidays enable row level security;

revoke all on public.company_holidays from anon, authenticated;
grant select on public.company_holidays to authenticated;

drop policy if exists "read holidays" on public.company_holidays;
create policy "read holidays" on public.company_holidays
  for select to authenticated using (true);

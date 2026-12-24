grant insert, delete on public.company_holidays to authenticated;

drop policy if exists "admins add holidays" on public.company_holidays;
create policy "admins add holidays" on public.company_holidays
  for insert to authenticated
  with check (exists (
    select 1 from public.users
    where id = auth.uid() and role in ('moderator', 'assistant_moderator')
  ));

drop policy if exists "admins delete holidays" on public.company_holidays;
create policy "admins delete holidays" on public.company_holidays
  for delete to authenticated
  using (exists (
    select 1 from public.users
    where id = auth.uid() and role in ('moderator', 'assistant_moderator')
  ));

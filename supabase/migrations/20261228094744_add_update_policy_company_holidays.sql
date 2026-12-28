grant update on public.company_holidays to authenticated;

drop policy if exists "admins update holidays" on public.company_holidays;

create policy "admins update holidays"
on public.company_holidays
for update
to authenticated
using (
  exists (
    select 1
    from users
    where users.id = auth.uid()
      and users.role = any (array['moderator'::text, 'assistant_moderator'::text])
  )
)
with check (
  exists (
    select 1
    from users
    where users.id = auth.uid()
      and users.role = any (array['moderator'::text, 'assistant_moderator'::text])
  )
);
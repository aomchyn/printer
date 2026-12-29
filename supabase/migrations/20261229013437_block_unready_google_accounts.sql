-- Google user ที่ข้อมูลยังไม่ครบ หรือยังรออนุมัติ QA ห้ามเข้าถึงข้อมูลงาน

create or replace function public.is_account_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    not exists (
      select 1 from auth.identities i
      where i.user_id = auth.uid() and i.provider = 'google'
    )
    or exists (
      select 1 from public.users u
      where u.id = auth.uid()
        and (
          u.role <> 'user'
          or (
            coalesce(btrim(u.name), '') <> ''
            and coalesce(btrim(u.employee_id), '') <> ''
            and coalesce(btrim(u.department), '') <> ''
          )
        )
    );
$$;

revoke all on function public.is_account_ready() from public, anon;
grant execute on function public.is_account_ready() to authenticated, service_role;

-- ชั้นที่ 1: กัน REST และ RPC ทั้งหมด (รวม SECURITY DEFINER) ยกเว้นที่ใช้ตอน onboarding
create or replace function public.enforce_account_ready()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_method text := coalesce(current_setting('request.method', true), '');
  v_path text := coalesce(current_setting('request.path', true), '');
begin
  if coalesce(v_claims ->> 'role', '') <> 'authenticated' then
    return;
  end if;

  if public.is_account_ready() then
    return;
  end if;

  if (v_path = '/users' and v_method in ('GET', 'HEAD', 'POST'))
     or (v_path in ('/departments', '/qa_department_requests') and v_method in ('GET', 'HEAD'))
     or v_path in (
       '/rpc/complete_google_profile',
       '/rpc/choose_google_department',
       '/rpc/request_google_qa_department',
       '/rpc/record_login_audit'
     )
  then
    return;
  end if;

  raise insufficient_privilege using message = 'บัญชียังไม่พร้อมใช้งาน';
end;
$$;

grant execute on function public.enforce_account_ready() to anon, authenticated, service_role;

do $$
begin
  if exists (
    select 1
    from pg_catalog.pg_db_role_setting s
    join pg_catalog.pg_roles r on r.oid = s.setrole
    cross join lateral unnest(s.setconfig) as c
    where r.rolname = 'authenticator'
      and c like 'pgrst.db_pre_request=%'
      and c <> 'pgrst.db_pre_request=public.enforce_account_ready'
  ) then
    raise exception 'authenticator มี pgrst.db_pre_request อยู่แล้ว ต้องรวมฟังก์ชันก่อน';
  end if;
end;
$$;

alter role authenticator set pgrst.db_pre_request = 'public.enforce_account_ready';

-- ชั้นที่ 2: RLS แบบ restrictive (มีผลกับ Realtime และ Storage ด้วย)
do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relrowsecurity
      and c.relname not in ('users', 'departments', 'qa_department_requests')
  loop
    execute format(
      'create policy account_ready_only on public.%I as restrictive for all to authenticated
         using ((select public.is_account_ready()))
         with check ((select public.is_account_ready()))',
      t.relname
    );
  end loop;
end;
$$;

create policy users_select_ready_or_self on public.users
  as restrictive for select to authenticated
  using (
    id = auth.uid()
    -- callback ต้องเช็กว่าอีเมลนี้มีบัญชีเดิมหรือไม่
    or lower(email) = lower(auth.jwt() ->> 'email')
    or (select public.is_account_ready())
  );

create policy users_update_ready on public.users
  as restrictive for update to authenticated
  using ((select public.is_account_ready()));

create policy users_delete_ready on public.users
  as restrictive for delete to authenticated
  using ((select public.is_account_ready()));

create policy account_ready_only on storage.objects
  as restrictive for all to authenticated
  using ((select public.is_account_ready()))
  with check ((select public.is_account_ready()));

notify pgrst, 'reload config';
notify pgrst, 'reload schema';

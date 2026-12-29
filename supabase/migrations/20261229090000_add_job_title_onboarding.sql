-- เพิ่มตำแหน่งงานในขั้นตอนกรอกข้อมูลของ Google user
alter table public.qa_department_requests
  add column if not exists requested_job_title text;

drop function if exists public.complete_google_profile(text, text);
drop function if exists public.request_google_qa_department(text, text);

create or replace function public.complete_google_profile(
  p_name text,
  p_employee_id text,
  p_job_title text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_employee_id text := btrim(coalesce(p_employee_id, ''));
  v_job_title text := btrim(coalesce(p_job_title, ''));
  v_role text;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_current_user_google_account() then
    raise exception 'Google account required';
  end if;

  select role into v_role
  from public.users
  where id = auth.uid()
  for update;

  if v_role is distinct from 'user' then
    raise exception 'Only user accounts can complete this profile';
  end if;

  if v_name = '' or char_length(v_name) > 100 then
    raise exception 'กรุณากรอกชื่อ (ไม่เกิน 100 ตัวอักษร)';
  end if;

  if v_employee_id = '' or char_length(v_employee_id) > 30 then
    raise exception 'กรุณากรอกรหัสพนักงาน (ไม่เกิน 30 ตัวอักษร)';
  end if;

  if v_job_title = '' or char_length(v_job_title) > 100 then
    raise exception 'กรุณากรอกตำแหน่งงาน (ไม่เกิน 100 ตัวอักษร)';
  end if;

  if exists (
    select 1 from public.users
    where id <> auth.uid() and lower(btrim(name)) = lower(v_name)
  ) then
    raise exception 'มีชื่อผู้ใช้นี้ในระบบแล้ว';
  end if;

  if exists (
    select 1 from public.users
    where id <> auth.uid() and lower(btrim(employee_id)) = lower(v_employee_id)
  ) then
    raise exception 'รหัสพนักงานนี้มีผู้ใช้แล้ว';
  end if;

  update public.users
  set name = v_name, employee_id = v_employee_id, job_title = v_job_title
  where id = auth.uid();
end;
$function$;

create or replace function public.request_google_qa_department(
  p_name text,
  p_employee_id text,
  p_job_title text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_employee_id text := btrim(coalesce(p_employee_id, ''));
  v_job_title text := btrim(coalesce(p_job_title, ''));
  v_role text;
  v_department text;
  v_request_id uuid;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_current_user_google_account() then
    raise exception 'Google account required';
  end if;

  select role, department into v_role, v_department
  from public.users
  where id = auth.uid()
  for update;

  if v_role is distinct from 'user' then
    raise exception 'Only user accounts can request QA';
  end if;

  if v_department is not null then
    raise exception 'Department has already been selected';
  end if;

  if v_name = '' or char_length(v_name) > 100 then
    raise exception 'กรุณากรอกชื่อ (ไม่เกิน 100 ตัวอักษร)';
  end if;

  if v_employee_id = '' or char_length(v_employee_id) > 30 then
    raise exception 'กรุณากรอกรหัสพนักงาน (ไม่เกิน 30 ตัวอักษร)';
  end if;

  if v_job_title = '' or char_length(v_job_title) > 100 then
    raise exception 'กรุณากรอกตำแหน่งงาน (ไม่เกิน 100 ตัวอักษร)';
  end if;

  if exists (
    select 1 from public.users
    where id <> auth.uid() and lower(btrim(name)) = lower(v_name)
  ) then
    raise exception 'มีชื่อผู้ใช้นี้ในระบบแล้ว';
  end if;

  if exists (
    select 1 from public.users
    where id <> auth.uid() and lower(btrim(employee_id)) = lower(v_employee_id)
  ) then
    raise exception 'รหัสพนักงานนี้มีผู้ใช้แล้ว';
  end if;

  -- คำขอเดิมที่ยังไม่มีข้อมูล ให้เติมได้หนึ่งครั้ง
  update public.qa_department_requests
  set requested_name = v_name, requested_employee_id = v_employee_id,
      requested_job_title = v_job_title
  where user_id = auth.uid()
    and status = 'pending'
    and requested_employee_id is null
  returning id into v_request_id;

  if v_request_id is not null then
    return v_request_id;
  end if;

  if exists (
    select 1 from public.qa_department_requests
    where user_id = auth.uid() and status = 'pending'
  ) then
    raise exception 'QA request is already pending';
  end if;

  insert into public.qa_department_requests (user_id, requested_name, requested_employee_id, requested_job_title)
  values (auth.uid(), v_name, v_employee_id, v_job_title)
  returning id into v_request_id;

  return v_request_id;
end;
$function$;

create or replace function public.review_qa_department_request(
  p_request_id uuid,
  p_approve boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request public.qa_department_requests%rowtype;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_user_moderator() then
    raise exception 'Moderator required';
  end if;

  select * into v_request
  from public.qa_department_requests
  where id = p_request_id and status = 'pending'
  for update;

  if not found then
    raise exception 'Pending request not found';
  end if;

  if p_approve then
    if v_request.requested_name is null or v_request.requested_employee_id is null then
      raise exception 'ผู้ใช้ยังไม่ได้กรอกชื่อและรหัสพนักงาน';
    end if;

    if exists (
      select 1 from public.users
      where id <> v_request.user_id
        and (
          lower(btrim(name)) = lower(v_request.requested_name)
          or lower(btrim(employee_id)) = lower(v_request.requested_employee_id)
        )
    ) then
      raise exception 'ชื่อหรือรหัสพนักงานซ้ำกับผู้ใช้อื่น กรุณาปฏิเสธเพื่อให้กรอกใหม่';
    end if;

    perform set_config('app.user_department_internal', 'on', true);

    update public.users
    set name = v_request.requested_name,
        employee_id = v_request.requested_employee_id,
        job_title = coalesce(v_request.requested_job_title, job_title),
        department = 'QA ประกันคุณภาพ'
    where id = v_request.user_id
      and role = 'user'
      and department is null;

    if not found then
      raise exception 'User is no longer eligible for QA approval';
    end if;
  end if;

  update public.qa_department_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_at = now(),
      reviewed_by = auth.uid()
  where id = p_request_id;
end;
$function$;

revoke all on function public.complete_google_profile(text, text, text) from public, anon;
grant execute on function public.complete_google_profile(text, text, text) to authenticated;
revoke all on function public.request_google_qa_department(text, text, text) from public, anon;
grant execute on function public.request_google_qa_department(text, text, text) to authenticated;

notify pgrst, 'reload schema';

-- บังคับ Google user (role=user) กรอกชื่อและรหัสพนักงาน
create or replace function public.complete_google_profile(
  p_name text,
  p_employee_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_employee_id text := btrim(coalesce(p_employee_id, ''));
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
  set name = v_name, employee_id = v_employee_id
  where id = auth.uid();
end;
$function$;

revoke all on function public.complete_google_profile(text, text) from public, anon;
grant execute on function public.complete_google_profile(text, text) to authenticated;

create or replace function public.choose_google_department(
  p_department text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text;
  v_department text;
begin
  if coalesce(auth.role(), '') <> 'authenticated'
     or auth.uid() is null
  then
    raise exception 'Authentication required';
  end if;

  if exists (
    select 1 from public.users
    where id = auth.uid()
      and (coalesce(btrim(name), '') = '' or coalesce(btrim(employee_id), '') = '')
  ) then
    raise exception 'กรุณากรอกชื่อและรหัสพนักงานก่อน';
  end if;

  if not public.is_current_user_google_account() then
    raise exception 'Google account required';
  end if;

  select role, department
  into v_role, v_department
  from public.users
  where id = auth.uid()
  for update;

  if not found then
    raise exception 'User profile not found';
  end if;

  if v_role <> 'user' then
    raise exception 'Only user accounts can choose a department';
  end if;

  if v_department is not null then
    raise exception 'Department has already been selected';
  end if;

  if not exists (
    select 1
    from public.departments d
    where d.value = p_department
      and d.is_active = true
      and d.is_system = false
  ) then
    raise exception 'Invalid department';
  end if;

  perform set_config(
    'app.user_department_internal',
    'on',
    true
  );

  update public.users
  set department = p_department
  where id = auth.uid();
end;
$function$;

CREATE OR REPLACE FUNCTION public.request_google_qa_department()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text;
    v_department text;
    v_request_id uuid;
BEGIN
    IF COALESCE(auth.role(), '') <> 'authenticated'
       OR auth.uid() IS NULL
    THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

  if exists (
    select 1 from public.users
    where id = auth.uid()
      and (coalesce(btrim(name), '') = '' or coalesce(btrim(employee_id), '') = '')
  ) then
    raise exception 'กรุณากรอกชื่อและรหัสพนักงานก่อน';
  end if;

    IF NOT public.is_current_user_google_account() THEN
        RAISE EXCEPTION 'Google account required';
    END IF;

    SELECT role, department
    INTO v_role, v_department
    FROM public.users
    WHERE id = auth.uid();

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User profile not found';
    END IF;

    IF v_role <> 'user' THEN
        RAISE EXCEPTION 'Only user accounts can request QA';
    END IF;

    IF v_department IS NOT NULL THEN
        RAISE EXCEPTION 'Department has already been selected';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.qa_department_requests
        WHERE user_id = auth.uid()
          AND status = 'pending'
    ) THEN
        RAISE EXCEPTION 'QA request is already pending';
    END IF;

    INSERT INTO public.qa_department_requests (
        user_id
    )
    VALUES (
        auth.uid()
    )
    RETURNING id INTO v_request_id;

    RETURN v_request_id;
END;
$$;

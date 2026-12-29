-- รหัสพนักงาน = ตัวเลข, ตำแหน่งงาน = ตัวอักษรไทย/อังกฤษ และเว้นวรรค
-- ตรวจเฉพาะค่าที่ถูกเปลี่ยนโดยผู้ใช้ทั่วไป ข้อมูลเดิมไม่ถูกแตะ

create or replace function public.assert_profile_format(
  p_employee_id text,
  p_job_title text
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if coalesce(p_employee_id, '') <> '' and p_employee_id !~ '^[0-9]+$' then
    raise exception 'รหัสพนักงานต้องเป็นตัวเลขเท่านั้น';
  end if;

  if coalesce(p_job_title, '') <> ''
     and p_job_title !~ '^[A-Za-z\u0E01-\u0E3A\u0E40-\u0E4E ]+$' then
    raise exception 'ตำแหน่งงานต้องเป็นตัวอักษรเท่านั้น';
  end if;
end;
$$;

create or replace function public.validate_users_profile_format()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' or public.is_user_manager() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    perform public.assert_profile_format(new.employee_id, new.job_title);
  else
    perform public.assert_profile_format(
      case when new.employee_id is distinct from old.employee_id then new.employee_id end,
      case when new.job_title is distinct from old.job_title then new.job_title end
    );
  end if;

  return new;
end;
$$;

drop trigger if exists validate_profile_format on public.users;
create trigger validate_profile_format
  before insert or update of employee_id, job_title on public.users
  for each row execute function public.validate_users_profile_format();

create or replace function public.validate_qa_request_format()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.assert_profile_format(new.requested_employee_id, new.requested_job_title);
  else
    perform public.assert_profile_format(
      case when new.requested_employee_id is distinct from old.requested_employee_id
        then new.requested_employee_id end,
      case when new.requested_job_title is distinct from old.requested_job_title
        then new.requested_job_title end
    );
  end if;

  return new;
end;
$$;

drop trigger if exists validate_request_format on public.qa_department_requests;
create trigger validate_request_format
  before insert or update of requested_employee_id, requested_job_title
  on public.qa_department_requests
  for each row execute function public.validate_qa_request_format();

-- Migration: กันข้อมูลซ้ำใน paper_reports_archive
-- ตาราง archive ที่สร้างด้วย LIKE ... INCLUDING DEFAULTS ไม่มี primary key
-- จึงยอมให้ id เดียวกันเข้าซ้ำได้ ทำให้ยอดหน้า Statistics นับซ้ำ
--
-- รันหลังจากแก้ข้อมูลซ้ำด้วย fix_paper_reports_duplicates.sql เสร็จแล้วเท่านั้น
-- (ถ้ายังมี id ซ้ำ การเพิ่ม primary key จะ error และไม่มีอะไรถูกเปลี่ยน)

-- 1) primary key บน id (ข้ามถ้ามีอยู่แล้ว)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.paper_reports_archive'::regclass
      and contype = 'p'
  ) then
    alter table public.paper_reports_archive add primary key (id);
  end if;
end
$$;

-- 2) รีเซ็ตรายสัปดาห์: id ที่อยู่ใน archive แล้วจะไม่ถูกเพิ่มซ้ำ
create or replace function public.reset_paper_weekly()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.users
    where id = auth.uid()
      and role in ('moderator', 'assistant_moderator')
  ) then
    raise exception 'forbidden';
  end if;

  -- archived_at ใช้ค่า default
  insert into public.paper_reports_archive
    select * from public.paper_reports
  on conflict (id) do nothing;

  drop table if exists _paper_bal;
  create temp table _paper_bal on commit drop as
    select paper_type,
           sum(case when transaction_type = 'IN' then qty else -qty end) as bal
    from public.paper_transactions
    where paper_type is not null
    group by paper_type;

  delete from public.paper_transactions where true;
  delete from public.paper_reports where true;

  insert into public.paper_transactions
    (paper_type, transaction_type, qty, description, date)
  select paper_type, 'IN', bal,
         'ยกยอดสต็อคคงเหลือจากการรีเซ็ตประจำสัปดาห์',
         (now() at time zone 'Asia/Bangkok')::date
  from _paper_bal
  where bal > 0;
end;
$$;

revoke all on function public.reset_paper_weekly() from public, anon;
grant execute on function public.reset_paper_weekly() to authenticated;

notify pgrst, 'reload schema';
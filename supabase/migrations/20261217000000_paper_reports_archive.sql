-- Migration: เก็บประวัติ paper_reports ก่อนรีเซ็ตรายสัปดาห์
-- ใช้กับหน้า Statistics (ยอดกระดาษรายเดือน) และปุ่ม "รีเซ็ตสัปดาห์" ในหน้า Paper Reports
-- วางที่ supabase/migrations/ แล้วรัน `supabase db push` หรือวางทั้งไฟล์ใน SQL Editor

-- 1) ตาราง archive (โครงสร้างเดียวกับ paper_reports + เวลาที่ archive)
create table if not exists public.paper_reports_archive
  (like public.paper_reports including defaults);

alter table public.paper_reports_archive
  add column if not exists archived_at timestamptz default now();

create index if not exists paper_reports_archive_created_at_idx
  on public.paper_reports_archive (created_at);

-- 2) RLS: อ่านได้ทุก role ยกเว้น 'user' (ตรงกับสิทธิ์เข้าหน้า Statistics)
alter table public.paper_reports_archive enable row level security;

drop policy if exists "staff can read archive" on public.paper_reports_archive;
create policy "staff can read archive" on public.paper_reports_archive
  for select to authenticated
  using (exists (
    select 1 from public.users u
    where u.id = auth.uid() and u.role <> 'user'
  ));

-- 3) รีเซ็ตรายสัปดาห์: archive -> ลบ -> ยกยอด ใน transaction เดียว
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

  -- เก็บประวัติก่อนลบ (archived_at ใช้ค่า default)
  insert into public.paper_reports_archive
    select * from public.paper_reports;

  -- คำนวณยอดคงเหลือแต่ละประเภทก่อนลบ ledger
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

-- 4) ให้ API รีโหลด schema
notify pgrst, 'reload schema';

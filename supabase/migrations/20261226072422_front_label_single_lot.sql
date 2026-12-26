begin;

-- 1) สำรองข้อมูล (แยก schema ไม่ให้เปิดผ่าน API)
create schema if not exists backup;
create table backup.excess_stock_front as select * from public.excess_label_stock;
create table backup.excess_tx_front as select * from public.excess_label_transactions;

-- 2) กฎกลาง: สินค้าลงท้าย front ใช้ล็อต '-'
create or replace function public.excess_lot_key(p_product_id text, p_lot text)
returns text language sql stable set search_path = '' as $f$
  select case when exists (
    select 1 from public.fgcode
    where id = p_product_id and lower(btrim(name)) like '%front'
  ) then '-' else btrim(p_lot) end
$f$;

-- 3) ใส่กฎเข้า 3 ฟังก์ชัน (reverse ไม่ต้องแก้)
do $do$
declare
  r record;
  d text;
begin
  for r in select * from (values
    ('public.adjust_excess_label_stock(text,text,date,date,integer,text)',
     $a$v_lot_number := btrim(COALESCE(p_lot_number, ''));$a$,
     $b$v_lot_number := public.excess_lot_key(p_product_id, p_lot_number);$b$),
    ('public.deduct_excess_label_stock(bigint,integer)',
     $a$IF v_product_id IS NULL OR v_lot_number IS NULL THEN$a$,
     $b$v_lot_number := public.excess_lot_key(v_product_id, v_lot_number);
  IF v_product_id IS NULL OR v_lot_number IS NULL THEN$b$),
    ('public.deposit_excess_label_stock(bigint,integer)',
     $a$IF v_product_id IS NULL OR v_lot_number IS NULL THEN$a$,
     $b$v_lot_number := public.excess_lot_key(v_product_id, v_lot_number);
  IF v_product_id IS NULL OR v_lot_number IS NULL THEN$b$)
  ) as t(fn, old_text, new_text)
  loop
    d := pg_get_functiondef(r.fn::regprocedure);
    if position(r.old_text in d) = 0 then
      raise exception 'ไม่พบจุดที่ต้องแก้ใน %', r.fn;
    end if;
    execute replace(d, r.old_text, r.new_text);
  end loop;
end
$do$;

-- 4) ย้ายยอดล็อตอื่นของ Front เข้าแถว '-'
insert into public.excess_label_stock as s
  (product_id, lot_number, production_date, expiry_date, quantity, updated_at, updated_by)
select product_id, '-', max(production_date), max(expiry_date), sum(quantity), now(),
  (array_agg(updated_by order by updated_at desc))[1]
from public.excess_label_stock
where lot_number <> '-' and deleted_at is null and quantity > 0
  and public.excess_lot_key(product_id, lot_number) = '-'
group by product_id
on conflict (product_id, lot_number) do update set
  quantity = case when s.deleted_at is null then s.quantity else 0 end + excluded.quantity,
  deleted_at = null, deleted_by = null, delete_reason = null,
  updated_at = now();

update public.excess_label_stock
set quantity = 0, deleted_at = now(), deleted_by = updated_by, delete_reason = 'รวมเข้าล็อต - (Front)'
where lot_number <> '-' and deleted_at is null
  and public.excess_lot_key(product_id, lot_number) = '-';

-- 5) ย้ายประวัติตามไป และจดล็อตเดิมไว้
update public.excess_label_transactions
set reason = concat_ws(' ', reason, '(ล็อตเดิม ' || lot_number || ')'),
    lot_number = '-'
where lot_number <> '-'
  and public.excess_lot_key(product_id, lot_number) = '-';

commit;

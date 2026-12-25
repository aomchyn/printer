create or replace function public.keep_position_on_receive()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  new.updated_at := old.updated_at;
  new.updated_by := old.updated_by;
  new.updated_by_user_id := old.updated_by_user_id;
  return new;
end;
$$;

drop trigger if exists zz_keep_position_on_receive on public.orders;

-- ชื่อขึ้นต้น zz_ เพื่อให้ทำงานหลัง trg_protect_orders_update
create trigger zz_keep_position_on_receive
before update on public.orders
for each row
when (
  old.is_received is distinct from new.is_received
  or old.received_at is distinct from new.received_at
)
execute function public.keep_position_on_receive();
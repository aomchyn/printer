\set ON_ERROR_STOP on
set role postgres;
begin;

create function pg_temp.assert(ok boolean, label text)
returns void
language plpgsql
as $$
begin
  if ok is distinct from true then
    raise exception 'FAIL: %', label;
  end if;
  raise notice 'PASS: %', label;
end
$$;

create function pg_temp.expect_error(
  statement text,
  expected_state text,
  expected_message text
)
returns boolean
language plpgsql
as $$
declare
  actual_state text;
  actual_message text;
begin
  execute statement;
  return false;
exception when others then
  get stacked diagnostics
    actual_state = returned_sqlstate,
    actual_message = message_text;
  return actual_state = expected_state
     and actual_message = expected_message;
end
$$;

create function pg_temp.expect_error_fragment(
  statement text,
  expected_state text,
  expected_fragment text
)
returns boolean
language plpgsql
as $$
declare
  actual_state text;
  actual_message text;
begin
  execute statement;
  return false;
exception when others then
  get stacked diagnostics
    actual_state = returned_sqlstate,
    actual_message = message_text;
  return actual_state = expected_state
     and actual_message like '%' || expected_fragment || '%';
end
$$;

do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
  assistant_id uuid := '00000000-0000-0000-0000-000000000202';
  user_id uuid := '00000000-0000-0000-0000-000000000203';
  oid bigint;
begin
  insert into auth.users (
    id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data
  )
  values
    (moderator_id, 'authenticated', 'authenticated',
     'excess-moderator@example.test', '', now(), '{}', '{}'),
    (assistant_id, 'authenticated', 'authenticated',
     'excess-assistant@example.test', '', now(), '{}', '{}'),
    (user_id, 'authenticated', 'authenticated',
     'excess-user@example.test', '', now(), '{}', '{}');

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, created_at, updated_at
  )
  select gen_random_uuid(), u.id, u.id::text,
         jsonb_build_object('sub', u.id::text, 'email', u.email),
         'email', now(), now()
  from auth.users u
  where u.id in (moderator_id, assistant_id, user_id);

  insert into public.users (id, email, name, role)
  values
    (moderator_id, 'excess-moderator@example.test', 'Excess Moderator', 'moderator'),
    (assistant_id, 'excess-assistant@example.test', 'Excess Assistant', 'assistant_moderator'),
    (user_id, 'excess-user@example.test', 'Excess User', 'user');

  insert into public.fgcode (id, name, exp)
  values
    ('EXCESS-A', 'Excess A', '12'),
    ('EXCESS-B', 'Excess B', '12');

  for oid in 9201..9224 loop
    insert into public.orders (
      id, order_date, order_time, order_datetime,
      lot_number, product_id, product_name, product_exp,
      production_date, expiry_date, quantity, created_by,
      created_by_department
    )
    values (
      oid, date '2026-11-21', time '09:00',
      timestamptz '2026-11-21 09:00:00+07',
      CASE
        WHEN oid = 9208 THEN '  LOT-9208  '
        WHEN oid IN (9223, 9224) THEN 'LOT-ACCESS-SHARED'
        ELSE 'LOT-' || oid::text
      END,
      'EXCESS-A', 'Excess A', '12',
      date '2026-11-21', date '2027-11-21', 10, 'Excess Test',
      CASE
        WHEN oid IN (9222, 9224) THEN 'WH คลังสินค้า'
        ELSE 'PD ฝ่ายผลิต'
      END
    );
  end loop;
end
$$;

select pg_temp.assert(
  has_table_privilege('authenticated', 'public.excess_label_stock', 'SELECT'),
  'authenticated has excess_label_stock select privilege'
);
select pg_temp.assert(
  has_table_privilege('authenticated', 'public.excess_label_transactions', 'SELECT'),
  'authenticated has excess_label_transactions select privilege'
);
select pg_temp.assert(
  not has_table_privilege('authenticated', 'public.excess_label_stock', 'INSERT,UPDATE,DELETE'),
  'authenticated has no excess_label_stock direct write privilege'
);
select pg_temp.assert(
  not has_table_privilege('authenticated', 'public.excess_label_transactions', 'INSERT,UPDATE,DELETE'),
  'authenticated has no excess_label_transactions direct write privilege'
);
select pg_temp.assert(
  not has_table_privilege('anon', 'public.excess_label_stock', 'SELECT,INSERT,UPDATE,DELETE'),
  'anon has no excess_label_stock privileges'
);
select pg_temp.assert(
  not has_table_privilege('anon', 'public.excess_label_transactions', 'SELECT,INSERT,UPDATE,DELETE'),
  'anon has no excess_label_transactions privileges'
);

-- RLS select for moderator and assistant moderator.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
  assistant_id uuid := '00000000-0000-0000-0000-000000000202';
  user_id uuid := '00000000-0000-0000-0000-000000000203';
begin
  insert into public.excess_label_stock (
    product_id, lot_number, production_date, expiry_date, quantity, updated_by
  ) values (
    'EXCESS-A', 'LOT-RLS', date '2026-11-21', date '2027-11-21', 10, moderator_id
  );

  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform pg_temp.assert(
    (select count(*) = 1
     from public.excess_label_stock
     where lot_number = 'LOT-RLS'),
    'moderator can select excess label stock'
  );
  perform pg_temp.assert(
    (select count(*) = 0
     from public.excess_label_transactions
     where order_id between 9201 and 9224),
    'moderator can select excess label transactions'
  );

  set local role postgres;
  perform set_config('request.jwt.claim.sub', assistant_id::text, false);
  set local role authenticated;
  perform pg_temp.assert(
    (select count(*) = 1
     from public.excess_label_stock
     where lot_number = 'LOT-RLS'),
    'assistant moderator can select excess label stock'
  );

  set local role postgres;
  perform set_config('request.jwt.claim.sub', user_id::text, false);
  set local role authenticated;
  perform pg_temp.assert(
    (select count(*) = 0
     from public.excess_label_stock
     where lot_number = 'LOT-RLS'),
    'normal user cannot select excess label stock'
  );
  perform pg_temp.assert(
    (select count(*) = 0 from public.excess_label_transactions),
    'normal user cannot select excess label transactions'
  );

  set local role postgres;
  perform set_config('request.jwt.claim.role', '', false);
  perform set_config('request.jwt.claim.sub', '', false);
  set local role anon;
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select count(*) from public.excess_label_stock',
      '42501',
      'permission denied for table excess_label_stock'
    ),
    'anon cannot select excess_label_stock'
  );
  set local role postgres;
end
$$;

-- Product and trimmed lot number are the only stock key.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
  balance integer;
  used integer;
  tx_count bigint;
begin
  set local role postgres;
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  select public.deposit_excess_label_stock(9208, 12) into balance;
  perform pg_temp.assert(
    balance = 12,
    'deposit creates a trimmed order lot bucket'
  );
  perform pg_temp.assert(
    (select count(*) = 1
     from public.excess_label_stock
     where lot_number = 'LOT-9208'),
    'order whitespace is matched by btrim'
  );

  select count(*) into tx_count
  from public.excess_label_transactions
  where order_id = 9208 and source = 'reconcile_out';
  select public.deduct_excess_label_stock(9208, 0) into used;
  perform pg_temp.assert(
    used = 0
      and (select quantity = 12
           from public.excess_label_stock
           where product_id = 'EXCESS-A' and lot_number = 'LOT-9208')
      and (select count(*) = tx_count
           from public.excess_label_transactions
           where order_id = 9208 and source = 'reconcile_out'),
    'zero requested deduction returns zero without changing stock or ledger'
  );

  select public.deduct_excess_label_stock(9208, 5) into used;
  perform pg_temp.assert(used = 5, 'PD department can deduct from its order lot after btrim');

  select public.deposit_excess_label_stock(9201, 7) into balance;
  perform pg_temp.assert(
    balance = 7,
    'deposit creates new bucket for another lot'
  );
  select public.deduct_excess_label_stock(9202, 20) into used;
  perform pg_temp.assert(
    used = 0,
    'deduct does not use a bucket with a different lot'
  );

  update public.orders
  set production_date = date '2026-10-21'
  where id = 9201;
  select public.deduct_excess_label_stock(9201, 20) into used;
  perform pg_temp.assert(
    used = 7,
    'deduct matches the same lot when production date changes'
  );

  update public.orders
  set production_date = date '2026-11-21',
      expiry_date = date '2028-11-21'
  where id = 9201;
  select public.deduct_excess_label_stock(9201, 20) into used;
  perform pg_temp.assert(
    used = 0,
    'deduct has exhausted the same lot after expiry date changes'
  );

  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.deposit_excess_label_stock(9201, 0)',
      'P0001',
      'Deposit quantity must be positive'
    ),
    'deposit rejects zero quantity'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.deposit_excess_label_stock(999999, 5)',
      'P0001',
      'Order not found or has no product'
    ),
    'deposit rejects missing order'
  );

  set local role postgres;
end
$$;

-- Deposit conflict merges the same product-and-lot bucket.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
begin
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform pg_temp.assert(
    public.deposit_excess_label_stock(9209, 4) = 4,
    'repeat deposit fixture starts at four'
  );
  perform pg_temp.assert(
    public.deposit_excess_label_stock(9209, 6) = 10,
    'repeated deposit merges into the same bucket'
  );
  set local role postgres;
  perform pg_temp.assert(
    (select count(*) = 1
     from public.excess_label_stock
     where lot_number = 'LOT-9209'),
    'deposit does not create duplicate product-and-lot stock rows'
  );
  perform pg_temp.assert(
    (select quantity = 10
     from public.excess_label_stock
     where lot_number = 'LOT-9209'),
    'duplicate deposit has the combined quantity'
  );
end
$$;

-- Direct writes, RPC permissions, and manual adjustments.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
  assistant_id uuid := '00000000-0000-0000-0000-000000000202';
  user_id uuid := '00000000-0000-0000-0000-000000000203';
  balance integer;
begin
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform pg_temp.assert(
    pg_temp.expect_error(
      'insert into public.excess_label_stock (product_id, lot_number, production_date, expiry_date, quantity, updated_by) values (''EXCESS-B'', ''LOT-X'', date ''2026-11-21'', date ''2027-11-21'', 1, ''' || moderator_id::text || ''')',
      '42501',
      'permission denied for table excess_label_stock'
    ),
    'manager cannot insert excess_label_stock directly'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'update public.excess_label_stock set quantity = quantity + 1',
      '42501',
      'permission denied for table excess_label_stock'
    ),
    'manager cannot update excess_label_stock directly'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'delete from public.excess_label_stock',
      '42501',
      'permission denied for table excess_label_stock'
    ),
    'manager cannot delete excess_label_stock directly'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'insert into public.excess_label_transactions (product_id, lot_number, production_date, expiry_date, change_qty, source, order_id) values (''EXCESS-B'', ''LOT-X'', date ''2026-11-21'', date ''2027-11-21'', 1, ''reconcile_in'', 9202)',
      '42501',
      'permission denied for table excess_label_transactions'
    ),
    'manager cannot insert excess_label_transactions directly'
  );

  select public.adjust_excess_label_stock(
    'EXCESS-B', '  LOT-MANUAL  ', date '2026-11-21',
    date '2027-11-21', 7, '  ค้นพบฉลากเพิ่ม  '
  ) into balance;
  perform pg_temp.assert(balance = 7, 'manual adjustment creates new bucket');
  perform pg_temp.assert(
    (select quantity = 7
     from public.excess_label_stock
     where lot_number = 'LOT-MANUAL'),
    'manual adjustment trims the lot and stores quantity'
  );

  select public.adjust_excess_label_stock(
    'EXCESS-B', 'LOT-MANUAL', date '2026-11-21',
    date '2027-11-21', -3, 'ปรับลบ'
  ) into balance;
  perform pg_temp.assert(balance = 4, 'manual adjustment subtracts stock');

  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-B'', ''LOT-MISSING'', date ''2026-11-21'', date ''2027-11-21'', -1, ''ปรับลบ'')',
      'P0001',
      'Excess label stock cannot be negative'
    ),
    'manual adjustment rejects missing bucket on negative change'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-B'', ''LOT-MANUAL'', date ''2026-11-21'', date ''2027-11-21'', -100, ''ปรับลบ'')',
      'P0001',
      'Excess label stock cannot be negative'
    ),
    'manual adjustment rejects negative balance'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-B'', ''LOT-MANUAL'', date ''2026-11-21'', date ''2027-11-21'', 1, ''   '')',
      'P0001',
      'Reason is required'
    ),
    'manual adjustment rejects empty reason'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-B'', ''LOT-MANUAL'', date ''2026-11-21'', date ''2026-11-20'', 1, ''วันที่ผิด'')',
      'P0001',
      'Expiry date must be on or after production date'
    ),
    'manual adjustment rejects expiry before production'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-B'', ''   '', date ''2026-11-21'', date ''2027-11-21'', 1, ''lot blank'')',
      'P0001',
      'Lot number is required'
    ),
    'manual adjustment rejects blank lot'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-NONE'', ''LOT-X'', date ''2026-11-21'', date ''2027-11-21'', 1, ''no product'')',
      'P0001',
      'Product not found'
    ),
    'manual adjustment rejects unknown product'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-B'', ''LOT-MANUAL'', date ''2026-11-21'', date ''2027-11-21'', 0, ''zero'')',
      'P0001',
      'Change quantity must not be zero'
    ),
    'manual adjustment rejects zero change'
  );

  set local role postgres;
  perform set_config('request.jwt.claim.sub', user_id::text, false);
  set local role authenticated;
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.deposit_excess_label_stock(9201, 5)',
      'P0001',
      'Manager permission is required'
    ),
    'normal user cannot call deposit RPC'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.deduct_excess_label_stock(9201, 5)',
      'P0001',
      'Manager permission is required'
    ),
    'normal user cannot call deduct RPC'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-A'', ''LOT-X'', date ''2026-11-21'', date ''2027-11-21'', 1, ''test'')',
      'P0001',
      'Manager permission is required'
    ),
    'normal user cannot call adjust RPC'
  );
  set local role postgres;
  perform set_config('request.jwt.claim.role', '', false);
  perform set_config('request.jwt.claim.sub', '', false);
end
$$;

-- Reverse uses ledger keys even after order keys are changed.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
begin
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform public.deposit_excess_label_stock(9210, 10);
  perform public.deduct_excess_label_stock(9210, 4);

  set local role postgres;
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;
  update public.orders
  set lot_number = 'LOT-NEW',
      production_date = date '2025-01-01',
      expiry_date = date '2025-12-31'
  where id = 9210;

  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform public.reverse_excess_label_for_order(9210);
  perform pg_temp.assert(
    (select quantity = 0
     from public.excess_label_stock
     where lot_number = 'LOT-9210'),
    'reverse removes net from the original ledger lot'
  );
  perform pg_temp.assert(
    not exists (
      select 1
      from public.excess_label_stock
      where lot_number = 'LOT-NEW'
    ),
    'reverse does not touch bucket implied by changed order keys'
  );
  perform pg_temp.assert(
    (select count(*) = 2
     and bool_and(reversed_at is not null)
     from public.excess_label_transactions
     where order_id = 9210
       and source in ('reconcile_in', 'reconcile_out')),
    'reverse marks original ledger rows and retains them'
  );
  set local role postgres;
end
$$;

-- Reverse fails with 23514 when deposited stock was consumed by another order.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
begin
  set local role postgres;
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;
  update public.orders
  set lot_number = 'LOT-9211'
  where id = 9212;

  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform public.deposit_excess_label_stock(9211, 10);
  perform pg_temp.assert(
    public.deduct_excess_label_stock(9211, 4) = 4,
    'consumed stock fixture leaves six'
  );
  perform pg_temp.assert(
    public.deduct_excess_label_stock(9212, 3) = 3,
    'another order consumes three from the same bucket'
  );
  perform pg_temp.assert(
    pg_temp.expect_error_fragment(
      'select public.reverse_excess_label_for_order(9211)',
      '23514',
      'excess_label_stock_quantity_nonnegative'
    ),
    'reverse fails with 23514 when stock is insufficient'
  );
  perform pg_temp.assert(
    not exists (
      select 1
      from public.excess_label_transactions
      where order_id = 9211 and source = 'reconcile_reverse'
    ),
    'failed reverse writes no reverse transaction'
  );
  set local role postgres;
end
$$;

-- Inconsistent four-key ledger rows fail before any write.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
begin
  insert into public.excess_label_transactions (
    product_id, lot_number, production_date, expiry_date,
    change_qty, source, order_id
  ) values
    ('EXCESS-A', 'LOT-MIX-1', date '2026-11-21', date '2027-11-21',
     5, 'reconcile_in', 9213),
    ('EXCESS-A', 'LOT-MIX-2', date '2026-11-21', date '2027-11-21',
     5, 'reconcile_in', 9213);

  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.reverse_excess_label_for_order(9213)',
      'P0001',
      'Order has inconsistent excess label product references'
    ),
    'reverse rejects inconsistent ledger keys'
  );
  perform pg_temp.assert(
    not exists (
      select 1
      from public.excess_label_transactions
      where order_id = 9213 and source = 'reconcile_reverse'
    ),
    'inconsistent reverse writes nothing'
  );
  set local role postgres;
end
$$;

-- Net-zero is reversed once and original rows are marked reversed.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
begin
  insert into public.excess_label_transactions (
    product_id, lot_number, production_date, expiry_date,
    change_qty, source, order_id
  ) values
    ('EXCESS-A', 'LOT-NETZERO', date '2026-11-21', date '2027-11-21',
     5, 'reconcile_in', 9214),
    ('EXCESS-A', 'LOT-NETZERO', date '2026-11-21', date '2027-11-21',
     -5, 'reconcile_out', 9214);

  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;
  perform public.reverse_excess_label_for_order(9214);
  perform pg_temp.assert(
    not exists (
      select 1
      from public.excess_label_transactions
      where order_id = 9214 and source = 'reconcile_reverse'
    ),
    'net-zero reverse inserts no reverse transaction'
  );
  perform pg_temp.assert(
    (select count(*) = 2
     and bool_and(reversed_at is not null)
     from public.excess_label_transactions
     where order_id = 9214
       and source in ('reconcile_in', 'reconcile_out')),
    'net-zero original rows are marked reversed exactly once'
  );
  set local role postgres;
end
$$;

-- Three reconcile rounds do not re-count old rows, including changed lot rounds.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
  round_no integer;
  deposits integer[] := array[10, 6, 5];
  deducts integer[] := array[8, 4, 3];
begin
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  for round_no in 1..3 loop
    if round_no = 2 then
      set local role postgres;
      perform set_config('request.jwt.claim.role', 'authenticated', false);
      perform set_config('request.jwt.claim.sub', moderator_id::text, false);
      set local role authenticated;
      update public.orders set lot_number = 'LOT-9215-' || round_no
      where id = 9215;
      perform set_config('request.jwt.claim.role', 'authenticated', false);
      perform set_config('request.jwt.claim.sub', moderator_id::text, false);
      set local role authenticated;
    elsif round_no = 3 then
      set local role postgres;
      perform set_config('request.jwt.claim.role', 'authenticated', false);
      perform set_config('request.jwt.claim.sub', moderator_id::text, false);
      set local role authenticated;
      update public.orders set lot_number = 'LOT-9215-' || round_no
      where id = 9215;
      perform set_config('request.jwt.claim.role', 'authenticated', false);
      perform set_config('request.jwt.claim.sub', moderator_id::text, false);
      set local role authenticated;
    end if;

    perform public.deposit_excess_label_stock(9215, deposits[round_no]);
    perform pg_temp.assert(
      public.deduct_excess_label_stock(9215, deducts[round_no]) = deducts[round_no],
      'three-round reconcile deducts requested quantity'
    );
    perform public.reverse_excess_label_for_order(9215);
  end loop;

  perform pg_temp.assert(
    (select count(*) = 6
     from public.excess_label_transactions
     where order_id = 9215
       and source in ('reconcile_in', 'reconcile_out')),
    'three-round reconcile retains six original audit rows'
  );
  perform pg_temp.assert(
    (select count(*) = 3
     from public.excess_label_transactions
     where order_id = 9215
       and source = 'reconcile_reverse'),
    'three-round reconcile creates one reverse row per round'
  );
  perform pg_temp.assert(
    (select count(distinct lot_number) = 3
     from public.excess_label_transactions
     where order_id = 9215
       and source in ('reconcile_in', 'reconcile_out')),
    'three-round reconcile preserves distinct lot keys across changed rounds'
  );
  set local role postgres;
end
$$;

-- Old no-op and missing order checks.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
begin
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform public.reverse_excess_label_for_order(9216);
  perform pg_temp.assert(
    not exists (
      select 1
      from public.excess_label_transactions
      where order_id = 9216
    ),
    'order with no ledger rows is a no-op'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.deduct_excess_label_stock(999999, 5)',
      'P0001',
      'Order not found or has no product'
    ),
    'deduct rejects missing order'
  );
  set local role postgres;
  perform set_config('request.jwt.claim.role', '', false);
  perform set_config('request.jwt.claim.sub', '', false);
end
$$;

select pg_temp.assert(
  not has_table_privilege('anon', 'public.excess_label_stock', 'SELECT,INSERT,UPDATE,DELETE'),
  'anon has no excess_label_stock privileges'
);

-- Dates are snapshots, and soft-deleted lots retain their audit trail.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
  user_id uuid := '00000000-0000-0000-0000-000000000203';
  v_id bigint;
  v_ledger_before bigint;
begin
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform pg_temp.assert(public.deposit_excess_label_stock(9217, 10) = 10, 'soft-delete fixture deposits stock');
  set local role postgres;
  update public.orders set production_date = date '2026-10-01', expiry_date = date '2028-10-01' where id = 9217;
  set local role authenticated;
  perform pg_temp.assert(public.deposit_excess_label_stock(9217, 2) = 12, 'different order dates merge the same product and lot');
  set local role postgres;
  perform pg_temp.assert(
    (select count(*) = 1 and min(production_date) = date '2026-11-21' and min(expiry_date) = date '2027-11-21'
     from public.excess_label_stock where product_id = 'EXCESS-A' and lot_number = 'LOT-9217'),
    'active deposit preserves original lot dates'
  );
  select id into v_id from public.excess_label_stock where product_id = 'EXCESS-A' and lot_number = 'LOT-9217';
  select count(*) into v_ledger_before from public.excess_label_transactions where product_id = 'EXCESS-A' and lot_number = 'LOT-9217';
  set local role authenticated;
  perform public.delete_excess_label_lot(v_id, '  obsolete lot  ');
  set local role postgres;
  perform pg_temp.assert(
    (select quantity = 0 and deleted_at is not null and delete_reason = 'obsolete lot' from public.excess_label_stock where id = v_id),
    'delete zeros stock and records soft-delete metadata'
  );
  perform pg_temp.assert(
    (select count(*) = v_ledger_before + 1 and max(change_qty) filter (where source = 'delete') = -12 and max(reason) filter (where source = 'delete') = 'obsolete lot' from public.excess_label_transactions where product_id = 'EXCESS-A' and lot_number = 'LOT-9217'),
    'delete records one negative full-quantity ledger row without deleting history'
  );
  set local role authenticated;
  perform pg_temp.assert(public.deduct_excess_label_stock(9217, 1) = 0, 'deduct ignores a deleted lot');
  perform pg_temp.assert(pg_temp.expect_error(format('select public.delete_excess_label_lot(%s, ''again'')', v_id), 'P0001', 'Lot already deleted'), 'delete rejects an already deleted lot');
  perform pg_temp.assert(pg_temp.expect_error(format('select public.delete_excess_label_lot(%s, '' '')', v_id), 'P0001', 'Reason is required'), 'delete requires a reason');
  perform pg_temp.assert(pg_temp.expect_error('select public.delete_excess_label_lot(999999, ''missing'')', 'P0001', 'Lot not found'), 'delete rejects a missing lot');
  perform pg_temp.assert(pg_temp.expect_error('select public.adjust_excess_label_stock(''EXCESS-A'', ''LOT-9217'', date ''2026-01-01'', date ''2027-01-01'', -1, ''nope'')', 'P0001', 'Excess label stock cannot be negative'), 'deleted lot rejects negative adjustment');
  perform pg_temp.assert(public.deposit_excess_label_stock(9217, 4) = 4, 'deposit resurrects a deleted lot');
  set local role postgres;
  perform pg_temp.assert((select deleted_at is null and production_date = date '2026-10-01' and expiry_date = date '2028-10-01' from public.excess_label_stock where id = v_id), 'deposit resurrection uses current order dates');
  set local role authenticated;
  perform public.delete_excess_label_lot(v_id, 'delete again');
  perform pg_temp.assert(public.adjust_excess_label_stock('EXCESS-A', 'LOT-9217', date '2025-01-01', date '2026-01-01', 3, 'restore') = 3, 'positive adjustment resurrects a deleted lot');
  set local role postgres;
  perform pg_temp.assert((select deleted_at is null and production_date = date '2025-01-01' and expiry_date = date '2026-01-01' from public.excess_label_stock where id = v_id), 'adjust resurrection uses supplied dates');

  set local role authenticated;
  perform public.adjust_excess_label_stock('EXCESS-A', 'LOT-9217', date '2024-01-01', date '2024-12-31', 5, 'active lot plus');
  set local role postgres;
  perform pg_temp.assert(
    (select quantity = 8
        and production_date = date '2025-01-01'
        and expiry_date = date '2026-01-01'
     from public.excess_label_stock where id = v_id)
    and (select production_date = date '2025-01-01'
           and expiry_date = date '2026-01-01'
           and source = 'manual'
         from public.excess_label_transactions
         where id = (select max(id) from public.excess_label_transactions
                     where product_id = 'EXCESS-A' and lot_number = 'LOT-9217'))
    and (select count(*) = 1 from public.excess_label_stock
         where product_id = 'EXCESS-A' and lot_number = 'LOT-9217'),
    'active-lot positive adjust preserves dates, ledger snapshot, and one stock row'
  );
  set local role authenticated;
  perform public.adjust_excess_label_stock('EXCESS-A', 'LOT-9217', date '2024-02-01', date '2025-02-01', -2, 'active lot minus');
  set local role postgres;
  perform pg_temp.assert(
    (select quantity = 6
        and production_date = date '2025-01-01'
        and expiry_date = date '2026-01-01'
     from public.excess_label_stock where id = v_id),
    'active-lot negative adjust preserves dates and reduces quantity'
  );
  set local role authenticated;
  perform public.adjust_excess_label_stock('EXCESS-A', 'LOT-9217', date '2024-03-01', date '2025-03-01', -6, 'active lot to zero');
  set local role postgres;
  perform pg_temp.assert(
    (select quantity = 0 and deleted_at is null
     from public.excess_label_stock where id = v_id),
    'active-lot adjust to zero does not soft-delete the lot'
  );
  set local role authenticated;
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-A'', ''LOT-9217'', date ''2026-02-01'', date ''2026-01-01'', 1, ''invalid dates'')',
      'P0001',
      'Expiry date must be on or after production date'
    ),
    'active-lot adjust validates invalid dates before loading stock'
  );

  perform pg_temp.assert(
    public.deposit_excess_label_stock(9221, 10) = 10
      and public.deduct_excess_label_stock(9221, 10) = 10,
    'deposit and deduct fixture consumes the lot to zero'
  );
  set local role postgres;
  update public.orders
  set production_date = date '2026-08-03', expiry_date = date '2027-08-03'
  where id = 9221;
  perform pg_temp.assert(
    (select quantity = 0 and deleted_at is null
     from public.excess_label_stock
     where product_id = 'EXCESS-A' and lot_number = 'LOT-9221'),
    'fully consumed lot remains active at zero'
  );
  set local role authenticated;
  perform pg_temp.assert(
    public.deposit_excess_label_stock(9221, 4) = 4,
    'deposit into an active zero-quantity lot restores stock'
  );
  set local role postgres;
  select id into v_id
  from public.excess_label_stock
  where product_id = 'EXCESS-A' and lot_number = 'LOT-9221';
  perform pg_temp.assert(
    (select count(*) = 1
        and min(quantity) = 4
        and min(production_date) = date '2026-08-03'
        and min(expiry_date) = date '2027-08-03'
     from public.excess_label_stock
     where product_id = 'EXCESS-A' and lot_number = 'LOT-9221')
    and (select production_date = date '2026-08-03'
                and expiry_date = date '2027-08-03'
                and source = 'reconcile_in'
         from public.excess_label_transactions
         where id = (select max(id)
                     from public.excess_label_transactions
                     where product_id = 'EXCESS-A'
                       and lot_number = 'LOT-9221'
                       and source = 'reconcile_in')),
    'deposit into an active zero-quantity lot adopts order dates in stock and ledger'
  );
  set local role authenticated;
  perform public.adjust_excess_label_stock(
    'EXCESS-A', 'LOT-9221', date '2024-01-01', date '2025-01-01',
    -4, 'empty lot fixture'
  );
  set local role postgres;
  perform pg_temp.assert(
    (select quantity = 0 and deleted_at is null
     from public.excess_label_stock where id = v_id),
    'adjust can reduce an active lot to zero without deleting it'
  );
  set local role authenticated;
  perform public.adjust_excess_label_stock(
    'EXCESS-A', 'LOT-9221', date '2025-02-01', date '2026-02-01',
    6, 'refill empty lot'
  );
  set local role postgres;
  perform pg_temp.assert(
    (select quantity = 6
        and production_date = date '2025-02-01'
        and expiry_date = date '2026-02-01'
     from public.excess_label_stock where id = v_id)
    and (select count(*) = 1
         from public.excess_label_stock
         where product_id = 'EXCESS-A' and lot_number = 'LOT-9221')
    and (select production_date = date '2025-02-01'
                and expiry_date = date '2026-02-01'
                and source = 'manual'
         from public.excess_label_transactions
         where id = (select max(id)
                     from public.excess_label_transactions
                     where product_id = 'EXCESS-A'
                       and lot_number = 'LOT-9221')),
    'positive adjust into an active zero-quantity lot adopts supplied dates in stock and ledger'
  );
  set local role authenticated;
  perform public.adjust_excess_label_stock(
    'EXCESS-A', 'LOT-9221', date '2025-03-01', date '2026-03-01',
    -6, 'empty lot for negative test'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.adjust_excess_label_stock(''EXCESS-A'', ''LOT-9221'', date ''2025-04-01'', date ''2026-04-01'', -1, ''negative empty lot'')',
      'P0001',
      'Excess label stock cannot be negative'
    ),
    'negative adjust on an active zero-quantity lot is rejected'
  );
  set local role postgres;
  perform pg_temp.assert(
    (select quantity = 0 and deleted_at is null
     from public.excess_label_stock where id = v_id),
    'rejected negative adjust leaves the empty lot unchanged'
  );

  set local role authenticated;
  perform public.adjust_excess_label_stock('EXCESS-A', 'LOT-9218', date '2026-11-21', date '2027-11-21', 10, 'reverse date fixture');
  set local role postgres;
  insert into public.excess_label_transactions(product_id, lot_number, production_date, expiry_date, change_qty, source, order_id)
  values ('EXCESS-A', 'LOT-9218', date '2025-01-01', date '2025-12-31', 5, 'reconcile_in', 9218),
         ('EXCESS-A', 'LOT-9218', date '2026-01-01', date '2026-12-31', -3, 'reconcile_out', 9218);
  set local role authenticated;
  perform public.reverse_excess_label_for_order(9218);
  set local role postgres;
  perform pg_temp.assert((select quantity = 8 from public.excess_label_stock where product_id = 'EXCESS-A' and lot_number = 'LOT-9218'), 'reverse accepts different ledger dates for one product and lot');

  set local role authenticated;
  perform public.adjust_excess_label_stock('EXCESS-A', 'LOT-9219', date '2026-11-21', date '2027-11-21', 5, 'initial');
  perform public.deduct_excess_label_stock(9219, 3);
  set local role postgres;
  select id into v_id from public.excess_label_stock where product_id = 'EXCESS-A' and lot_number = 'LOT-9219';
  set local role authenticated;
  perform public.delete_excess_label_lot(v_id, 'delete before reverse in');
  perform public.reverse_excess_label_for_order(9219);
  set local role postgres;
  perform pg_temp.assert((select quantity = 3 and deleted_at is null from public.excess_label_stock where id = v_id), 'reverse resurrects a deleted lot when it returns labels');

  set local role authenticated;
  perform public.deposit_excess_label_stock(9220, 5);
  set local role postgres;
  select id into v_id from public.excess_label_stock where product_id = 'EXCESS-A' and lot_number = 'LOT-9220';
  set local role authenticated;
  perform public.delete_excess_label_lot(v_id, 'delete before reverse out');
  perform pg_temp.assert(pg_temp.expect_error_fragment('select public.reverse_excess_label_for_order(9220)', '23514', 'violates check constraint'), 'reverse rejects pulling labels from a deleted lot');
  set local role postgres;
  perform set_config('request.jwt.claim.sub', user_id::text, false);
  set local role authenticated;
  perform pg_temp.assert(pg_temp.expect_error(format('select public.delete_excess_label_lot(%s, ''no permission'')', v_id), 'P0001', 'Manager permission is required'), 'normal user cannot delete a lot');
  set local role postgres;
end
$$;

-- Department-level access controls deduction only; deposit and reverse remain available.
do $$
declare
  moderator_id uuid := '00000000-0000-0000-0000-000000000201';
  user_id uuid := '00000000-0000-0000-0000-000000000203';
  used integer;
  stock_before integer;
  ledger_before bigint;
  ledger_total_before bigint;
begin
  set local role postgres;
  perform set_config('request.jwt.claim.role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', moderator_id::text, false);
  set local role authenticated;

  perform pg_temp.assert(
    public.excess_label_department_allowed('PD ฝ่ายขายใดก็ได้')
      and public.excess_label_department_allowed('PD    ฝ่ายผลิต')
      and not public.excess_label_department_allowed('WH คลังสินค้า')
      and not public.excess_label_department_allowed('UNKNOWN   ฝ่าย')
      and not public.excess_label_department_allowed('')
      and not public.excess_label_department_allowed('   ')
      and not public.excess_label_department_allowed(NULL),
    'department access parses the code and denies unknown, blank, and null values'
  );
  perform pg_temp.assert(
    has_function_privilege(
      'authenticated',
      'public.excess_label_department_allowed(text)',
      'EXECUTE'
    )
    and has_function_privilege(
      'authenticated',
      'public.set_department_excess_label_access(text,boolean)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'anon',
      'public.excess_label_department_allowed(text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'anon',
      'public.set_department_excess_label_access(text,boolean)',
      'EXECUTE'
    ),
    'new access functions are granted only to authenticated users'
  );
  perform pg_temp.assert(
    (select can_use_excess_labels from public.departments where code = 'PD')
      and not (select can_use_excess_labels
               from public.departments where code = 'WH')
      and not exists (
        select 1
        from public.departments
        where code <> 'PD' and can_use_excess_labels
      ),
    'PD access is enabled and other departments default to disabled'
  );

  perform public.set_department_excess_label_access('WH', false);
  perform pg_temp.assert(
    public.deposit_excess_label_stock(9222, 8) = 8,
    'disabled department may still deposit excess labels'
  );
  select quantity into stock_before
  from public.excess_label_stock
  where product_id = 'EXCESS-A' and lot_number = 'LOT-9222';
  select count(*) into ledger_before
  from public.excess_label_transactions
  where order_id = 9222 and source = 'reconcile_out';
  select count(*) into ledger_total_before
  from public.excess_label_transactions
  where order_id = 9222;
  select public.deduct_excess_label_stock(9222, 3) into used;
  perform pg_temp.assert(
    used = 0
      and (select quantity = stock_before
           from public.excess_label_stock
           where product_id = 'EXCESS-A' and lot_number = 'LOT-9222')
      and (select count(*) = ledger_before
           from public.excess_label_transactions
           where order_id = 9222 and source = 'reconcile_out')
      and (select count(*) = ledger_total_before
           from public.excess_label_transactions
           where order_id = 9222),
    'disabled department deduction returns zero without stock or ledger changes'
  );

  perform pg_temp.assert(
    public.deposit_excess_label_stock(9224, 10) = 10,
    'deposit remains allowed while the order department is disabled'
  );
  perform public.set_department_excess_label_access('WH', true);
  update public.departments set is_active = false where code = 'WH';
  perform pg_temp.assert(
    public.excess_label_department_allowed('WH คลังสินค้า'),
    'department access does not depend on active status'
  );
  update public.departments set is_active = true where code = 'WH';
  select public.deduct_excess_label_stock(9222, 3) into used;
  perform pg_temp.assert(
    used = 3
      and (select quantity = 5
           from public.excess_label_stock
           where product_id = 'EXCESS-A' and lot_number = 'LOT-9222')
      and (select count(*) = ledger_before + 1
           from public.excess_label_transactions
           where order_id = 9222 and source = 'reconcile_out'),
    'manager can enable another department and its order can deduct'
  );

  select public.deduct_excess_label_stock(9223, 3) into used;
  perform pg_temp.assert(
    used = 3
      and (select quantity = 7
           from public.excess_label_stock
           where product_id = 'EXCESS-A' and lot_number = 'LOT-ACCESS-SHARED'),
    'PD order deducts the shared lot before access is disabled'
  );
  select quantity into stock_before
  from public.excess_label_stock
  where product_id = 'EXCESS-A' and lot_number = 'LOT-ACCESS-SHARED';
  select count(*) into ledger_before
  from public.excess_label_transactions
  where order_id = 9223;

  perform public.set_department_excess_label_access('PD', false);
  select public.deduct_excess_label_stock(9223, 2) into used;
  perform pg_temp.assert(
    used = 0
      and (select quantity = stock_before
           from public.excess_label_stock
           where product_id = 'EXCESS-A' and lot_number = 'LOT-ACCESS-SHARED')
      and (select count(*) = ledger_before
           from public.excess_label_transactions
           where order_id = 9223),
    'disabled PD deduction returns zero without stock or ledger changes'
  );

  perform public.reverse_excess_label_for_order(9223);
  perform pg_temp.assert(
    (select quantity = 10
     from public.excess_label_stock
     where product_id = 'EXCESS-A' and lot_number = 'LOT-ACCESS-SHARED')
      and (select count(*) = 1
           from public.excess_label_transactions
           where order_id = 9223 and source = 'reconcile_reverse'),
    'reverse restores deducted labels even after department access is disabled'
  );

  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.set_department_excess_label_access(''MISSING'', true)',
      'P0001',
      'Department not found'
    ),
    'manager cannot enable access for a missing department'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.set_department_excess_label_access(''WH'', NULL::boolean)',
      'P0001',
      'Department code and access value are required'
    ),
    'manager cannot set null department access'
  );
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.set_department_excess_label_access(NULL::text, true)',
      'P0001',
      'Department code and access value are required'
    ),
    'manager cannot set null department code'
  );

  set local role postgres;
  perform set_config('request.jwt.claim.sub', user_id::text, false);
  set local role authenticated;
  perform pg_temp.assert(
    pg_temp.expect_error(
      'select public.set_department_excess_label_access(''WH'', true)',
      'P0001',
      'Manager permission is required'
    ),
    'normal user cannot change department access'
  );

  set local role postgres;
  perform set_config('request.jwt.claim.role', '', false);
  perform set_config('request.jwt.claim.sub', '', false);
  set local role anon;
  perform pg_temp.assert(
    pg_temp.expect_error_fragment(
      'select public.excess_label_department_allowed(''PD ฝ่ายผลิต'')',
      '42501',
      'permission denied for function excess_label_department_allowed'
    ),
    'anon cannot call the department access function'
  );
  perform pg_temp.assert(
    pg_temp.expect_error_fragment(
      'select public.set_department_excess_label_access(''WH'', true)',
      '42501',
      'permission denied for function set_department_excess_label_access'
    ),
    'anon cannot call the department access RPC'
  );
  set local role postgres;
  perform set_config('request.jwt.claim.role', '', false);
  perform set_config('request.jwt.claim.sub', '', false);
end
$$;

reset role;
rollback;

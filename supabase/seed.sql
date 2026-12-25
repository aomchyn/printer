-- LOCAL DEVELOPMENT SEED ONLY
-- Loaded by `supabase db reset` (see [db.seed] in config.toml).
-- Never runs on `supabase db push` unless --include-seed is passed.
--
-- Test accounts (local only, do not reuse anywhere else):
--   mode@mail.com   / LocalTest#2026  role: moderator
--   mode2@mail.com  / LocalTest#2026  role: moderator
--     (use mode2 to create a department, then delete mode2 from mode
--      to check the department created_by cleanup)

do $$
declare
  test_password constant text := 'LocalTest#2026';
  account record;
begin
  for account in
    select *
    from (values
      ('00000000-0000-0000-0000-00000000a001'::uuid, 'mode@mail.com', 'Test Moderator', 'moderator'),
      ('00000000-0000-0000-0000-00000000a002'::uuid, 'mode2@mail.com', 'Test Moderator 2', 'moderator')
    ) as t(id, email, name, role)
  loop
    insert into auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at,
      confirmation_token,
      recovery_token,
      email_change,
      email_change_token_new
    )
    values (
      '00000000-0000-0000-0000-000000000000',
      account.id,
      'authenticated',
      'authenticated',
      account.email,
      extensions.crypt(test_password, extensions.gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}',
      '{}',
      now(),
      now(),
      '',
      '',
      '',
      ''
    );

    insert into auth.identities (
      id,
      user_id,
      provider_id,
      identity_data,
      provider,
      last_sign_in_at,
      created_at,
      updated_at
    )
    values (
      gen_random_uuid(),
      account.id,
      account.id::text,
      jsonb_build_object(
        'sub', account.id::text,
        'email', account.email,
        'email_verified', true
      ),
      'email',
      now(),
      now(),
      now()
    );

    insert into public.users (id, email, name, role)
    values (account.id, account.email, account.name, account.role);
  end loop;
end
$$;

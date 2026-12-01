-- KAN-35 (with KAN-63): personal data in the profile is masked by default.
--
-- First name, last name and email are shown starred (e.g. "K*****",
-- "k****@e****.com") and revealed only after the user re-enters their
-- password. The check runs in the database, so the client never receives the
-- real values without a correct password.

-- 1. Clients can no longer read first_name / last_name from public.profiles.
--    They stay updatable by the owner (column UPDATE grants are unchanged).
revoke select on table public.profiles from authenticated;
grant select (id, username, is_verified, lappsy_balance, created_at, updated_at)
  on table public.profiles to authenticated;

-- 2. Masking helpers in a schema that PostgREST does not expose. Internal
--    only: called by the SECURITY DEFINER functions below (owner postgres).
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.mask_personal_name(p_value text)
  returns text
  language sql
  immutable
  set search_path to ''
  as $function$
  select case
    when p_value is null or btrim(p_value) = '' then null
    -- Fixed number of stars, so the mask does not reveal the length.
    else left(btrim(p_value), 1) || '*****'
  end;
$function$;

create or replace function private.mask_personal_email(p_value text)
  returns text
  language sql
  immutable
  set search_path to ''
  as $function$
  select case
    when p_value is null or position('@' in p_value) = 0 then null
    else
      left(split_part(p_value, '@', 1), 1) || '****@'
      || left(split_part(p_value, '@', 2), 1) || '****'
      || coalesce(
        '.' || nullif(substring(split_part(p_value, '@', 2) from '\.([^.]+)$'), ''),
        ''
      )
  end;
$function$;

revoke all on function private.mask_personal_name(text) from public, anon, authenticated;
revoke all on function private.mask_personal_email(text) from public, anon, authenticated;
grant execute on function private.mask_personal_name(text) to postgres, service_role;
grant execute on function private.mask_personal_email(text) to postgres, service_role;

-- 3. Masked personal data of the signed-in user.
create or replace function public.get_my_personal_data_masked()
  returns table (
    first_name text,
    last_name  text,
    email      text
  )
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
  select
    private.mask_personal_name(p.first_name),
    private.mask_personal_name(p.last_name),
    private.mask_personal_email(u.email::text)
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = (select auth.uid());
$function$;

revoke all on function public.get_my_personal_data_masked() from public, anon;
grant execute on function public.get_my_personal_data_masked() to authenticated, postgres, service_role;

-- 4. Reveal attempts, for rate limiting wrong passwords. No API access.
create table public.personal_data_reveal_attempts (
  id           bigint generated always as identity primary key,
  user_id      uuid        not null references auth.users (id) on delete cascade,
  succeeded    boolean     not null,
  attempted_at timestamptz not null default now()
);

create index personal_data_reveal_attempts_user_time_idx
  on public.personal_data_reveal_attempts (user_id, attempted_at desc);

alter table public.personal_data_reveal_attempts enable row level security;
revoke all on table public.personal_data_reveal_attempts from anon, authenticated;
grant all on table public.personal_data_reveal_attempts to postgres, service_role;

-- 5. Reveal the real values after checking the password.
--
-- status:
--   'ok'                 the password is correct, real values returned
--   'invalid_password'   wrong password (counted towards the limit)
--   'too_many_attempts'  5 wrong passwords in the last 15 minutes, returned
--                        on the 5th wrong password itself and on every call
--                        after it until the window passes
--
-- A wrong password returns a status instead of raising, so the failed attempt
-- is committed and counts towards the limit.
create or replace function public.reveal_my_personal_data(p_password text)
  returns table (
    status     text,
    first_name text,
    last_name  text,
    email      text
  )
  language plpgsql
  volatile
  security definer
  set search_path to ''
  as $function$
declare
  v_user_id  uuid := (select auth.uid());
  v_hash     text;
  v_failures integer;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  -- Serialize attempts of one user, so parallel requests cannot skip the limit.
  perform pg_advisory_xact_lock(hashtextextended('reveal_my_personal_data:' || v_user_id::text, 0));

  delete from public.personal_data_reveal_attempts a
  where a.user_id = v_user_id
    and a.attempted_at < now() - interval '1 day';

  select count(*)
  into v_failures
  from public.personal_data_reveal_attempts a
  where a.user_id = v_user_id
    and not a.succeeded
    and a.attempted_at > now() - interval '15 minutes';

  if v_failures >= 5 then
    return query select 'too_many_attempts'::text, null::text, null::text, null::text;
    return;
  end if;

  select u.encrypted_password
  into v_hash
  from auth.users u
  where u.id = v_user_id;

  if p_password is null
    or p_password = ''
    or v_hash is null
    or v_hash = ''
    or extensions.crypt(p_password, v_hash) <> v_hash
  then
    insert into public.personal_data_reveal_attempts (user_id, succeeded)
    values (v_user_id, false);
    if v_failures + 1 >= 5 then
      return query select 'too_many_attempts'::text, null::text, null::text, null::text;
      return;
    end if;
    return query select 'invalid_password'::text, null::text, null::text, null::text;
    return;
  end if;

  insert into public.personal_data_reveal_attempts (user_id, succeeded)
  values (v_user_id, true);

  return query
  select 'ok'::text, p.first_name, p.last_name, u.email::text
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = v_user_id;
end;
$function$;

revoke all on function public.reveal_my_personal_data(text) from public, anon;
grant execute on function public.reveal_my_personal_data(text) to authenticated, postgres, service_role;

-- KAN-91 (Step 1): Automatic user verification at net +1000 deal votes.
--
-- A user earns `profiles.is_verified = true` automatically when
-- SUM(confirmations - denials) >= 1000 across their visible deals
-- (`moderation_status IN ('approved', 'in_moderation')`).
--
-- `profiles.verified_override` preserves manual admin overrides:
--   NULL  -> automatic (`net_votes >= 1000`)
--   true  -> manually verified by admin (even below +1000)
--   false -> manually revoked by admin (even at or above +1000)

-- 1. Columns and grants ------------------------------------------------------

alter table public.profiles
  add column if not exists net_votes integer not null default 0,
  add column if not exists verified_override boolean;

comment on column public.profiles.net_votes is
  'Live sum of (confirmations - denials) across the user''s visible deals (approved or in_moderation).';

comment on column public.profiles.verified_override is
  'Optional admin override for is_verified. NULL means automatic verification when net_votes >= 1000.';

-- Owners can read their live net vote score; never client-updatable.
grant select (net_votes) on table public.profiles to authenticated;

-- 2. Shared threshold helper -------------------------------------------------

create or replace function public.verification_net_votes_threshold()
  returns integer
  language sql
  immutable
  set search_path to ''
  as $function$
  select 1000;
$function$;

revoke all on function public.verification_net_votes_threshold() from public;
grant execute on function public.verification_net_votes_threshold()
  to anon, authenticated, postgres, service_role;

-- 3. Verification sync triggers ----------------------------------------------

create or replace function private.sync_profile_verification_state()
  returns trigger
  language plpgsql
  set search_path to ''
  as $function$
declare
  v_threshold constant integer := public.verification_net_votes_threshold();
begin
  if tg_op = 'INSERT' then
    if new.is_verified
      and new.verified_override is null
      and new.net_votes < v_threshold then
      new.verified_override := true;
    end if;
    new.is_verified := coalesce(new.verified_override, new.net_votes >= v_threshold);
    return new;
  end if;

  -- Inside internal recalculation or admin RPC we trust verified_override directly.
  if current_setting('lappka.syncing_verification', true) = 'true' then
    new.is_verified := coalesce(new.verified_override, new.net_votes >= v_threshold);
    return new;
  end if;

  -- If seed.sql or service_role updates `is_verified` directly without touching
  -- `verified_override`, mirror that intent into `verified_override` so later
  -- vote triggers do not silently revert it.
  if new.is_verified is distinct from old.is_verified
    and new.verified_override is not distinct from old.verified_override then
    new.verified_override := case
      when new.is_verified = (new.net_votes >= v_threshold) then null
      else new.is_verified
    end;
  end if;

  new.is_verified := coalesce(new.verified_override, new.net_votes >= v_threshold);
  return new;
end;
$function$;

revoke all on function private.sync_profile_verification_state()
  from public, anon, authenticated;
grant execute on function private.sync_profile_verification_state()
  to postgres, service_role;

drop trigger if exists profiles_sync_verification_state on public.profiles;
create trigger profiles_sync_verification_state
  before insert or update on public.profiles
  for each row execute function private.sync_profile_verification_state();

create or replace function private.recalculate_user_net_votes(p_user_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path to ''
  as $function$
declare
  v_threshold constant integer := public.verification_net_votes_threshold();
  v_net integer;
begin
  if p_user_id is null then
    return;
  end if;

  -- Lock the profile before aggregating. Concurrent vote triggers for the same
  -- author wait here, then compute their SUM against the newly committed state.
  perform 1
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    return;
  end if;

  select least(
    greatest(coalesce(sum((d.confirmations - d.denials)::bigint), 0), -2147483648),
    2147483647
  )::integer
  into v_net
  from public.deals d
  where d.created_by = p_user_id
    and d.moderation_status::text in ('approved', 'in_moderation');

  perform set_config('lappka.syncing_verification', 'true', true);
  begin
    update public.profiles p
    set
      net_votes = v_net,
      is_verified = coalesce(p.verified_override, v_net >= v_threshold)
    where p.id = p_user_id
      and (
        p.net_votes is distinct from v_net
        or p.is_verified is distinct from coalesce(p.verified_override, v_net >= v_threshold)
      );
  exception when others then
    perform set_config('lappka.syncing_verification', '', true);
    raise;
  end;
  perform set_config('lappka.syncing_verification', '', true);
end;
$function$;

revoke all on function private.recalculate_user_net_votes(uuid)
  from public, anon, authenticated;
grant execute on function private.recalculate_user_net_votes(uuid)
  to postgres, service_role;

create or replace function private.handle_deal_author_verification_change()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
  as $function$
begin
  if tg_op = 'DELETE' then
    perform private.recalculate_user_net_votes(old.created_by);
    return old;
  end if;

  if tg_op = 'UPDATE' and old.created_by is distinct from new.created_by then
    perform private.recalculate_user_net_votes(old.created_by);
  end if;

  perform private.recalculate_user_net_votes(new.created_by);
  return new;
end;
$function$;

revoke all on function private.handle_deal_author_verification_change()
  from public, anon, authenticated;
grant execute on function private.handle_deal_author_verification_change()
  to postgres, service_role;

drop trigger if exists deals_recalculate_author_verification on public.deals;
create trigger deals_recalculate_author_verification
  after insert or delete or update of confirmations, denials, moderation_status, created_by
  on public.deals
  for each row execute function private.handle_deal_author_verification_change();

-- 4. Update admin RPCs -------------------------------------------------------

create or replace function public.admin_set_user_verified(
  p_user_id     uuid,
  p_is_verified boolean
)
  returns void
  language plpgsql
  security definer
  set search_path to 'public', 'private'
  as $function$
declare
  v_threshold constant integer := public.verification_net_votes_threshold();
  v_found boolean := false;
begin
  if not private.is_admin() then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  if p_user_id is null or p_is_verified is null then
    raise exception 'user_id and is_verified are required' using errcode = '22023';
  end if;

  perform set_config('lappka.syncing_verification', 'true', true);
  begin
    update public.profiles
    set
      verified_override = case
        when p_is_verified then true
        when net_votes >= v_threshold then false
        else null
      end
    where id = p_user_id;

    v_found := found;
  exception when others then
    perform set_config('lappka.syncing_verification', '', true);
    raise;
  end;
  perform set_config('lappka.syncing_verification', '', true);

  if not v_found then
    raise exception 'unknown user' using errcode = '23503';
  end if;
end;
$function$;

revoke all on function public.admin_set_user_verified(uuid, boolean) from public, anon;
grant execute on function public.admin_set_user_verified(uuid, boolean)
  to authenticated, postgres, service_role;

drop function if exists public.admin_list_users(text, text, integer, integer);

create function public.admin_list_users(
  p_query  text    default null,
  p_filter text    default 'all',
  p_limit  integer default 50,
  p_offset integer default 0
)
  returns table (
    id             uuid,
    username       text,
    is_admin       boolean,
    is_verified    boolean,
    net_votes      integer,
    is_banned      boolean,
    ban_reason     text,
    banned_at      timestamp with time zone,
    lappsy_balance integer,
    created_at     timestamp with time zone,
    deals_count    bigint
  )
  language plpgsql
  stable
  security definer
  set search_path to 'public', 'private'
  as $function$
declare
  v_filter text := coalesce(nullif(btrim(p_filter), ''), 'all');
  v_query text := nullif(btrim(p_query), '');
  v_like text;
begin
  if not private.is_admin() then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  if v_filter not in ('all', 'banned', 'admins', 'verified') then
    raise exception 'invalid user filter: %', v_filter using errcode = '22023';
  end if;

  if v_query is not null then
    v_like := '%'
      || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_')
      || '%';
  end if;

  return query
  select
    p.id,
    p.username::text,
    p.is_admin,
    p.is_verified,
    p.net_votes,
    p.is_banned,
    p.ban_reason,
    p.banned_at,
    p.lappsy_balance,
    p.created_at,
    (select count(*) from public.deals d where d.created_by = p.id) as deals_count
  from public.profiles p
  where (v_like is null or coalesce(p.username::text, '') ilike v_like escape '\')
    and (
      v_filter = 'all'
      or (v_filter = 'banned' and p.is_banned)
      or (v_filter = 'admins' and p.is_admin)
      or (v_filter = 'verified' and p.is_verified)
    )
  order by p.is_banned desc, p.is_admin desc, p.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

revoke all on function public.admin_list_users(text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, text, integer, integer)
  to authenticated, postgres, service_role;

-- 5. Backfill existing profiles ----------------------------------------------

do $backfill$
declare
  v_threshold constant integer := public.verification_net_votes_threshold();
begin
  perform set_config('lappka.syncing_verification', 'true', true);
  begin
    with scores as (
      select
        p.id,
        least(
          greatest(coalesce(sum((d.confirmations - d.denials)::bigint), 0), -2147483648),
          2147483647
        )::integer as net_votes
      from public.profiles p
      left join public.deals d
        on d.created_by = p.id
       and d.moderation_status::text in ('approved', 'in_moderation')
      group by p.id
    )
    update public.profiles p
    set
      net_votes = s.net_votes,
      verified_override = case
        when p.is_verified and s.net_votes < v_threshold then true
        else p.verified_override
      end,
      is_verified = coalesce(
        case
          when p.is_verified and s.net_votes < v_threshold then true
          else p.verified_override
        end,
        s.net_votes >= v_threshold
      )
    from scores s
    where p.id = s.id;
  exception when others then
    perform set_config('lappka.syncing_verification', '', true);
    raise;
  end;
  perform set_config('lappka.syncing_verification', '', true);
end;
$backfill$;

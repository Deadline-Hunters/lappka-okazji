-- KAN-91 (Step 4): Remote favorite categories sync, push token registry, and
-- 20-minute early deal notification queue.
--
-- Deals remain visible on the map immediately for everyone.
-- Subscribers with matching `favorite_categories` and `notifications_enabled`
-- receive a `deal_notifications` row:
--   * verified users (`is_verified = true`): deliver_at = now(), is_early_access = true
--   * other users:                           deliver_at = now() + 20 minutes, is_early_access = false
--
-- RLS restricts reads on `deal_notifications` strictly to
-- `user_id = (SELECT auth.uid()) AND deliver_at <= now()`.

-- 1. Remote user preferences -------------------------------------------------

create table if not exists public.user_preferences (
  user_id               uuid                     not null references public.profiles(id) on delete cascade,
  favorite_categories   text[]                   not null default '{}'::text[],
  notifications_enabled boolean                  not null default true,
  updated_at            timestamp with time zone not null default now(),
  constraint user_preferences_pkey primary key (user_id)
);

alter table public.user_preferences enable row level security;

revoke all on table public.user_preferences from anon;
grant select, insert, update, delete on table public.user_preferences to authenticated;
grant all on table public.user_preferences to postgres, service_role;

drop policy if exists "user_preferences_select_own" on public.user_preferences;
create policy "user_preferences_select_own" on public.user_preferences
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "user_preferences_insert_own" on public.user_preferences;
create policy "user_preferences_insert_own" on public.user_preferences
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "user_preferences_update_own" on public.user_preferences;
create policy "user_preferences_update_own" on public.user_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "user_preferences_delete_own" on public.user_preferences;
create policy "user_preferences_delete_own" on public.user_preferences
  for delete to authenticated
  using (user_id = (select auth.uid()));

drop trigger if exists user_preferences_set_updated_at on public.user_preferences;
create trigger user_preferences_set_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

create or replace function private.validate_user_favorite_categories()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
  as $function$
declare
  v_cat text;
  v_seen text[] := '{}'::text[];
begin
  if new.favorite_categories is null then
    new.favorite_categories := '{}'::text[];
    return new;
  end if;

  foreach v_cat in array new.favorite_categories loop
    if v_cat is null or btrim(v_cat) = '' then
      raise exception 'favorite category cannot be null or empty'
        using errcode = '22023';
    end if;

    if v_cat = any(v_seen) then
      raise exception 'duplicate favorite category: %', v_cat
        using errcode = '22023';
    end if;

    if not exists (select 1 from public.categories c where c.id = v_cat) then
      raise exception 'unknown category: %', v_cat
        using errcode = '23503';
    end if;

    v_seen := array_append(v_seen, v_cat);
  end loop;

  return new;
end;
$function$;

revoke all on function private.validate_user_favorite_categories()
  from public, anon, authenticated;
grant execute on function private.validate_user_favorite_categories()
  to postgres, service_role;

drop trigger if exists user_preferences_validate_categories on public.user_preferences;
create trigger user_preferences_validate_categories
  before insert or update of favorite_categories on public.user_preferences
  for each row execute function private.validate_user_favorite_categories();

create or replace function public.upsert_my_preferences(
  p_favorite_categories   text[],
  p_notifications_enabled boolean default null
)
  returns table (
    favorite_categories   text[],
    notifications_enabled boolean,
    updated_at            timestamp with time zone
  )
  language plpgsql
  volatile
  security definer
  set search_path to 'public'
  as $function$
declare
  v_user uuid := auth.uid();
  v_categories text[];
  v_enabled boolean;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  -- Deduplicate while preserving input order.
  select coalesce(
    array_agg(dedup.category_id order by dedup.first_pos),
    '{}'::text[]
  )
  into v_categories
  from (
    select u.category_id, min(u.pos) as first_pos
    from unnest(coalesce(p_favorite_categories, '{}'::text[]))
      with ordinality as u(category_id, pos)
    where u.category_id is not null and btrim(u.category_id) <> ''
    group by u.category_id
  ) dedup;

  if exists (
    select 1
    from unnest(v_categories) as cid
    left join public.categories c on c.id = cid
    where c.id is null
  ) then
    raise exception 'unknown favorite category' using errcode = '23503';
  end if;

  if p_notifications_enabled is not null then
    v_enabled := p_notifications_enabled;
  else
    select up.notifications_enabled
    into v_enabled
    from public.user_preferences up
    where up.user_id = v_user;
    v_enabled := coalesce(v_enabled, true);
  end if;

  return query
  insert into public.user_preferences as up (
    user_id,
    favorite_categories,
    notifications_enabled
  )
  values (v_user, v_categories, v_enabled)
  on conflict (user_id) do update set
    favorite_categories = excluded.favorite_categories,
    notifications_enabled = excluded.notifications_enabled,
    updated_at = now()
  returning
    up.favorite_categories,
    up.notifications_enabled,
    up.updated_at;
end;
$function$;

revoke all on function public.upsert_my_preferences(text[], boolean) from public, anon;
grant execute on function public.upsert_my_preferences(text[], boolean)
  to authenticated, postgres, service_role;

-- 2. Push token registry (for production FCM/APNs workers) -------------------

create table if not exists public.user_push_tokens (
  id         uuid                     not null default gen_random_uuid(),
  user_id    uuid                     not null references public.profiles(id) on delete cascade,
  token      text                     not null,
  platform   text                     not null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint user_push_tokens_pkey primary key (id),
  constraint user_push_tokens_token_key unique (token),
  constraint user_push_tokens_token_check check (char_length(btrim(token)) between 8 and 512),
  constraint user_push_tokens_platform_check check (platform in ('android', 'ios', 'web'))
);

create index if not exists user_push_tokens_user_id_idx
  on public.user_push_tokens using btree (user_id);

alter table public.user_push_tokens enable row level security;

revoke all on table public.user_push_tokens from anon, authenticated;
grant select on table public.user_push_tokens to authenticated;
grant all on table public.user_push_tokens to postgres, service_role;

drop policy if exists "user_push_tokens_select_own" on public.user_push_tokens;
create policy "user_push_tokens_select_own" on public.user_push_tokens
  for select to authenticated
  using (user_id = (select auth.uid()));

drop trigger if exists user_push_tokens_set_updated_at on public.user_push_tokens;
create trigger user_push_tokens_set_updated_at
  before update on public.user_push_tokens
  for each row execute function public.set_updated_at();

create or replace function public.register_push_token(
  p_token    text,
  p_platform text
)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path to 'public'
  as $function$
declare
  v_user uuid := auth.uid();
  v_token text := nullif(btrim(p_token), '');
  v_platform text := lower(btrim(coalesce(p_platform, '')));
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if v_token is null or char_length(v_token) not between 8 and 512 then
    raise exception 'invalid push token' using errcode = '22023';
  end if;

  if v_platform not in ('android', 'ios', 'web') then
    raise exception 'invalid platform' using errcode = '22023';
  end if;

  -- Multi-account handoff: re-assign the device token to the currently signed-in account.
  insert into public.user_push_tokens (user_id, token, platform)
  values (v_user, v_token, v_platform)
  on conflict (token) do update set
    user_id = excluded.user_id,
    platform = excluded.platform,
    updated_at = now();
end;
$function$;

create or replace function public.unregister_push_token(p_token text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path to 'public'
  as $function$
declare
  v_user uuid := auth.uid();
  v_token text := nullif(btrim(p_token), '');
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if v_token is null then
    return;
  end if;

  delete from public.user_push_tokens upt
  where upt.user_id = v_user
    and upt.token = v_token;
end;
$function$;

revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text)
  to authenticated, postgres, service_role;

revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text)
  to authenticated, postgres, service_role;

-- 3. Deal notification queue (0 min verified, +20 min standard) --------------

create table if not exists public.deal_notifications (
  id              uuid                     not null default gen_random_uuid(),
  deal_id         uuid                     not null references public.deals(id) on delete cascade,
  user_id         uuid                     not null references public.profiles(id) on delete cascade,
  category_id     text                     not null references public.categories(id),
  deal_title      text                     not null,
  location_name   text                     not null,
  is_early_access boolean                  not null default false,
  deliver_at      timestamp with time zone not null,
  delivered_at    timestamp with time zone,
  created_at      timestamp with time zone not null default now(),
  constraint deal_notifications_pkey primary key (id),
  constraint deal_notifications_deal_user_key unique (deal_id, user_id)
);

create index if not exists deal_notifications_user_due_idx
  on public.deal_notifications using btree (user_id, deliver_at)
  where delivered_at is null;

create index if not exists deal_notifications_due_dispatch_idx
  on public.deal_notifications using btree (deliver_at)
  where delivered_at is null;

alter table public.deal_notifications enable row level security;

revoke all on table public.deal_notifications from anon, authenticated;
grant select on table public.deal_notifications to authenticated;
grant all on table public.deal_notifications to postgres, service_role;

-- Timing gate: unverified users cannot read or receive Realtime inserts until deliver_at.
drop policy if exists "deal_notifications_select_due_own" on public.deal_notifications;
create policy "deal_notifications_select_due_own" on public.deal_notifications
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and deliver_at <= now()
    and exists (
      select 1
      from public.profiles p
      join public.user_preferences up on up.user_id = p.id
      where p.id = deal_notifications.user_id
        and not p.is_banned
        and up.notifications_enabled
        and deal_notifications.category_id = any(up.favorite_categories)
    )
  );

-- 4. Enqueue trigger on deals + fast-forward trigger on verification ---------

create or replace function private.enqueue_favorite_deal_notifications()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
  as $function$
declare
  v_now timestamptz := now();
  v_location_name text;
begin
  if new.moderation_status::text not in ('approved', 'in_moderation') then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.moderation_status::text in ('approved', 'in_moderation') then
    return new;
  end if;

  if new.valid_until is not null and new.valid_until <= v_now then
    return new;
  end if;

  select coalesce(
    case when new.brand_id is not null and b.name is not null then 'Sieć ' || b.name end,
    l.name,
    'Sklep'
  )
  into v_location_name
  from public.locations l
  left join public.brands b on b.id = new.brand_id
  where l.id = new.location_id;

  insert into public.deal_notifications (
    deal_id,
    user_id,
    category_id,
    deal_title,
    location_name,
    is_early_access,
    deliver_at
  )
  select
    new.id,
    up.user_id,
    new.category_id,
    new.title,
    coalesce(v_location_name, 'Sklep'),
    p.is_verified,
    case
      when p.is_verified then v_now
      else v_now + interval '20 minutes'
    end
  from public.user_preferences up
  join public.profiles p on p.id = up.user_id
  where up.notifications_enabled
    and not p.is_banned
    and up.user_id is distinct from new.created_by
    and new.category_id = any(up.favorite_categories)
  on conflict (deal_id, user_id) do nothing;

  return new;
end;
$function$;

revoke all on function private.enqueue_favorite_deal_notifications()
  from public, anon, authenticated;
grant execute on function private.enqueue_favorite_deal_notifications()
  to postgres, service_role;

drop trigger if exists deals_enqueue_favorite_notifications on public.deals;
create trigger deals_enqueue_favorite_notifications
  after insert or update of moderation_status on public.deals
  for each row execute function private.enqueue_favorite_deal_notifications();

create or replace function private.fast_forward_notifications_on_verify()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
  as $function$
begin
  if new.is_verified and not old.is_verified and not new.is_banned then
    update public.deal_notifications dn
    set
      deliver_at = least(dn.deliver_at, now()),
      is_early_access = true
    where dn.user_id = new.id
      and dn.delivered_at is null
      and dn.deliver_at > now();
  end if;

  return new;
end;
$function$;

revoke all on function private.fast_forward_notifications_on_verify()
  from public, anon, authenticated;
grant execute on function private.fast_forward_notifications_on_verify()
  to postgres, service_role;

drop trigger if exists profiles_fast_forward_notifications on public.profiles;
create trigger profiles_fast_forward_notifications
  after update of is_verified on public.profiles
  for each row execute function private.fast_forward_notifications_on_verify();

-- 5. Delivery RPCs -----------------------------------------------------------

create or replace function public.list_due_deal_notifications(
  p_limit integer default 20
)
  returns table (
    id              uuid,
    deal_id         uuid,
    category_id     text,
    deal_title      text,
    location_name   text,
    is_early_access boolean,
    deliver_at      timestamp with time zone
  )
  language sql
  stable
  security definer
  set search_path to 'public'
  as $function$
  select
    dn.id,
    dn.deal_id,
    dn.category_id,
    dn.deal_title,
    dn.location_name,
    dn.is_early_access,
    dn.deliver_at
  from public.deal_notifications dn
  join public.deals d on d.id = dn.deal_id
  join public.profiles p on p.id = dn.user_id
  join public.user_preferences up on up.user_id = dn.user_id
  where dn.user_id = (select auth.uid())
    and dn.delivered_at is null
    and dn.deliver_at <= now()
    and not p.is_banned
    and up.notifications_enabled
    and dn.category_id = any(up.favorite_categories)
    and d.moderation_status::text in ('approved', 'in_moderation')
    and (d.valid_until is null or d.valid_until > now())
  order by dn.deliver_at asc, dn.created_at asc
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$function$;

revoke all on function public.list_due_deal_notifications(integer) from public, anon;
grant execute on function public.list_due_deal_notifications(integer)
  to authenticated, postgres, service_role;

create or replace function public.acknowledge_deal_notifications(
  p_notification_ids uuid[]
)
  returns integer
  language plpgsql
  volatile
  security definer
  set search_path to 'public'
  as $function$
declare
  v_user uuid := auth.uid();
  v_updated integer := 0;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if p_notification_ids is null or array_length(p_notification_ids, 1) is null then
    return 0;
  end if;

  update public.deal_notifications dn
  set delivered_at = coalesce(dn.delivered_at, now())
  where dn.user_id = v_user
    and dn.id = any(p_notification_ids)
    and dn.deliver_at <= now()
    and dn.delivered_at is null;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$function$;

revoke all on function public.acknowledge_deal_notifications(uuid[]) from public, anon;
grant execute on function public.acknowledge_deal_notifications(uuid[])
  to authenticated, postgres, service_role;

create or replace function public.claim_due_push_notifications(
  p_limit integer default 100
)
  returns table (
    notification_id uuid,
    deal_id         uuid,
    user_id         uuid,
    category_id     text,
    deal_title      text,
    location_name   text,
    is_early_access boolean,
    push_token      text,
    platform        text
  )
  language plpgsql
  volatile
  security definer
  set search_path to 'public'
  as $function$
begin
  return query
  with due as (
    select dn.id
    from public.deal_notifications dn
    join public.deals d on d.id = dn.deal_id
    join public.profiles p on p.id = dn.user_id
    join public.user_preferences up on up.user_id = dn.user_id
    where dn.delivered_at is null
      and dn.deliver_at <= now()
      and not p.is_banned
      and up.notifications_enabled
      and dn.category_id = any(up.favorite_categories)
      and d.moderation_status::text in ('approved', 'in_moderation')
      and (d.valid_until is null or d.valid_until > now())
      and exists (
        select 1
        from public.user_push_tokens upt
        where upt.user_id = dn.user_id
      )
    order by dn.deliver_at asc
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
    for update of dn skip locked
  ),
  claimed as (
    update public.deal_notifications dn
    set delivered_at = now()
    from due
    where dn.id = due.id
    returning
      dn.id,
      dn.deal_id,
      dn.user_id,
      dn.category_id,
      dn.deal_title,
      dn.location_name,
      dn.is_early_access
  )
  select
    c.id as notification_id,
    c.deal_id,
    c.user_id,
    c.category_id,
    c.deal_title,
    c.location_name,
    c.is_early_access,
    upt.token as push_token,
    upt.platform
  from claimed c
  join public.user_push_tokens upt on upt.user_id = c.user_id;
end;
$function$;

revoke all on function public.claim_due_push_notifications(integer)
  from public, anon, authenticated;
grant execute on function public.claim_due_push_notifications(integer)
  to postgres, service_role;

-- 6. Enable Realtime publication for immediate verified delivery -------------

do $realtime$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'deal_notifications'
    ) then
    alter publication supabase_realtime add table public.deal_notifications;
  end if;
end;
$realtime$;

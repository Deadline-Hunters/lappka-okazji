-- KAN-66 (Step 1): Admin flag, user bans, deal moderation RPCs, and admin RLS for brands/coupons.

-- 1. Admin & ban fields on profiles ------------------------------------------

alter table public.profiles
  add column if not exists is_admin boolean not null default false,
  add column if not exists is_banned boolean not null default false,
  add column if not exists ban_reason text,
  add column if not exists banned_at timestamp with time zone;

alter table public.profiles
  drop constraint if exists profiles_ban_reason_check,
  add constraint profiles_ban_reason_check check (
    ban_reason is null or char_length(btrim(ban_reason)) <= 500
  );

-- Owners can read their own admin/ban state, never update these columns.
grant select (is_admin, is_banned, ban_reason, banned_at)
  on table public.profiles to authenticated;

-- 2. Deal moderation audit columns -------------------------------------------

alter table public.deals
  add column if not exists moderated_by uuid,
  add column if not exists moderated_at timestamp with time zone,
  add column if not exists rejection_reason text;

alter table public.deals
  drop constraint if exists deals_moderated_by_fkey,
  add constraint deals_moderated_by_fkey
    foreign key (moderated_by) references public.profiles(id) on delete set null,
  drop constraint if exists deals_rejection_reason_check,
  add constraint deals_rejection_reason_check check (
    rejection_reason is null or char_length(btrim(rejection_reason)) <= 500
  );

-- 3. Private helpers & ban enforcement trigger -------------------------------

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.is_admin()
  returns boolean
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_admin
      and not p.is_banned
  );
$function$;

create or replace function private.is_current_user_banned()
  returns boolean
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
  select coalesce(
    (
      select p.is_banned
      from public.profiles p
      where p.id = (select auth.uid())
    ),
    false
  );
$function$;

create or replace function private.reject_banned_user()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
  as $function$
begin
  if auth.uid() is not null
    and current_setting('lappka.bypass_moderation_guard', true) is distinct from 'true'
    and private.is_current_user_banned() then
    raise exception 'account is banned' using errcode = '42501';
  end if;

  return coalesce(new, old);
end;
$function$;

revoke all on function private.is_admin() from public, anon, authenticated;
revoke all on function private.is_current_user_banned() from public, anon, authenticated;
revoke all on function private.reject_banned_user() from public, anon, authenticated;
grant execute on function private.is_admin() to postgres, service_role;
grant execute on function private.is_current_user_banned() to postgres, service_role;
grant execute on function private.reject_banned_user() to postgres, service_role;

drop trigger if exists deals_reject_banned_user on public.deals;
create trigger deals_reject_banned_user
  before insert or update or delete on public.deals
  for each row execute function private.reject_banned_user();

drop trigger if exists deal_reports_reject_banned_user on public.deal_reports;
create trigger deal_reports_reject_banned_user
  before insert or update on public.deal_reports
  for each row execute function private.reject_banned_user();

drop trigger if exists deal_votes_reject_banned_user on public.deal_votes;
create trigger deal_votes_reject_banned_user
  before insert or update or delete on public.deal_votes
  for each row execute function private.reject_banned_user();

-- 4. Admin write policies on brands and coupons ------------------------------

grant insert, update, delete on table public.brands to authenticated;
grant insert, update, delete on table public.coupons to authenticated;

drop policy if exists "brands_admin_insert" on public.brands;
create policy "brands_admin_insert" on public.brands
  for insert to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

drop policy if exists "brands_admin_update" on public.brands;
create policy "brands_admin_update" on public.brands
  for update to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

drop policy if exists "brands_admin_delete" on public.brands;
create policy "brands_admin_delete" on public.brands
  for delete to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

drop policy if exists "coupons_admin_insert" on public.coupons;
create policy "coupons_admin_insert" on public.coupons
  for insert to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

drop policy if exists "coupons_admin_update" on public.coupons;
create policy "coupons_admin_update" on public.coupons
  for update to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

drop policy if exists "coupons_admin_delete" on public.coupons;
create policy "coupons_admin_delete" on public.coupons
  for delete to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

-- 5. Admin RPCs (moderation queue & user management) -------------------------

create or replace function public.admin_list_moderation_deals(
  p_filter text    default 'queue',
  p_limit  integer default 50,
  p_offset integer default 0
)
  returns table (
    id                uuid,
    title             text,
    description       text,
    price             numeric,
    old_price         numeric,
    discount_label    text,
    coupon_code       text,
    image_url         text,
    valid_until       timestamp with time zone,
    moderation_status public.moderation_status,
    rejection_reason  text,
    confirmations     integer,
    denials           integer,
    created_at        timestamp with time zone,
    moderated_at      timestamp with time zone,
    location_name     text,
    location_address  text,
    category_id       text,
    category_label    text,
    category_emoji    text,
    author_id         uuid,
    author_username   text,
    author_is_banned  boolean,
    reports_count     bigint,
    report_reasons    text[]
  )
  language plpgsql
  stable
  security definer
  set search_path to 'public', 'private'
  as $function$
declare
  v_filter text := coalesce(nullif(btrim(p_filter), ''), 'queue');
begin
  if not private.is_admin() then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  if v_filter not in ('queue', 'needs_approval', 'in_moderation', 'rejected', 'approved', 'all') then
    raise exception 'invalid filter: %', v_filter using errcode = '22023';
  end if;

  return query
  select
    d.id,
    d.title,
    d.description,
    d.price,
    d.old_price,
    d.discount_label,
    d.coupon_code,
    d.image_url,
    d.valid_until,
    d.moderation_status,
    d.rejection_reason,
    d.confirmations,
    d.denials,
    d.created_at,
    d.moderated_at,
    l.name as location_name,
    l.address as location_address,
    c.id as category_id,
    c.label as category_label,
    c.emoji as category_emoji,
    d.created_by as author_id,
    p.username::text as author_username,
    coalesce(p.is_banned, false) as author_is_banned,
    coalesce(rep.reports_count, 0)::bigint as reports_count,
    coalesce(rep.report_reasons, array[]::text[]) as report_reasons
  from public.deals d
  join public.locations l on l.id = d.location_id
  join public.categories c on c.id = d.category_id
  left join public.profiles p on p.id = d.created_by
  left join lateral (
    select
      count(*) as reports_count,
      (
        array_agg(r.reason order by r.created_at desc)
          filter (where r.reason is not null and btrim(r.reason) <> '')
      )[1:5] as report_reasons
    from public.deal_reports r
    where r.deal_id = d.id
  ) rep on true
  where (
    (v_filter = 'queue' and d.moderation_status::text in ('needs_approval', 'in_moderation', 'pending'))
    or (v_filter = 'needs_approval' and d.moderation_status::text in ('needs_approval', 'pending'))
    or (v_filter = 'in_moderation' and d.moderation_status::text = 'in_moderation')
    or (v_filter = 'rejected' and d.moderation_status::text = 'rejected')
    or (v_filter = 'approved' and d.moderation_status::text = 'approved')
    or v_filter = 'all'
  )
  order by
    case d.moderation_status::text
      when 'needs_approval' then 0
      when 'pending' then 1
      when 'in_moderation' then 2
      when 'rejected' then 3
      else 4
    end,
    coalesce(rep.reports_count, 0) desc,
    d.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

create or replace function public.admin_moderate_deal(
  p_deal_id  uuid,
  p_decision text,
  p_reason   text default null
)
  returns public.moderation_status
  language plpgsql
  security definer
  set search_path to 'public', 'private'
  as $function$
declare
  v_user uuid := auth.uid();
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_reason text := nullif(btrim(p_reason), '');
  v_next_status public.moderation_status;
begin
  if not private.is_admin() then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  if p_deal_id is null or v_decision not in ('approve', 'reject') then
    raise exception 'valid deal_id and decision (approve|reject) are required' using errcode = '22023';
  end if;

  if v_decision = 'reject' and v_reason is null then
    raise exception 'a reason is required when rejecting a deal' using errcode = '22023';
  end if;

  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'rejection reason must be at most 500 characters' using errcode = '22023';
  end if;

  v_next_status := case
    when v_decision = 'approve' then 'approved'::public.moderation_status
    else 'rejected'::public.moderation_status
  end;

  perform set_config('lappka.bypass_moderation_guard', 'true', true);

  update public.deals
  set
    moderation_status = v_next_status,
    moderated_by = v_user,
    moderated_at = now(),
    rejection_reason = case when v_decision = 'reject' then v_reason else null end
  where id = p_deal_id;

  if not found then
    raise exception 'unknown deal' using errcode = '23503';
  end if;

  if v_decision = 'approve' then
    delete from public.deal_reports where deal_id = p_deal_id;
  end if;

  return v_next_status;
end;
$function$;

create or replace function public.admin_list_users(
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

create or replace function public.admin_set_user_ban(
  p_user_id   uuid,
  p_is_banned boolean,
  p_reason    text default null
)
  returns void
  language plpgsql
  security definer
  set search_path to 'public', 'private'
  as $function$
declare
  v_actor uuid := auth.uid();
  v_target_is_admin boolean;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if not private.is_admin() then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  if p_user_id is null or p_is_banned is null then
    raise exception 'user_id and is_banned are required' using errcode = '22023';
  end if;

  if p_user_id = v_actor then
    raise exception 'cannot change your own ban status' using errcode = '22023';
  end if;

  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'ban reason must be at most 500 characters' using errcode = '22023';
  end if;

  select p.is_admin into v_target_is_admin from public.profiles p where p.id = p_user_id;
  if not found then
    raise exception 'unknown user' using errcode = '23503';
  end if;

  if v_target_is_admin and p_is_banned then
    raise exception 'cannot ban an admin account' using errcode = '42501';
  end if;

  update public.profiles
  set
    is_banned = p_is_banned,
    ban_reason = case when p_is_banned then v_reason else null end,
    banned_at = case when p_is_banned then now() else null end
  where id = p_user_id;
end;
$function$;

create or replace function public.admin_set_user_verified(
  p_user_id     uuid,
  p_is_verified boolean
)
  returns void
  language plpgsql
  security definer
  set search_path to 'public', 'private'
  as $function$
begin
  if not private.is_admin() then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  if p_user_id is null or p_is_verified is null then
    raise exception 'user_id and is_verified are required' using errcode = '22023';
  end if;

  update public.profiles
  set is_verified = p_is_verified
  where id = p_user_id;

  if not found then
    raise exception 'unknown user' using errcode = '23503';
  end if;
end;
$function$;

-- 6. Function execute grants -------------------------------------------------

revoke all on function public.admin_list_moderation_deals(text, integer, integer) from public, anon;
grant execute on function public.admin_list_moderation_deals(text, integer, integer) to authenticated, postgres, service_role;

revoke all on function public.admin_moderate_deal(uuid, text, text) from public, anon;
grant execute on function public.admin_moderate_deal(uuid, text, text) to authenticated, postgres, service_role;

revoke all on function public.admin_list_users(text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, text, integer, integer) to authenticated, postgres, service_role;

revoke all on function public.admin_set_user_ban(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_user_ban(uuid, boolean, text) to authenticated, postgres, service_role;

revoke all on function public.admin_set_user_verified(uuid, boolean) from public, anon;
grant execute on function public.admin_set_user_verified(uuid, boolean) to authenticated, postgres, service_role;

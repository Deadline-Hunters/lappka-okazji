-- KAN-91 (Step 3): Reserve the last 10% of each coupon's pool for verified users.
--
-- Formula:
--   reserved = CASE WHEN total <= 1 THEN 0 ELSE ceil(total * 0.10) END
--   general_limit = total - reserved
--
-- Claims 1..general_limit are open to any signed-in non-banned user.
-- Claims (general_limit + 1)..total require `profiles.is_verified = true`.
-- Codes/QR payloads are masked by `list_available_coupons()` until claimed.

-- 1. Pure reservation formula ------------------------------------------------

create or replace function public.coupon_reserved_quantity(p_total integer)
  returns integer
  language sql
  immutable
  set search_path to ''
  as $function$
  select case
    when coalesce(p_total, 0) <= 1 then 0
    else ceil(p_total::numeric * 0.10)::integer
  end;
$function$;

revoke all on function public.coupon_reserved_quantity(integer) from public;
grant execute on function public.coupon_reserved_quantity(integer)
  to anon, authenticated, postgres, service_role;

-- 2. Coupon pool columns -----------------------------------------------------

alter table public.coupons
  add column if not exists total_quantity integer not null default 100,
  add column if not exists claimed_count integer not null default 0;

alter table public.coupons
  drop constraint if exists coupons_total_quantity_check,
  add constraint coupons_total_quantity_check check (total_quantity >= 1),
  drop constraint if exists coupons_claimed_count_check,
  add constraint coupons_claimed_count_check check (
    claimed_count >= 0 and claimed_count <= total_quantity
  );

comment on column public.coupons.total_quantity is
  'Total number of redeemable units for this coupon. The last 10% (ceil) is reserved for verified users when total_quantity > 1.';

comment on column public.coupons.claimed_count is
  'Number of units claimed across all users; updated atomically by claim_coupon().';

-- 3. Coupon claims table -----------------------------------------------------

create table if not exists public.coupon_claims (
  coupon_id  uuid                     not null references public.coupons(id) on delete cascade,
  user_id    uuid                     not null references public.profiles(id) on delete cascade,
  claimed_at timestamp with time zone not null default now(),
  constraint coupon_claims_pkey primary key (coupon_id, user_id)
);

create index if not exists coupon_claims_user_id_idx
  on public.coupon_claims using btree (user_id);

alter table public.coupon_claims enable row level security;

revoke all on table public.coupon_claims from anon, authenticated;
grant select on table public.coupon_claims to authenticated;
grant all on table public.coupon_claims to postgres, service_role;

drop policy if exists "coupon_claims_select_own" on public.coupon_claims;
create policy "coupon_claims_select_own" on public.coupon_claims
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function private.decrement_coupon_claimed_count()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
  as $function$
begin
  update public.coupons
  set claimed_count = greatest(claimed_count - 1, 0)
  where id = old.coupon_id;
  return old;
end;
$function$;

revoke all on function private.decrement_coupon_claimed_count()
  from public, anon, authenticated;
grant execute on function private.decrement_coupon_claimed_count()
  to postgres, service_role;

drop trigger if exists coupon_claims_decrement_count on public.coupon_claims;
create trigger coupon_claims_decrement_count
  after delete on public.coupon_claims
  for each row execute function private.decrement_coupon_claimed_count();

-- 4. Verified user helper & tightened direct read RLS ------------------------

create or replace function private.is_current_user_verified()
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
      and p.is_verified
      and not p.is_banned
  );
$function$;

revoke all on function private.is_current_user_verified()
  from public, anon, authenticated;
grant execute on function private.is_current_user_verified()
  to postgres, service_role;

drop policy if exists "coupons_read" on public.coupons;
drop policy if exists "coupons_read_anon" on public.coupons;
drop policy if exists "coupons_read_authenticated" on public.coupons;

create policy "coupons_read_anon" on public.coupons
  for select
  to anon
  using (
    (valid_until is null or valid_until > now())
    and claimed_count < (total_quantity - public.coupon_reserved_quantity(total_quantity))
  );

create policy "coupons_read_authenticated" on public.coupons
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.is_admin
        and not p.is_banned
    )
    or exists (
      select 1
      from public.coupon_claims cc
      where cc.coupon_id = coupons.id
        and cc.user_id = (select auth.uid())
    )
    or (
      (valid_until is null or valid_until > now())
      and (
        claimed_count < (total_quantity - public.coupon_reserved_quantity(total_quantity))
        or (
          claimed_count < total_quantity
          and exists (
            select 1
            from public.profiles p
            where p.id = (select auth.uid())
              and p.is_verified
              and not p.is_banned
          )
        )
      )
    )
  );

-- 5. Client RPCs: list_available_coupons() and claim_coupon() ----------------

drop function if exists public.list_available_coupons();

create function public.list_available_coupons()
  returns table (
    id                    uuid,
    brand_name            text,
    brand_logo_url        text,
    brand_logo_background text,
    category_label        text,
    category_emoji        text,
    title                 text,
    description           text,
    price                 numeric,
    old_price             numeric,
    discount_label        text,
    valid_until           timestamp with time zone,
    total_quantity        integer,
    claimed_count         integer,
    reserved_quantity     integer,
    has_code              boolean,
    has_qr_code           boolean,
    is_claimed_by_me      boolean,
    code                  text,
    qr_code               text
  )
  language sql
  stable
  security definer
  set search_path to 'public', 'private'
  as $function$
  with viewer as (
    select (select auth.uid()) as uid
  )
  select
    c.id,
    b.name as brand_name,
    b.logo_url as brand_logo_url,
    b.logo_background as brand_logo_background,
    cat.label as category_label,
    cat.emoji as category_emoji,
    c.title,
    c.description,
    c.price,
    c.old_price,
    c.discount_label,
    c.valid_until,
    c.total_quantity,
    c.claimed_count,
    public.coupon_reserved_quantity(c.total_quantity) as reserved_quantity,
    (c.code is not null and btrim(c.code) <> '') as has_code,
    (c.qr_code is not null and btrim(c.qr_code) <> '') as has_qr_code,
    (cc.user_id is not null) as is_claimed_by_me,
    case when cc.user_id is not null then c.code else null end as code,
    case when cc.user_id is not null then c.qr_code else null end as qr_code
  from public.coupons c
  join public.brands b on b.id = c.brand_id
  join public.categories cat on cat.id = c.category_id
  cross join viewer v
  left join public.coupon_claims cc
    on cc.coupon_id = c.id
   and cc.user_id = v.uid
  where c.valid_until is null or c.valid_until > now()
  order by c.valid_until asc nulls last, c.created_at desc;
$function$;

comment on function public.list_available_coupons() is
  'Lists active coupons with pool availability. Masks code/qr_code until claimed by the signed-in caller.';

revoke all on function public.list_available_coupons() from public;
grant execute on function public.list_available_coupons()
  to anon, authenticated, postgres, service_role;

drop function if exists public.claim_coupon(uuid);

create function public.claim_coupon(p_coupon_id uuid)
  returns table (
    coupon_id      uuid,
    code           text,
    qr_code        text,
    claimed_count  integer,
    total_quantity integer
  )
  language plpgsql
  volatile
  security definer
  set search_path to 'public', 'private'
  as $function$
declare
  v_user uuid := auth.uid();
  v_coupon public.coupons%rowtype;
  v_general_limit integer;
  v_new_claimed integer;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if private.is_current_user_banned() then
    raise exception 'account is banned' using errcode = '42501';
  end if;

  if p_coupon_id is null then
    raise exception 'coupon_id is required' using errcode = '22023';
  end if;

  select *
  into v_coupon
  from public.coupons c
  where c.id = p_coupon_id
  for update;

  if not found then
    raise exception 'unknown coupon' using errcode = '23503';
  end if;

  -- Idempotent return when caller already claimed this coupon.
  if exists (
    select 1
    from public.coupon_claims cc
    where cc.coupon_id = p_coupon_id
      and cc.user_id = v_user
  ) then
    return query select
      v_coupon.id,
      v_coupon.code,
      v_coupon.qr_code,
      v_coupon.claimed_count,
      v_coupon.total_quantity;
    return;
  end if;

  if v_coupon.valid_until is not null and v_coupon.valid_until <= now() then
    raise exception 'coupon expired' using errcode = '22023';
  end if;

  if v_coupon.claimed_count >= v_coupon.total_quantity then
    raise exception 'coupon sold out' using errcode = '22023';
  end if;

  v_general_limit := v_coupon.total_quantity - public.coupon_reserved_quantity(v_coupon.total_quantity);

  if v_coupon.claimed_count >= v_general_limit
    and not private.is_current_user_verified() then
    raise exception 'coupon reserved for verified users' using errcode = '42501';
  end if;

  insert into public.coupon_claims (coupon_id, user_id)
  values (p_coupon_id, v_user);

  update public.coupons c
  set claimed_count = c.claimed_count + 1
  where c.id = p_coupon_id
  returning c.claimed_count into v_new_claimed;

  return query select
    v_coupon.id,
    v_coupon.code,
    v_coupon.qr_code,
    v_new_claimed,
    v_coupon.total_quantity;
end;
$function$;

comment on function public.claim_coupon(uuid) is
  'Atomically claims one unit of a coupon. Enforces the 10% verified-user reservation on the final units of the pool.';

revoke all on function public.claim_coupon(uuid) from public, anon;
grant execute on function public.claim_coupon(uuid)
  to authenticated, postgres, service_role;

-- 6. Secret column grants and admin listing ---------------------------------

-- PostgreSQL table-level SELECT grants cover every column, so revoke it and
-- re-grant only non-secret columns. Clients reveal secrets exclusively through
-- `list_available_coupons()` (after claiming) and `claim_coupon()`, while the
-- admin coupon list goes through `admin_list_coupons()`.

revoke select on table public.coupons from anon, authenticated;

grant select (
  id,
  brand_id,
  category_id,
  title,
  description,
  price,
  old_price,
  discount_label,
  valid_until,
  created_at,
  updated_at,
  total_quantity,
  claimed_count
) on table public.coupons to anon, authenticated;

create or replace function public.admin_list_coupons()
  returns table (
    id                    uuid,
    brand_id              uuid,
    category_id           text,
    title                 text,
    description           text,
    price                 numeric,
    old_price             numeric,
    discount_label        text,
    valid_until           timestamp with time zone,
    code                  text,
    qr_code               text,
    total_quantity        integer,
    claimed_count         integer,
    created_at            timestamp with time zone,
    brand_name            text,
    brand_logo_url        text,
    brand_logo_background text,
    category_label        text,
    category_emoji        text
  )
  language plpgsql
  stable
  security definer
  set search_path to 'public', 'private'
  as $function$
begin
  if not private.is_admin() then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  return query
  select
    c.id,
    c.brand_id,
    c.category_id,
    c.title,
    c.description,
    c.price,
    c.old_price,
    c.discount_label,
    c.valid_until,
    c.code,
    c.qr_code,
    c.total_quantity,
    c.claimed_count,
    c.created_at,
    b.name as brand_name,
    b.logo_url as brand_logo_url,
    b.logo_background as brand_logo_background,
    cat.label as category_label,
    cat.emoji as category_emoji
  from public.coupons c
  join public.brands b on b.id = c.brand_id
  join public.categories cat on cat.id = c.category_id
  order by c.created_at desc;
end;
$function$;

revoke all on function public.admin_list_coupons() from public, anon;
grant execute on function public.admin_list_coupons()
  to authenticated, postgres, service_role;

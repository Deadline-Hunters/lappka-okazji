-- KAN-67: store-chain deals.
--
-- A chain-wide offer is stored once. `deals.brand_id` points at the chain and
-- `deals.location_id` keeps the store where the deal was reported. The display
-- RPCs at the end expand that one row to every matching branch, so clients
-- receive one row per branch without duplicating the deal in the database.

-- 1. Chain association on stores and deals ----------------------------------

alter table public.locations
  add column brand_id uuid
    references public.brands(id) on delete set null;

comment on column public.locations.brand_id is
  'Optional store-chain brand. NULL means a standalone location.';

comment on table public.locations is
  'Physical stores and points. A non-null brand_id links the location to a store chain.';

create index locations_brand_id_idx on public.locations using btree (brand_id);

alter table public.deals
  add column brand_id uuid
    references public.brands(id) on delete set null;

comment on column public.deals.brand_id is
  'Optional store-chain brand. Non-null means the deal applies to the whole chain; NULL means a normal single-store deal.';

comment on table public.deals is
  'User-reported deals. A chain-wide deal has brand_id set and is stored once at its reporting store instead of once per branch.';

comment on column public.deals.location_id is
  'Store where the deal was reported. Always set; a chain-wide deal is expanded to its other branches at read time.';

-- clients never set deals.brand_id (no column grant), so the chain scope is
-- fixed at creation; the RPC derives it from the reporting store.
create index deals_brand_id_idx
  on public.deals using btree (brand_id)
  where brand_id is not null;

-- A chain-wide deal must be reported at a store of the same chain. submit_deal
-- derives the brand from the store, but service-role and admin writes can still
-- set both columns directly, so the invariant is enforced on the row as well.
-- Moving a store to another chain does not rewrite its existing chain deals;
-- they keep their scope and stay reported at the old store.
create function public.validate_deal_brand_scope()
  returns trigger
  language plpgsql
  set search_path to ''
  as $function$
declare
  v_store_brand uuid;
begin
  if new.brand_id is null then
    return new;
  end if;

  select l.brand_id
  into v_store_brand
  from public.locations l
  where l.id = new.location_id;

  -- A missing location is reported by the location_id foreign key.
  if not found then
    return new;
  end if;

  if v_store_brand is distinct from new.brand_id then
    raise exception 'a chain-wide deal must be reported at a store of the same chain'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

comment on function public.validate_deal_brand_scope() is
  'Rejects a deal whose brand_id does not match the brand of its reporting location.';

revoke all on function public.validate_deal_brand_scope() from public;

create trigger deals_validate_brand_scope
  before insert or update of brand_id, location_id on public.deals
  for each row execute function public.validate_deal_brand_scope();

-- 2. Moderation guard: changing chain scope is a material change ------------

create or replace function public.protect_deal_moderation()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public', 'storage'
  as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null
    or current_setting('lappka.bypass_moderation_guard', true) = 'true' then
    return new;
  end if;

  if new.moderation_status is distinct from old.moderation_status then
    raise exception 'moderation_status can only be changed by the service role'
      using errcode = '42501';
  end if;

  if new.title is distinct from old.title and public.contains_profanity(new.title) then
    raise exception 'content contains prohibited words' using errcode = '22023';
  end if;

  if new.description is distinct from old.description and public.contains_profanity(new.description) then
    raise exception 'content contains prohibited words' using errcode = '22023';
  end if;

  if new.discount_label is distinct from old.discount_label and public.contains_profanity(new.discount_label) then
    raise exception 'content contains prohibited words' using errcode = '22023';
  end if;

  if new.coupon_code is distinct from old.coupon_code and public.contains_profanity(new.coupon_code) then
    raise exception 'content contains prohibited words' using errcode = '22023';
  end if;

  if new.image_url is distinct from old.image_url and new.image_url is not null then
    if (storage.foldername(new.image_url))[1] is distinct from v_user::text
      or not exists (
        select 1
        from storage.objects o
        where o.bucket_id = 'deal-images'
          and o.name = new.image_url
          and o.archived_at is null
      ) then
      raise exception 'image_url must reference an uploaded object in deal-images owned by the caller'
        using errcode = '22023';
    end if;
  end if;

  if (
    new.location_id,
    new.brand_id,
    new.category_id,
    new.title,
    new.description,
    new.price,
    new.old_price,
    new.discount_label,
    new.coupon_code,
    new.valid_until,
    new.image_url
  ) is distinct from (
    old.location_id,
    old.brand_id,
    old.category_id,
    old.title,
    old.description,
    old.price,
    old.old_price,
    old.discount_label,
    old.coupon_code,
    old.valid_until,
    old.image_url
  ) then
    new.moderation_status = 'needs_approval'::public.moderation_status;
  end if;

  return new;
end;
$function$;

comment on function public.protect_deal_moderation() is
  'Protects moderation state and resets a deal to needs_approval when material content, location or chain scope changes.';

-- 3. locations_near(): expose the store chain to the add-deal form -----------

drop function if exists public.locations_near(
  double precision, double precision, integer, integer
);

create function public.locations_near (
  p_latitude  double precision,
  p_longitude double precision,
  p_radius_m  integer default 5000,
  p_limit     integer default 50
)
  returns table (
    id         uuid,
    name       text,
    address    text,
    latitude   double precision,
    longitude  double precision,
    distance_m double precision,
    brand_id   uuid,
    brand_name text
  )
  language sql
  stable
  security invoker
  set search_path to 'public', 'extensions'
  as $function$
  with origin as (
    select st_setsrid(st_makepoint(p_longitude, p_latitude), 4326)::geography as point
    where p_latitude between -90 and 90
      and p_longitude between -180 and 180
  )
  select
    l.id,
    l.name,
    l.address,
    st_y(l.location::geometry) as latitude,
    st_x(l.location::geometry) as longitude,
    st_distance(l.location, o.point) as distance_m,
    l.brand_id,
    b.name as brand_name
  from origin o
  join public.locations l on st_dwithin(
    l.location,
    o.point,
    least(greatest(coalesce(p_radius_m, 5000), 1), 50000)
  )
  left join public.brands b on b.id = l.brand_id
  order by st_distance(l.location, o.point), l.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$function$;

comment on function public.locations_near(
  double precision, double precision, integer, integer
) is
  'Returns nearby stores for the add-deal form. brand_id/brand_name are NULL for custom or unlinked stores.';

revoke all on function public.locations_near(
  double precision, double precision, integer, integer
) from public;

grant execute on function public.locations_near(
  double precision, double precision, integer, integer
) to anon, authenticated, postgres, service_role;

-- 4. submit_deal(): optional server-derived chain scope ----------------------

drop function if exists public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text
);

create function public.submit_deal (
  p_category_id        text,
  p_title              text,
  p_valid_until        timestamp with time zone default null,
  p_price              numeric                  default null,
  p_location_id        uuid                     default null,
  p_location_name      text                     default null,
  p_location_address   text                     default null,
  p_location_latitude  double precision         default null,
  p_location_longitude double precision         default null,
  p_description        text                     default null,
  p_old_price          numeric                  default null,
  p_discount_label     text                     default null,
  p_coupon_code        text                     default null,
  p_image_url          text                     default null,
  p_apply_to_all_stores boolean                 default false
)
  returns uuid
  language plpgsql
  security definer
  set search_path to 'public', 'extensions', 'storage'
  as $function$
declare
  v_user uuid := auth.uid();
  v_location_id uuid := p_location_id;
  v_location_name text := nullif(btrim(p_location_name), '');
  v_location_address text := nullif(btrim(p_location_address), '');
  v_title text := nullif(btrim(p_title), '');
  v_description text := nullif(btrim(p_description), '');
  v_discount_label text := nullif(btrim(p_discount_label), '');
  v_coupon_code text := nullif(btrim(p_coupon_code), '');
  v_image_path text := nullif(btrim(p_image_url), '');
  v_brand_id uuid;
  v_point geography;
  v_deal_id uuid;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if v_title is null or char_length(v_title) not between 3 and 120 then
    raise exception 'title must be between 3 and 120 characters'
      using errcode = '22023';
  end if;

  if p_valid_until is not null and p_valid_until <= now() then
    raise exception 'valid_until must be in the future'
      using errcode = '22023';
  end if;

  if public.contains_profanity(v_title)
    or public.contains_profanity(v_description)
    or public.contains_profanity(v_discount_label)
    or public.contains_profanity(v_coupon_code) then
    raise exception 'content contains prohibited words'
      using errcode = '22023';
  end if;

  if v_image_path is not null then
    if v_image_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9_-]+\.(jpg|png|webp)$'
      or (storage.foldername(v_image_path))[1] is distinct from v_user::text
      or not exists (
        select 1
        from storage.objects o
        where o.bucket_id = 'deal-images'
          and o.name = v_image_path
          and o.archived_at is null
      ) then
      raise exception 'image_url must reference an uploaded object in deal-images owned by the caller'
        using errcode = '22023';
    end if;
  end if;

  if (
    select count(*)
    from public.deals d
    where d.created_by = v_user
      and d.created_at > now() - interval '1 hour'
  ) >= 10 then
    raise exception 'too many submissions, try again later'
      using errcode = '54000';
  end if;

  -- A chain-wide deal reaches every branch at once, so it gets a tighter cap
  -- than single-store submissions on top of the hourly limit above.
  if coalesce(p_apply_to_all_stores, false) and (
    select count(*)
    from public.deals d
    where d.created_by = v_user
      and d.brand_id is not null
      and d.created_at > now() - interval '24 hours'
  ) >= 3 then
    raise exception 'too many chain-wide submissions, try again later'
      using errcode = '54000';
  end if;

  if coalesce(p_apply_to_all_stores, false) and v_location_id is null then
    raise exception 'p_apply_to_all_stores requires p_location_id'
      using errcode = '22023';
  end if;

  if v_location_id is not null then
    select l.brand_id
    into v_brand_id
    from public.locations l
    where l.id = v_location_id;

    if not found then
      raise exception 'unknown location' using errcode = '23503';
    end if;

    if coalesce(p_apply_to_all_stores, false) then
      if v_brand_id is null then
        raise exception 'selected location is not part of a store chain'
          using errcode = '22023';
      end if;
    else
      v_brand_id := null;
    end if;
  else
    if v_location_name is null
      or char_length(v_location_name) not between 2 and 120
      or p_location_latitude is null
      or p_location_longitude is null then
      raise exception 'provide p_location_id, or a valid location name (2-120 chars) with coordinates'
        using errcode = '22023';
    end if;

    if public.contains_profanity(v_location_name)
      or public.contains_profanity(v_location_address) then
      raise exception 'content contains prohibited words'
        using errcode = '22023';
    end if;

    if p_location_latitude not between -90 and 90
      or p_location_longitude not between -180 and 180 then
      raise exception 'coordinates out of range' using errcode = '22023';
    end if;

    v_point := st_setsrid(
      st_makepoint(p_location_longitude, p_location_latitude),
      4326
    )::geography;

    select l.id
    into v_location_id
    from public.locations l
    where lower(l.name) = lower(v_location_name)
      and st_dwithin(l.location, v_point, 50)
    order by st_distance(l.location, v_point)
    limit 1;

    if v_location_id is null then
      insert into public.locations (name, address, location)
      values (v_location_name, v_location_address, v_point)
      returning id into v_location_id;
    end if;
  end if;

  insert into public.deals (
    created_by,
    location_id,
    brand_id,
    category_id,
    title,
    description,
    price,
    old_price,
    discount_label,
    coupon_code,
    valid_until,
    image_url,
    moderation_status
  )
  values (
    v_user,
    v_location_id,
    v_brand_id,
    p_category_id,
    v_title,
    v_description,
    p_price,
    p_old_price,
    v_discount_label,
    v_coupon_code,
    p_valid_until,
    v_image_path,
    'approved'
  )
  returning id into v_deal_id;

  return v_deal_id;
end;
$function$;

comment on function public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text, boolean
) is
  'Creates one deal. With p_apply_to_all_stores = true the brand is derived from the selected store, so the single row applies to the whole chain; callers never send a brand id. Chain-wide submissions are additionally capped at 3 per user per 24 hours.';

revoke all on function public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text, boolean
) from public, anon;

grant execute on function public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text, boolean
) to authenticated, postgres, service_role;

-- 5. deals_near(): return a chain deal at every branch in range --------------
--
-- The radius is still applied to the branch that will be displayed, so a chain
-- deal can appear near the user even when its reporting store is farther away.
-- The OR join expands one stored deal row to one row per matching branch and the
-- planner turns it into a BitmapOr over deals_location_id_idx and
-- deals_brand_id_idx (verified with EXPLAIN on 5000 stores and a 500-branch
-- chain; an explicit UNION ALL of the two cases was slower because it re-joined
-- every row by primary key). Keep the radius predicate on `locations` so the
-- GiST index on locations.location is still used; moving it inside the OR would
-- lose that index.
--
-- deal_brand_id/deal_brand_name describe the deal's chain scope (`deals.brand_id`),
-- not the store's brand; the different names also keep them distinct from the
-- store's `brand_id`/`brand_name` in `locations_near`. A normal deal at a chain
-- store therefore stays unlabelled.

drop function if exists public.deals_near(
  double precision, double precision, integer, boolean, integer
);

create function public.deals_near (
  p_latitude        double precision,
  p_longitude       double precision,
  p_radius_m        integer          default 1500,
  p_include_expired boolean          default false,
  p_limit           integer          default 200
)
  returns table (
    id             uuid,
    is_mine        boolean,
    title          text,
    description    text,
    price          numeric,
    old_price      numeric,
    discount_label text,
    coupon_code    text,
    image_url      text,
    valid_until    timestamp with time zone,
    confirmations  integer,
    denials        integer,
    created_at     timestamp with time zone,
    location_id    uuid,
    location_name  text,
    address        text,
    latitude       double precision,
    longitude      double precision,
    deal_brand_id   uuid,
    deal_brand_name text,
    category_id    text,
    category_label text,
    emoji          text,
    distance_m     double precision
  )
  language sql
  stable
  security invoker
  set search_path to 'public', 'extensions'
  as $function$
  with origin as (
    select st_setsrid(st_makepoint(p_longitude, p_latitude), 4326)::geography as point
    where p_latitude between -90 and 90
      and p_longitude between -180 and 180
  )
  select
    d.id,
    coalesce(d.created_by = (select auth.uid()), false),
    d.title,
    d.description,
    d.price,
    d.old_price,
    d.discount_label,
    d.coupon_code,
    d.image_url,
    d.valid_until,
    d.confirmations,
    d.denials,
    d.created_at,
    l.id,
    l.name,
    l.address,
    st_y(l.location::geometry),
    st_x(l.location::geometry),
    d.brand_id,
    b.name,
    c.id,
    c.label,
    c.emoji,
    st_distance(l.location, o.point)
  from origin o
  join public.locations l on st_dwithin(
    l.location,
    o.point,
    least(greatest(coalesce(p_radius_m, 1500), 1), 20000)
  )
  join public.deals d on (
    l.id = d.location_id
    or (d.brand_id is not null and l.brand_id = d.brand_id)
  )
  left join public.brands b on b.id = d.brand_id
  join public.categories c on c.id = d.category_id
  where d.moderation_status::text in ('approved', 'in_moderation')
    and (
      coalesce(p_include_expired, false)
      or d.valid_until is null
      or d.valid_until > now()
    )
  order by st_distance(l.location, o.point), d.id, l.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$function$;

comment on function public.deals_near(
  double precision, double precision, integer, boolean, integer
) is
  'Visible deals near a point. A chain-wide deal yields one row per branch in range; location_id/location_name/address/latitude/longitude identify the displayed branch. deal_brand_id/deal_brand_name are the deal chain scope, NULL for normal deals.';

revoke all on function public.deals_near(
  double precision, double precision, integer, boolean, integer
) from public;

grant execute on function public.deals_near(
  double precision, double precision, integer, boolean, integer
) to anon, authenticated, postgres, service_role;

-- 6. deals_in_bounds(): return a chain deal at every branch in the viewport ---
--
-- Same OR expansion as deals_near (see the planner note there). The in-bounds
-- `locs` CTE stays the source of candidate branches, so only branches currently
-- on screen are returned. The row limit counts branch rows, not distinct deals:
-- one chain deal can consume several of the 300 pins.

drop function if exists public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
);

create function public.deals_in_bounds (
  p_min_lat         double precision,
  p_min_lng         double precision,
  p_max_lat         double precision,
  p_max_lng         double precision,
  p_limit           integer          default 300,
  p_center_lat      double precision default null,
  p_center_lng      double precision default null
)
  returns table (
    id             uuid,
    is_mine        boolean,
    title          text,
    description    text,
    price          numeric,
    old_price      numeric,
    discount_label text,
    coupon_code    text,
    image_url      text,
    valid_until    timestamp with time zone,
    confirmations  integer,
    denials        integer,
    created_at     timestamp with time zone,
    location_id    uuid,
    location_name  text,
    address        text,
    latitude       double precision,
    longitude      double precision,
    deal_brand_id   uuid,
    deal_brand_name text,
    category_id    text,
    category_label text,
    emoji          text,
    distance_m     double precision
  )
  language sql
  stable
  security invoker
  set search_path to 'public', 'extensions'
  as $function$
  with box as (
    select
      -- Wide boxes get no geography area (see the header comment).
      case when (p_max_lng - p_min_lng) < 30 then
        st_makeenvelope(
          greatest(p_min_lng, -180), greatest(p_min_lat, -90),
          least(p_max_lng, 180),     least(p_max_lat, 90),
          4326
        )::geography
      end as area,
      st_setsrid(
        st_makepoint(
          coalesce(p_center_lng, (greatest(p_min_lng, -180) + least(p_max_lng, 180)) / 2),
          coalesce(p_center_lat, (greatest(p_min_lat, -90) + least(p_max_lat, 90)) / 2)
        ),
        4326
      )::geography as center,
      (p_max_lng - p_min_lng) >= 30 as wide
    where p_min_lat is not null and p_min_lng is not null
      and p_max_lat is not null and p_max_lng is not null
      and p_min_lat < p_max_lat
      and p_min_lng < p_max_lng
      and p_max_lat > -90 and p_min_lat < 90
      and p_max_lng > -180 and p_min_lng < 180
  )
  , locs as (
    select l.*
    from box b
    join public.locations l on l.location && b.area
    where not b.wide
    union all
    select l.*
    from box b
    join public.locations l
      on st_y(l.location::geometry) between greatest(p_min_lat, -90) and least(p_max_lat, 90)
     and st_x(l.location::geometry) between greatest(p_min_lng, -180) and least(p_max_lng, 180)
    where b.wide
  )
  select
    d.id,
    coalesce(d.created_by = (select auth.uid()), false),
    d.title,
    d.description,
    d.price,
    d.old_price,
    d.discount_label,
    d.coupon_code,
    d.image_url,
    d.valid_until,
    d.confirmations,
    d.denials,
    d.created_at,
    l.id,
    l.name,
    l.address,
    st_y(l.location::geometry),
    st_x(l.location::geometry),
    d.brand_id,
    br.name,
    c.id,
    c.label,
    c.emoji,
    st_distance(l.location, b.center)
  from box b
  join locs l on true
  join public.deals d on (
    l.id = d.location_id
    or (d.brand_id is not null and l.brand_id = d.brand_id)
  )
  left join public.brands br on br.id = d.brand_id
  join public.categories c on c.id = d.category_id
  where d.moderation_status::text in ('approved', 'in_moderation')
    and (d.valid_until is null or d.valid_until > now())
  order by st_distance(l.location, b.center), d.id, l.id
  limit least(greatest(coalesce(p_limit, 300), 1), 501);
$function$;

comment on function public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
) is
  'Visible deals inside a map viewport. A chain-wide deal yields one row per branch in the box; location_id/location_name/address/latitude/longitude identify the displayed branch. deal_brand_id/deal_brand_name are the deal chain scope, NULL for normal deals. The limit counts branch rows.';

revoke all on function public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
) from public;

grant execute on function public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
) to anon, authenticated, postgres, service_role;

-- KAN-91 (Step 2): Expose deal author username and verification checkmark.
--
-- `public.profiles` is owner-only under RLS and blocked for `anon`, so
-- `SECURITY INVOKER` deal queries cannot join it directly. The two
-- SECURITY DEFINER computed-field helpers expose only the public username and
-- `is_verified` flag for visible deals (or the caller's own deal).

-- 1. PostgREST computed fields on public.deals -------------------------------

create or replace function public.author_username(p_deal public.deals)
  returns text
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
  select p.username::text
  from public.deals d
  join public.profiles p on p.id = d.created_by
  where p_deal.id is not null
    and d.id = p_deal.id
    and d.created_by is not null
    and (
      d.moderation_status::text in ('approved', 'in_moderation')
      or d.created_by = (select auth.uid())
    );
$function$;

create or replace function public.author_is_verified(p_deal public.deals)
  returns boolean
  language sql
  stable
  security definer
  set search_path to ''
  as $function$
  select coalesce(
    (
      select p.is_verified
      from public.deals d
      join public.profiles p on p.id = d.created_by
      where p_deal.id is not null
        and d.id = p_deal.id
        and d.created_by is not null
        and (
          d.moderation_status::text in ('approved', 'in_moderation')
          or d.created_by = (select auth.uid())
        )
    ),
    false
  );
$function$;

comment on function public.author_username(public.deals) is
  'Public username of the deal author for visible deals (or the caller''s own deal); NULL for system deals.';

comment on function public.author_is_verified(public.deals) is
  'Verification status of the deal author for visible deals (or the caller''s own deal).';

revoke all on function public.author_username(public.deals) from public;
grant execute on function public.author_username(public.deals)
  to anon, authenticated, postgres, service_role;

revoke all on function public.author_is_verified(public.deals) from public;
grant execute on function public.author_is_verified(public.deals)
  to anon, authenticated, postgres, service_role;

-- 2. deals_near(): append author_username & author_is_verified post-LIMIT ----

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
    id                 uuid,
    is_mine            boolean,
    title              text,
    description        text,
    price              numeric,
    old_price          numeric,
    discount_label     text,
    coupon_code        text,
    image_url          text,
    valid_until        timestamp with time zone,
    confirmations      integer,
    denials            integer,
    created_at         timestamp with time zone,
    location_id        uuid,
    location_name      text,
    address            text,
    latitude           double precision,
    longitude          double precision,
    deal_brand_id      uuid,
    deal_brand_name    text,
    category_id        text,
    category_label     text,
    emoji              text,
    distance_m         double precision,
    author_username    text,
    author_is_verified boolean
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
  ),
  matched as (
    select
      d as deal_row,
      l.id as location_id,
      l.name as location_name,
      l.address,
      st_y(l.location::geometry) as latitude,
      st_x(l.location::geometry) as longitude,
      b.name as deal_brand_name,
      c.id as category_id,
      c.label as category_label,
      c.emoji,
      st_distance(l.location, o.point) as distance_m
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
    limit least(greatest(coalesce(p_limit, 200), 1), 500)
  )
  select
    (m.deal_row).id,
    coalesce((m.deal_row).created_by = (select auth.uid()), false),
    (m.deal_row).title,
    (m.deal_row).description,
    (m.deal_row).price,
    (m.deal_row).old_price,
    (m.deal_row).discount_label,
    (m.deal_row).coupon_code,
    (m.deal_row).image_url,
    (m.deal_row).valid_until,
    (m.deal_row).confirmations,
    (m.deal_row).denials,
    (m.deal_row).created_at,
    m.location_id,
    m.location_name,
    m.address,
    m.latitude,
    m.longitude,
    (m.deal_row).brand_id,
    m.deal_brand_name,
    m.category_id,
    m.category_label,
    m.emoji,
    m.distance_m,
    public.author_username(m.deal_row),
    public.author_is_verified(m.deal_row)
  from matched m
  order by m.distance_m, (m.deal_row).id, m.location_id;
$function$;

comment on function public.deals_near(
  double precision, double precision, integer, boolean, integer
) is
  'Visible deals near a point, including chain-wide branch expansion and author verification metadata.';

revoke all on function public.deals_near(
  double precision, double precision, integer, boolean, integer
) from public;

grant execute on function public.deals_near(
  double precision, double precision, integer, boolean, integer
) to anon, authenticated, postgres, service_role;

-- 3. deals_in_bounds(): append author_username & author_is_verified ---------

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
    id                 uuid,
    is_mine            boolean,
    title              text,
    description        text,
    price              numeric,
    old_price          numeric,
    discount_label     text,
    coupon_code        text,
    image_url          text,
    valid_until        timestamp with time zone,
    confirmations      integer,
    denials            integer,
    created_at         timestamp with time zone,
    location_id        uuid,
    location_name      text,
    address            text,
    latitude           double precision,
    longitude          double precision,
    deal_brand_id      uuid,
    deal_brand_name    text,
    category_id        text,
    category_label     text,
    emoji              text,
    distance_m         double precision,
    author_username    text,
    author_is_verified boolean
  )
  language sql
  stable
  security invoker
  set search_path to 'public', 'extensions'
  as $function$
  with box as (
    select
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
  ),
  locs as (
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
  ),
  matched as (
    select
      d as deal_row,
      l.id as location_id,
      l.name as location_name,
      l.address,
      st_y(l.location::geometry) as latitude,
      st_x(l.location::geometry) as longitude,
      br.name as deal_brand_name,
      c.id as category_id,
      c.label as category_label,
      c.emoji,
      st_distance(l.location, b.center) as distance_m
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
    limit least(greatest(coalesce(p_limit, 300), 1), 501)
  )
  select
    (m.deal_row).id,
    coalesce((m.deal_row).created_by = (select auth.uid()), false),
    (m.deal_row).title,
    (m.deal_row).description,
    (m.deal_row).price,
    (m.deal_row).old_price,
    (m.deal_row).discount_label,
    (m.deal_row).coupon_code,
    (m.deal_row).image_url,
    (m.deal_row).valid_until,
    (m.deal_row).confirmations,
    (m.deal_row).denials,
    (m.deal_row).created_at,
    m.location_id,
    m.location_name,
    m.address,
    m.latitude,
    m.longitude,
    (m.deal_row).brand_id,
    m.deal_brand_name,
    m.category_id,
    m.category_label,
    m.emoji,
    m.distance_m,
    public.author_username(m.deal_row),
    public.author_is_verified(m.deal_row)
  from matched m
  order by m.distance_m, (m.deal_row).id, m.location_id;
$function$;

comment on function public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
) is
  'Visible deals inside a map viewport, including chain-wide branch expansion and author verification metadata.';

revoke all on function public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
) from public;

grant execute on function public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
) to anon, authenticated, postgres, service_role;

-- KAN-60: deals inside the visible map area (bounding box).
--
-- Returns the same columns as deals_near, so the app can reuse one row mapper.
-- Only deals that are on the map: approved or reported-but-visible, not expired.
-- The bounding box filter uses the existing GiST index locations_location_idx.
-- A geography box has great-circle edges: wide boxes bulge towards the pole and
-- stop matching what is on screen, and at 180 degrees the cast fails. So boxes
-- spanning 30 degrees of longitude or more (zoomed far out) skip the geography
-- box and filter by plain latitude/longitude ranges instead; the closest deals win.
--
-- Rows are ordered by distance from p_center (defaults to the box center), so a
-- truncated result keeps the deals closest to the middle of the screen. To find
-- out whether the area has more deals than the limit, ask for limit + 1 rows.

create or replace function public.deals_in_bounds (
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
    c.id,
    c.label,
    c.emoji,
    st_distance(l.location, b.center)
  from box b
  join locs l on true
  join public.deals d on d.location_id = l.id
  join public.categories c on c.id = d.category_id
  where d.moderation_status::text in ('approved', 'in_moderation')
    and (d.valid_until is null or d.valid_until > now())
  order by st_distance(l.location, b.center), d.id
  limit least(greatest(coalesce(p_limit, 300), 1), 501);
$function$;

revoke all on function public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
) from public;
grant execute on function public.deals_in_bounds(
  double precision, double precision, double precision, double precision,
  integer, double precision, double precision
) to anon, authenticated, postgres, service_role;

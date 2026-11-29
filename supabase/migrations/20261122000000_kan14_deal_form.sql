-- KAN-14: Deal submission, photo storage, nearby locations, instant publication & reporting.
--
-- Design notes:
--   * Deals have an optional price (`NULL` = unspecified, `0` = Gratis, `> 0` = PLN).
--   * Automated client/DB validation gates creation, so `submit_deal` publishes
--     immediately (`moderation_status = 'approved'`).
--   * Reporting a deal (`report_deal`) records the report in `deal_reports` and
--     moves the deal to `'pending'` moderation, removing it from public queries.

-- 1. Storage bucket & RLS policies for deal photos ---------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'deal-images',
  'deal-images',
  true,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "deal_images_public_read" on storage.objects;
create policy "deal_images_public_read" on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'deal-images');

drop policy if exists "deal_images_auth_insert" on storage.objects;
create policy "deal_images_auth_insert" on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'deal-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "deal_images_auth_delete" on storage.objects;
create policy "deal_images_auth_delete" on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'deal-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 2. Deals schema: photo URL, nullable price, instant-approval default -------

alter table public.deals
  add column if not exists image_url text;

alter table public.deals
  alter column price drop not null,
  alter column price drop default,
  alter column moderation_status set default 'approved'::public.moderation_status;

alter table public.deals
  drop constraint if exists deals_check,
  add constraint deals_check check (
    old_price is null or (price is not null and old_price > price)
  ),
  drop constraint if exists deals_price_check,
  add constraint deals_price_check check (
    price is null or price >= (0)::numeric
  ),
  drop constraint if exists deals_image_url_check,
  add constraint deals_image_url_check check (
    image_url is null or (
      char_length(btrim(image_url)) between 1 and 2048
      and image_url ~ '^https?://'
    )
  );

-- 3. Moderation trigger: track image_url & allow controlled report RPC -------

create or replace function public.protect_deal_moderation()
  returns trigger
  language plpgsql
  set search_path to 'public'
  as $function$
begin
  if auth.uid() is null
    or current_setting('lappka.bypass_moderation_guard', true) = 'true' then
    return new;
  end if;

  if new.moderation_status is distinct from old.moderation_status then
    raise exception 'moderation_status can only be changed by the service role'
      using errcode = '42501';
  end if;

  if (
    new.location_id,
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
    new.moderation_status = 'pending';
  end if;

  return new;
end;
$function$;

revoke all on function public.protect_deal_moderation() from public, anon, authenticated;
grant execute on function public.protect_deal_moderation() to postgres, service_role;

-- 4. Update deals_near to include image_url ----------------------------------

drop function if exists public.deals_near(
  double precision, double precision, integer, boolean, integer
);

create or replace function public.deals_near (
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
  join public.deals d on d.location_id = l.id
  join public.categories c on c.id = d.category_id
  where d.moderation_status = 'approved'
    and (coalesce(p_include_expired, false) or d.valid_until > now())
  order by st_distance(l.location, o.point)
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$function$;

revoke all on function public.deals_near(double precision, double precision, integer, boolean, integer)
  from public;
grant execute on function public.deals_near(double precision, double precision, integer, boolean, integer)
  to anon, authenticated, postgres, service_role;

-- 5. Nearby store locations for the form picker ------------------------------

create or replace function public.locations_near (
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
    distance_m double precision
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
    st_distance(l.location, o.point) as distance_m
  from origin o
  join public.locations l on st_dwithin(
    l.location,
    o.point,
    least(greatest(coalesce(p_radius_m, 5000), 1), 50000)
  )
  order by st_distance(l.location, o.point)
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$function$;

revoke all on function public.locations_near(double precision, double precision, integer, integer)
  from public;
grant execute on function public.locations_near(double precision, double precision, integer, integer)
  to anon, authenticated, postgres, service_role;

-- 6. Deal submission RPC (optional price, instant approval) ------------------
-- Drop legacy overload from initial_schema.sql so PostgREST sees a single RPC.

drop function if exists public.submit_deal(
  text, text, numeric, timestamp with time zone, uuid, text, text,
  double precision, double precision, text, numeric, text, text
);

create or replace function public.submit_deal (
  p_category_id        text,
  p_title              text,
  p_valid_until        timestamp with time zone,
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
  p_image_url          text                     default null
)
  returns uuid
  language plpgsql
  security definer
  set search_path to 'public', 'extensions'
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
  v_image_url text := nullif(btrim(p_image_url), '');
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

  if p_valid_until is null or p_valid_until <= now() then
    raise exception 'valid_until must be in the future'
      using errcode = '22023';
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

  if v_location_id is not null then
    perform 1 from public.locations l where l.id = v_location_id;
    if not found then
      raise exception 'unknown location' using errcode = '23503';
    end if;
  else
    if v_location_name is null
      or p_location_latitude is null
      or p_location_longitude is null then
      raise exception 'provide p_location_id, or a location name with coordinates'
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
    p_category_id,
    v_title,
    v_description,
    p_price,
    p_old_price,
    v_discount_label,
    v_coupon_code,
    p_valid_until,
    v_image_url,
    'approved'
  )
  returning id into v_deal_id;

  return v_deal_id;
end;
$function$;

revoke all on function public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text
) from public, anon;

grant execute on function public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text
) to authenticated, postgres, service_role;

-- 7. Deal reporting: flags violating deals back into pending moderation ------

create table if not exists public.deal_reports (
  deal_id    uuid                     not null,
  user_id    uuid                     not null,
  reason     text,
  created_at timestamp with time zone not null default now(),
  constraint deal_reports_pkey primary key (deal_id, user_id),
  constraint deal_reports_deal_id_fkey foreign key (deal_id) references public.deals(id) on delete cascade,
  constraint deal_reports_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade,
  constraint deal_reports_reason_check check (reason is null or char_length(btrim(reason)) <= 500)
);

create index if not exists deal_reports_user_id_idx
  on public.deal_reports using btree (user_id);

alter table public.deal_reports enable row level security;

revoke all on table public.deal_reports from public, anon, authenticated;
grant select on table public.deal_reports to authenticated;
grant all on table public.deal_reports to postgres, service_role;

drop policy if exists "deal_reports_select_own" on public.deal_reports;
create policy "deal_reports_select_own" on public.deal_reports
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.report_deal (
  p_deal_id uuid,
  p_reason  text default null
)
  returns boolean
  language plpgsql
  security definer
  set search_path to 'public'
  as $function$
declare
  v_user uuid := auth.uid();
  v_author uuid;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if p_deal_id is null then
    raise exception 'deal_id is required' using errcode = '22023';
  end if;

  select d.created_by
  into v_author
  from public.deals d
  where d.id = p_deal_id;

  if not found then
    raise exception 'unknown deal' using errcode = '23503';
  end if;

  if v_author = v_user then
    raise exception 'cannot report own deal' using errcode = '22023';
  end if;

  if (
    select count(*)
    from public.deal_reports r
    where r.user_id = v_user
      and r.created_at > now() - interval '1 hour'
  ) >= 10 then
    raise exception 'too many reports, try again later'
      using errcode = '54000';
  end if;

  insert into public.deal_reports (deal_id, user_id, reason)
  values (p_deal_id, v_user, nullif(btrim(p_reason), ''))
  on conflict (deal_id, user_id) do update set
    reason = coalesce(excluded.reason, public.deal_reports.reason);

  perform set_config('lappka.bypass_moderation_guard', 'true', true);

  update public.deals
  set moderation_status = 'pending'
  where id = p_deal_id
    and moderation_status = 'approved';

  return true;
end;
$function$;

revoke all on function public.report_deal(uuid, text) from public, anon;
grant execute on function public.report_deal(uuid, text)
  to authenticated, postgres, service_role;

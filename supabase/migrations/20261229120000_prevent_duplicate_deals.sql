-- KAN-89: Prevent duplicate active promotions within 10 m (or at the same store / chain).
--
-- Adds Polish product-token normalization and title-similarity helpers, exposes
-- `find_duplicate_deal` for pre-flight checks in the mobile add-deal flow, and
-- enforces duplicate rejection (SQLSTATE 23505) inside `submit_deal`.

-- 1. Product-token normalization and title similarity helpers ----------------

create or replace function public.normalize_deal_product_tokens(p_title text)
  returns text[]
  language plpgsql
  immutable
  set search_path to ''
  as $function$
declare
  v_text text;
  v_base_tokens text[];
  v_product_tokens text[];
begin
  v_text := translate(
    lower(coalesce(p_title, '')),
    'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ',
    'acelnoszzacelnoszz'
  );

  -- Strip currency prices (e.g. "9,99 zł", "12 PLN", "50 gr").
  v_text := regexp_replace(
    v_text,
    '\m\d+([.,]\d{1,2})?\s*(zl|pln|zlotych|zloty|gr)\M',
    ' ',
    'g'
  );

  -- Strip signed percentage discounts (e.g. "-30%", "+20%").
  v_text := regexp_replace(v_text, '[+-]\s*\d+([.,]\d+)?\s*%', ' ', 'g');

  -- Strip unsigned 2-digit percentage discounts (10%-99%), leaving e.g. "2%" or "3,2%".
  v_text := regexp_replace(v_text, '(^|[^0-9.,])[1-9]\d\s*%', '\1 ', 'g');

  -- Join numbers with common packaging/weight/volume units ("500 ml" -> "500ml").
  v_text := regexp_replace(
    v_text,
    '\m(\d+)\s+(ml|l|g|kg|dag|mg|szt|pak|op)\M',
    '\1\2',
    'g'
  );

  select coalesce(array_agg(distinct tok order by tok), '{}'::text[])
  into v_base_tokens
  from regexp_split_to_table(v_text, '[^a-z0-9]+') as tok
  where tok <> ''
    and (
      tok ~ '\d'
      or (
        char_length(tok) >= 2
        and tok <> all (
          array[
            'na', 'do', 'po', 'za', 'od', 'ze', 'we',
            'dla', 'przy', 'oraz', 'lub', 'bez', 'pod', 'nad'
          ]
        )
      )
    );

  select coalesce(array_agg(tok order by tok), '{}'::text[])
  into v_product_tokens
  from unnest(v_base_tokens) as tok
  where tok <> all (
    array[
      'promocja', 'promocji', 'promocyjna', 'promocyjne',
      'przecena', 'przecenione', 'przeceniony',
      'rabat', 'rabatem', 'znizka', 'taniej',
      'gratis', 'darmo', 'darmowa', 'darmowe', 'darmowy',
      'oferta', 'ofercie'
    ]
  );

  if coalesce(array_length(v_product_tokens, 1), 0) > 0 then
    return v_product_tokens;
  end if;

  return coalesce(v_base_tokens, '{}'::text[]);
end;
$function$;

comment on function public.normalize_deal_product_tokens(text) is
  'Extracts sorted, normalized Polish product tokens from a deal title, stripping prices, discounts and promo filler words.';

revoke all on function public.normalize_deal_product_tokens(text) from public;
grant execute on function public.normalize_deal_product_tokens(text)
  to anon, authenticated, postgres, service_role;

create or replace function public.deal_product_tokens_match(p_a text, p_b text)
  returns boolean
  language plpgsql
  immutable
  set search_path to ''
  as $function$
declare
  v_req integer;
begin
  if p_a is null or p_b is null then
    return false;
  end if;

  if p_a = p_b then
    return true;
  end if;

  -- Numeric tokens (fat %, volumes, pack sizes) must match exactly.
  if p_a ~ '\d' or p_b ~ '\d' then
    return false;
  end if;

  v_req := greatest(4, greatest(char_length(p_a), char_length(p_b)) - 2);
  return char_length(p_a) >= 4
    and char_length(p_b) >= 4
    and abs(char_length(p_a) - char_length(p_b)) <= 2
    and left(p_a, v_req) = left(p_b, v_req);
end;
$function$;

comment on function public.deal_product_tokens_match(text, text) is
  'Checks whether two normalized deal product tokens represent the same word (allowing minor Polish inflection).';

revoke all on function public.deal_product_tokens_match(text, text) from public;
grant execute on function public.deal_product_tokens_match(text, text)
  to anon, authenticated, postgres, service_role;

create or replace function public.are_similar_deal_titles(
  p_title_a text,
  p_title_b text
)
  returns boolean
  language plpgsql
  immutable
  set search_path to 'public'
  as $function$
declare
  v_a text[] := public.normalize_deal_product_tokens(p_title_a);
  v_b text[] := public.normalize_deal_product_tokens(p_title_b);
  v_len_a integer := coalesce(array_length(v_a, 1), 0);
  v_len_b integer := coalesce(array_length(v_b, 1), 0);
  v_nums_a text[];
  v_nums_b text[];
  v_match_a integer;
  v_match_b integer;
  v_matched integer;
  v_min integer;
  v_max integer;
begin
  if v_len_a = 0 or v_len_b = 0 then
    return false;
  end if;

  -- Guard against matching different numeric variants (e.g. milk 2% vs 3,2%).
  select coalesce(array_agg(tok order by tok), '{}'::text[])
  into v_nums_a
  from unnest(v_a) as tok
  where tok ~ '\d';

  select coalesce(array_agg(tok order by tok), '{}'::text[])
  into v_nums_b
  from unnest(v_b) as tok
  where tok ~ '\d';

  if coalesce(array_length(v_nums_a, 1), 0) > 0
    and coalesce(array_length(v_nums_b, 1), 0) > 0
    and v_nums_a <> v_nums_b then
    return false;
  end if;

  select count(*)
  into v_match_a
  from unnest(v_a) as a
  where exists (
    select 1
    from unnest(v_b) as b
    where public.deal_product_tokens_match(a, b)
  );

  select count(*)
  into v_match_b
  from unnest(v_b) as b
  where exists (
    select 1
    from unnest(v_a) as a
    where public.deal_product_tokens_match(a, b)
  );

  v_matched := least(v_match_a, v_match_b);
  v_min := least(v_len_a, v_len_b);
  v_max := greatest(v_len_a, v_len_b);

  return (v_min = 1 and v_max = 1 and v_matched = 1)
    or (v_min >= 2 and v_matched = v_min)
    or (v_min >= 4 and 5 * v_matched >= 4 * v_max);
end;
$function$;

comment on function public.are_similar_deal_titles(text, text) is
  'Returns true when two deal titles describe the same discounted product, ignoring prices, discounts and minor Polish inflection.';

revoke all on function public.are_similar_deal_titles(text, text) from public;
grant execute on function public.are_similar_deal_titles(text, text)
  to anon, authenticated, postgres, service_role;

-- 2. Duplicate lookup RPC ----------------------------------------------------

create or replace function public.find_duplicate_deal (
  p_title               text,
  p_location_id         uuid             default null,
  p_location_name       text             default null,
  p_location_latitude   double precision default null,
  p_location_longitude  double precision default null,
  p_apply_to_all_stores boolean          default false
)
  returns table (
    id            uuid,
    title         text,
    location_name text,
    distance_m    double precision
  )
  language plpgsql
  stable
  security invoker
  set search_path to 'public', 'extensions'
  as $function$
declare
  v_radius_m constant double precision := 10.0;
  v_title text := nullif(btrim(p_title), '');
  v_location_name text := nullif(btrim(p_location_name), '');
  v_point geography;
  v_store_location geography;
  v_store_brand_id uuid;
  v_brand_id uuid;
  v_snapped_location_id uuid;
begin
  if v_title is null then
    return;
  end if;

  if p_location_latitude is not null
    and p_location_longitude is not null
    and p_location_latitude between -90 and 90
    and p_location_longitude between -180 and 180 then
    v_point := st_setsrid(
      st_makepoint(p_location_longitude, p_location_latitude),
      4326
    )::geography;
  end if;

  if p_location_id is not null then
    select l.location, l.brand_id
    into v_store_location, v_store_brand_id
    from public.locations l
    where l.id = p_location_id;

    if found then
      v_point := coalesce(v_point, v_store_location);
      v_brand_id := case
        when coalesce(p_apply_to_all_stores, false) then v_store_brand_id
        else null
      end;
    end if;
  elsif v_location_name is not null and v_point is not null then
    select l.id
    into v_snapped_location_id
    from public.locations l
    where lower(l.name) = lower(v_location_name)
      and st_dwithin(l.location, v_point, 50)
    order by st_distance(l.location, v_point)
    limit 1;
  end if;

  if v_point is null and p_location_id is null then
    return;
  end if;

  return query
  with candidate_locations as (
    select
      l.id,
      l.name,
      l.brand_id,
      st_distance(l.location, v_point) as distance_m
    from public.locations l
    where v_point is not null
      and st_dwithin(l.location, v_point, v_radius_m)

    union

    select
      l.id,
      l.name,
      l.brand_id,
      coalesce(st_distance(l.location, v_point), 0) as distance_m
    from public.locations l
    where (p_location_id is not null and l.id = p_location_id)
      or (v_snapped_location_id is not null and l.id = v_snapped_location_id)
  ),
  candidate_deals as (
    select
      d.id,
      d.title,
      cl.name as location_name,
      cl.distance_m,
      d.confirmations,
      d.created_at
    from candidate_locations cl
    join public.deals d on (
      d.location_id = cl.id
      or (d.brand_id is not null and d.brand_id = cl.brand_id)
    )
    where d.moderation_status::text in ('approved', 'in_moderation')
      and (d.valid_until is null or d.valid_until > now())

    union all

    select
      d.id,
      d.title,
      rl.name as location_name,
      coalesce(st_distance(rl.location, v_point), 0) as distance_m,
      d.confirmations,
      d.created_at
    from public.deals d
    join public.locations rl on rl.id = d.location_id
    where v_brand_id is not null
      and d.brand_id = v_brand_id
      and d.moderation_status::text in ('approved', 'in_moderation')
      and (d.valid_until is null or d.valid_until > now())
  ),
  deduplicated as (
    select distinct on (cd.id)
      cd.id,
      cd.title,
      cd.location_name,
      cd.distance_m,
      cd.confirmations,
      cd.created_at
    from candidate_deals cd
    where public.are_similar_deal_titles(cd.title, v_title)
    order by cd.id, cd.distance_m asc
  )
  select
    dedup.id,
    dedup.title,
    dedup.location_name,
    dedup.distance_m
  from deduplicated dedup
  order by dedup.distance_m asc, dedup.confirmations desc, dedup.created_at desc
  limit 1;
end;
$function$;

comment on function public.find_duplicate_deal(
  text, uuid, text, double precision, double precision, boolean
) is
  'Finds an active deal representing a similar promotion at the same store, within 10 m, or covered by the same store chain.';

revoke all on function public.find_duplicate_deal(
  text, uuid, text, double precision, double precision, boolean
) from public;

grant execute on function public.find_duplicate_deal(
  text, uuid, text, double precision, double precision, boolean
) to authenticated, postgres, service_role;

-- 3. submit_deal(): enforce duplicate rejection before creating locations ----

create or replace function public.submit_deal (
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
  v_duplicate_title text;
  v_deal_id uuid;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if current_setting('lappka.bypass_moderation_guard', true) is distinct from 'true'
    and private.is_current_user_banned() then
    raise exception 'account is banned' using errcode = '42501';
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
  end if;

  -- Serialize submissions so that two concurrent requests cannot both pass the duplicate check.
  perform pg_advisory_xact_lock(hashtextextended('submit_deal', 0));
  
  -- Check for duplicate active promotions before inserting any custom location row.
  select dup.title
  into v_duplicate_title
  from public.find_duplicate_deal(
    v_title,
    v_location_id,
    v_location_name,
    p_location_latitude,
    p_location_longitude,
    p_apply_to_all_stores
  ) as dup
  limit 1;

  if v_duplicate_title is not null then
    raise exception 'duplicate active deal nearby'
      using errcode = '23505',
            detail = v_duplicate_title;
  end if;

  if v_location_id is null then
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
  'Creates one deal. Rejects duplicate active promotions at the same store, within 10 m, or in the same chain (23505). With p_apply_to_all_stores = true the brand is derived from the selected store; chain-wide submissions are capped at 3 per user per 24 hours.';

revoke all on function public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text, boolean
) from public, anon;

grant execute on function public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text, boolean
) to authenticated, postgres, service_role;

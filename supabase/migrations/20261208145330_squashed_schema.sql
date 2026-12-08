-- Baseline schema for fresh Supabase databases.
-- Existing local databases need `npm run supabase:reset` after the history squash.
-- Sections are ordered by dependency; later schema changes belong in new migrations.

-- Extensions

create extension if not exists postgis with schema extensions;
create extension if not exists citext with schema extensions;


-- Core tables, functions, policies and grants

SET local check_function_bodies = off;

CREATE TABLE "public"."bookmarked_deals" (
  "user_id"    uuid                     NOT NULL,
  "deal_id"    uuid                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "bookmarked_deals_pkey" PRIMARY KEY (user_id, deal_id)
);

ALTER TABLE "public"."bookmarked_deals"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."bookmarked_deals" FROM "anon";

CREATE TABLE "public"."brands" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "name"            text                     NOT NULL,
  "logo_url"        text                     NOT NULL,
  "logo_background" text,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "brands_name_key" UNIQUE (name),
  CONSTRAINT "brands_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."brands"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."categories" (
  "id"         text                     NOT NULL,
  "label"      text                     NOT NULL,
  "emoji"      text                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "categories_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."categories"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."coupons" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "brand_id"       uuid                     NOT NULL,
  "category_id"    text                     NOT NULL,
  "title"          text                     NOT NULL,
  "description"    text,
  "price"          numeric(10,2),
  "old_price"      numeric(10,2),
  "discount_label" text,
  "valid_until"    timestamp with time zone,
  "code"           text,
  "qr_code"        text,
  "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"     timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "coupons_check" CHECK (((old_price IS NULL) OR ((price IS NOT NULL) AND (old_price > price)))),
  CONSTRAINT "coupons_pkey" PRIMARY KEY (id),
  CONSTRAINT "coupons_price_check" CHECK (((price IS NULL) OR (price >= (0)::numeric)))
);

ALTER TABLE "public"."coupons"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."deal_votes" (
  "id"      uuid NOT NULL DEFAULT gen_random_uuid(),
  "deal_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  CONSTRAINT "deal_votes_deal_id_user_id_key" UNIQUE (deal_id, user_id),
  CONSTRAINT "deal_votes_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."deal_votes"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."deal_votes" FROM "anon";

CREATE TABLE "public"."deals" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "created_by"     uuid,
  "location_id"    uuid                     NOT NULL,
  "category_id"    text                     NOT NULL,
  "title"          text                     NOT NULL,
  "description"    text,
  "price"          numeric(10,2),
  "old_price"      numeric(10,2),
  "discount_label" text,
  "coupon_code"    text,
  "valid_until"    timestamp with time zone,
  "confirmations"  integer                  NOT NULL DEFAULT 0,
  "denials"        integer                  NOT NULL DEFAULT 0,
  CONSTRAINT "deals_check" CHECK (old_price IS NULL OR (price IS NOT NULL AND old_price > price)),
  CONSTRAINT "deals_confirmations_check" CHECK ((confirmations >= 0)),
  CONSTRAINT "deals_coupon_code_check" CHECK (((coupon_code IS NULL) OR (char_length(coupon_code) <= 64))),
  CONSTRAINT "deals_denials_check" CHECK ((denials >= 0)),
  CONSTRAINT "deals_description_check" CHECK (((description IS NULL) OR (char_length(description) <= 1000))),
  CONSTRAINT "deals_discount_label_check" CHECK (((discount_label IS NULL) OR (char_length(discount_label) <= 40))),
  CONSTRAINT "deals_pkey" PRIMARY KEY (id),
  CONSTRAINT "deals_price_check" CHECK (price IS NULL OR price >= (0)::numeric),
  CONSTRAINT "deals_title_check" CHECK (((char_length(btrim(title)) >= 3) AND (char_length(btrim(title)) <= 120)))
);

ALTER TABLE "public"."deals"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."profiles" (
  "id"             uuid                     NOT NULL,
  "first_name"     text,
  "last_name"      text,
  "username"       extensions.citext,
  "is_verified"    boolean                  NOT NULL DEFAULT false,
  "lappsy_balance" integer                  NOT NULL DEFAULT 0,
  "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "age"            smallint,
  "marketing_email_consent" boolean         NOT NULL DEFAULT false,
  "marketing_email_consent_at" timestamp with time zone,
  "terms_accepted" boolean                  NOT NULL DEFAULT false,
  "terms_accepted_at" timestamp with time zone,
  "is_admin"       boolean                  NOT NULL DEFAULT false,
  "is_banned"      boolean                  NOT NULL DEFAULT false,
  "ban_reason"     text,
  "banned_at"      timestamp with time zone,
  CONSTRAINT "profiles_age_check" CHECK (age IS NULL OR age BETWEEN 1 AND 120),
  CONSTRAINT "profiles_ban_reason_check" CHECK (ban_reason IS NULL OR char_length(btrim(ban_reason)) <= 500),
  CONSTRAINT "profiles_first_name_check" CHECK (((first_name IS NULL) OR (char_length(first_name) <= 60))),
  CONSTRAINT "profiles_lappsy_balance_check" CHECK ((lappsy_balance >= 0)),
  CONSTRAINT "profiles_last_name_check" CHECK (((last_name IS NULL) OR (char_length(last_name) <= 60))),
  CONSTRAINT "profiles_marketing_email_consent_timestamp_check" CHECK (marketing_email_consent = (marketing_email_consent_at IS NOT NULL)),
  CONSTRAINT "profiles_pkey" PRIMARY KEY (id),
  CONSTRAINT "profiles_terms_accepted_timestamp_check" CHECK (terms_accepted = (terms_accepted_at IS NOT NULL)),
  CONSTRAINT "profiles_username_check" CHECK (((username IS NULL) OR (username OPERATOR(extensions.~) '^[A-Za-z0-9_.]{3,30}$'::extensions.citext))),
  CONSTRAINT "profiles_username_key" UNIQUE (username)
);

ALTER TABLE "public"."profiles"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."profiles" FROM "anon";

CREATE TABLE "public"."locations" (
  "id"         uuid                             NOT NULL DEFAULT gen_random_uuid(),
  "osm_id"     text,
  "name"       text                             NOT NULL,
  "address"    text,
  "location"   extensions.geography(Point,4326) NOT NULL,
  "created_at" timestamp with time zone         NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone         NOT NULL DEFAULT now(),
  CONSTRAINT "locations_address_check" CHECK (((address IS NULL) OR (char_length(address) <= 200))),
  CONSTRAINT "locations_name_check" CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 120))),
  CONSTRAINT "locations_osm_id_key" UNIQUE (osm_id),
  CONSTRAINT "locations_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."locations"
  ENABLE ROW LEVEL SECURITY;

CREATE TYPE "public"."deal_vote" AS ENUM (
  'confirm',
  'deny'
);

ALTER TABLE "public"."deal_votes"
  ADD COLUMN "vote" public.deal_vote NOT NULL;

ALTER TABLE "public"."deal_votes"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

CREATE TYPE "public"."moderation_status" AS ENUM (
  'pending',
  'approved',
  'rejected',
  'in_moderation',
  'needs_approval'
);

ALTER TABLE "public"."deals"
  ADD COLUMN "moderation_status" public.moderation_status NOT NULL DEFAULT 'approved'::public.moderation_status;

ALTER TABLE "public"."deals"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

ALTER TABLE "public"."deals"
  ADD COLUMN "updated_at" timestamp WITH time zone NOT NULL DEFAULT now();


-- Core functions and triggers
CREATE OR REPLACE FUNCTION public.get_my_profile_stats()
  RETURNS TABLE (
    submissions_count   bigint,
    confirmations_count bigint,
    lappsy_balance      integer
  )
  LANGUAGE sql
  STABLE
  SET search_path TO 'public'
  AS $function$
  select
    (
      select count(*)
      from public.deals d
      where d.created_by = (select auth.uid())
    ) as submissions_count,
    (
      select coalesce(sum(d.confirmations), 0)::bigint
      from public.deals d
      where d.created_by = (select auth.uid())
    ) as confirmations_count,
    p.lappsy_balance
  from public.profiles p
  where p.id = (select auth.uid());
$function$;

REVOKE ALL ON FUNCTION "public"."get_my_profile_stats"() FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $function$
DECLARE
  metadata jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  first_name text;
  last_name text;
  age_value smallint;
  marketing_consent boolean;
  requested_username text;
  candidate_username text;
  username_bits bit(130);
  candidate_id uuid := new.id;
  alphabet constant text := '0123456789abcdefghijklmnopqrstuv';
  attempt integer;
  digit integer;
BEGIN
  IF jsonb_typeof(metadata -> 'first_name') IS DISTINCT FROM 'string'
    OR jsonb_typeof(metadata -> 'last_name') IS DISTINCT FROM 'string'
    OR jsonb_typeof(metadata -> 'age') IS DISTINCT FROM 'number'
    OR jsonb_typeof(metadata -> 'terms_accepted') IS DISTINCT FROM 'boolean'
    OR (metadata ? 'marketing_email_consent'
      AND jsonb_typeof(metadata -> 'marketing_email_consent') IS DISTINCT FROM 'boolean')
    OR (metadata ? 'username' AND jsonb_typeof(metadata -> 'username') NOT IN ('string', 'null'))
  THEN
    RAISE EXCEPTION 'Required profile metadata is missing or invalid'
      USING ERRCODE = '22023';
  END IF;

  IF metadata ->> 'terms_accepted' <> 'true' THEN
    RAISE EXCEPTION 'Terms acceptance is required'
      USING ERRCODE = '22023';
  END IF;

  first_name := nullif(btrim(metadata ->> 'first_name'), '');
  last_name := nullif(btrim(metadata ->> 'last_name'), '');

  IF first_name IS NULL OR last_name IS NULL
    OR char_length(first_name) > 60 OR char_length(last_name) > 60
    OR metadata ->> 'age' !~ '^[0-9]{1,3}$'
  THEN
    RAISE EXCEPTION 'First name, last name or age is invalid'
      USING ERRCODE = '22023';
  END IF;

  age_value := (metadata ->> 'age')::smallint;
  IF age_value NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Age must be between 1 and 120'
      USING ERRCODE = '22023';
  END IF;

  marketing_consent := coalesce((metadata ->> 'marketing_email_consent')::boolean, false);
  requested_username := nullif(btrim(metadata ->> 'username'), '');

  IF requested_username IS NOT NULL THEN
    INSERT INTO public.profiles (
      id,
      first_name,
      last_name,
      username,
      age,
      terms_accepted,
      terms_accepted_at,
      marketing_email_consent,
      marketing_email_consent_at
    )
    VALUES (
      new.id,
      first_name,
      last_name,
      requested_username,
      age_value,
      true,
      now(),
      marketing_consent,
      CASE WHEN marketing_consent THEN now() END
    );
    RETURN new;
  END IF;

  FOR attempt IN 1..10 LOOP
    username_bits := '00'::bit(2) || ('x' || replace(candidate_id::text, '-', ''))::bit(128);
    candidate_username := 'u_';
    FOR digit IN 0..25 LOOP
      candidate_username := candidate_username
        || substr(alphabet, substring(username_bits FROM digit * 5 + 1 FOR 5)::integer + 1, 1);
    END LOOP;

    INSERT INTO public.profiles (
      id,
      first_name,
      last_name,
      username,
      age,
      terms_accepted,
      terms_accepted_at,
      marketing_email_consent,
      marketing_email_consent_at
    )
    VALUES (
      new.id,
      first_name,
      last_name,
      candidate_username,
      age_value,
      true,
      now(),
      marketing_consent,
      CASE WHEN marketing_consent THEN now() END
    )
    ON CONFLICT (username) DO NOTHING;

    IF FOUND THEN
      RETURN new;
    END IF;
    candidate_id := gen_random_uuid();
  END LOOP;

  RAISE EXCEPTION 'Unable to generate a unique profile username';
END;
$function$;

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM PUBLIC, "anon", "authenticated";

-- Protect moderation state and validate changes to user-submitted content.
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
    new.moderation_status = 'needs_approval'::public.moderation_status;
  end if;

  return new;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."protect_deal_moderation"() FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.set_updated_at()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."set_updated_at"() FROM PUBLIC, "anon", "authenticated";


CREATE OR REPLACE FUNCTION public.sync_deal_vote_counts()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
begin
  if tg_op = 'INSERT' then
    update public.deals
    set
      confirmations = confirmations
        + case when new.vote = 'confirm' then 1 else 0 end,
      denials = denials
        + case when new.vote = 'deny' then 1 else 0 end
    where id = new.deal_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.deals
    set
      confirmations = greatest(
        confirmations - case when old.vote = 'confirm' then 1 else 0 end,
        0
      ),
      denials = greatest(
        denials - case when old.vote = 'deny' then 1 else 0 end,
        0
      )
    where id = old.deal_id;
    return old;
  elsif tg_op = 'UPDATE' then
    if new.vote is distinct from old.vote
      or new.deal_id is distinct from old.deal_id then
      update public.deals
      set
        confirmations = greatest(
          confirmations - case when old.vote = 'confirm' then 1 else 0 end,
          0
        ),
        denials = greatest(
          denials - case when old.vote = 'deny' then 1 else 0 end,
          0
        )
      where id = old.deal_id;

      update public.deals
      set
        confirmations = confirmations
          + case when new.vote = 'confirm' then 1 else 0 end,
        denials = denials
          + case when new.vote = 'deny' then 1 else 0 end
      where id = new.deal_id;
    end if;
    return new;
  end if;

  return null;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."sync_deal_vote_counts"() FROM PUBLIC, "anon", "authenticated";

-- Relationships, indexes and triggers
ALTER TABLE "public"."coupons"
  ADD CONSTRAINT "coupons_brand_id_fkey" FOREIGN KEY (brand_id) REFERENCES public.brands(id);

ALTER TABLE "public"."coupons"
  ADD CONSTRAINT "coupons_category_id_fkey" FOREIGN KEY (category_id) REFERENCES public.categories(id);

ALTER TABLE "public"."deals"
  ADD CONSTRAINT "deals_category_id_fkey" FOREIGN KEY (category_id) REFERENCES public.categories(id);

ALTER TABLE "public"."bookmarked_deals"
  ADD CONSTRAINT "bookmarked_deals_deal_id_fkey" FOREIGN KEY (deal_id) REFERENCES public.deals(id) ON DELETE CASCADE;

ALTER TABLE "public"."deal_votes"
  ADD CONSTRAINT "deal_votes_deal_id_fkey" FOREIGN KEY (deal_id) REFERENCES public.deals(id) ON DELETE CASCADE;

ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."bookmarked_deals"
  ADD CONSTRAINT "bookmarked_deals_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."deal_votes"
  ADD CONSTRAINT "deal_votes_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."deals"
  ADD CONSTRAINT "deals_created_by_fkey" FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE "public"."deals"
  ADD CONSTRAINT "deals_location_id_fkey" FOREIGN KEY (location_id) REFERENCES public.locations(id);

CREATE INDEX bookmarked_deals_deal_id_idx ON public.bookmarked_deals USING btree (deal_id);

CREATE INDEX coupons_brand_id_idx ON public.coupons USING btree (brand_id);

CREATE INDEX coupons_valid_until_idx ON public.coupons USING btree (valid_until);

CREATE INDEX deal_votes_user_id_idx ON public.deal_votes USING btree (user_id);

CREATE INDEX deals_category_id_idx ON public.deals USING btree (category_id);

CREATE INDEX deals_created_at_idx ON public.deals USING btree (created_at DESC);

CREATE INDEX deals_created_by_idx ON public.deals USING btree (created_by);

CREATE INDEX deals_location_id_idx ON public.deals USING btree (location_id);

CREATE INDEX deals_valid_until_idx ON public.deals USING btree (valid_until);

CREATE INDEX locations_location_idx ON public.locations USING gist (location);

CREATE TRIGGER brands_set_updated_at
  BEFORE UPDATE ON public.brands
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER coupons_set_updated_at
  BEFORE UPDATE ON public.coupons
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER deal_votes_sync_counts
  AFTER INSERT OR DELETE OR UPDATE ON public.deal_votes
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_deal_vote_counts();

CREATE TRIGGER deals_protect_moderation
  BEFORE UPDATE ON public.deals
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_deal_moderation();

CREATE TRIGGER deals_set_updated_at
  BEFORE UPDATE ON public.deals
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER locations_set_updated_at
  BEFORE UPDATE ON public.locations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Core row-level security policies
CREATE POLICY "bookmarked_deals_delete_own" ON "public"."bookmarked_deals"
  FOR DELETE
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "bookmarked_deals_insert_own" ON "public"."bookmarked_deals"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.deals d
  WHERE (d.id = bookmarked_deals.deal_id)))));

CREATE POLICY "bookmarked_deals_select_own" ON "public"."bookmarked_deals"
  FOR SELECT
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "brands_read" ON "public"."brands"
  FOR SELECT
  TO "anon", "authenticated"
  USING (true);

CREATE POLICY "categories_read" ON "public"."categories"
  FOR SELECT
  TO "anon", "authenticated"
  USING (true);

CREATE POLICY "coupons_read" ON "public"."coupons"
  FOR SELECT
  TO "anon", "authenticated"
  USING (true);

CREATE POLICY "deal_votes_delete_own" ON "public"."deal_votes"
  FOR DELETE
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "deal_votes_select_own" ON "public"."deal_votes"
  FOR SELECT
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "deals_delete_own" ON "public"."deals"
  FOR DELETE
  TO "authenticated"
  USING ((created_by = ( SELECT auth.uid() AS uid)));

CREATE POLICY "deals_update_own" ON "public"."deals"
  FOR UPDATE
  TO "authenticated"
  USING ((created_by = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((created_by = ( SELECT auth.uid() AS uid)));

CREATE POLICY "profiles_select_own" ON "public"."profiles"
  FOR SELECT
  TO "authenticated"
  USING ((id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "profiles_update_own" ON "public"."profiles"
  FOR UPDATE
  TO "authenticated"
  USING ((id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "locations_read" ON "public"."locations"
  FOR SELECT
  TO "anon", "authenticated"
  USING (true);

-- Core function and table privileges
GRANT EXECUTE ON FUNCTION "public"."get_my_profile_stats"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."get_my_profile_stats"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_my_profile_stats"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_my_profile_stats"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."protect_deal_moderation"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."protect_deal_moderation"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."protect_deal_moderation"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."set_updated_at"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_updated_at"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_updated_at"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."sync_deal_vote_counts"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."sync_deal_vote_counts"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."sync_deal_vote_counts"() TO "service_role";

REVOKE ALL ON TABLE "public"."bookmarked_deals" FROM "authenticated";

GRANT DELETE, INSERT, SELECT ON TABLE "public"."bookmarked_deals" TO "authenticated";

REVOKE ALL ON TABLE "public"."bookmarked_deals" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bookmarked_deals" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bookmarked_deals" TO "service_role";

REVOKE ALL ON TABLE "public"."brands" FROM "anon";

GRANT SELECT ON TABLE "public"."brands" TO "anon";

REVOKE ALL ON TABLE "public"."brands" FROM "authenticated";

GRANT SELECT ON TABLE "public"."brands" TO "authenticated";

REVOKE ALL ON TABLE "public"."brands" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."brands" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."brands" TO "service_role";

REVOKE ALL ON TABLE "public"."categories" FROM "anon";

GRANT SELECT ON TABLE "public"."categories" TO "anon";

REVOKE ALL ON TABLE "public"."categories" FROM "authenticated";

GRANT SELECT ON TABLE "public"."categories" TO "authenticated";

REVOKE ALL ON TABLE "public"."categories" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."categories" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."categories" TO "service_role";

REVOKE ALL ON TABLE "public"."coupons" FROM "anon";

GRANT SELECT ON TABLE "public"."coupons" TO "anon";

REVOKE ALL ON TABLE "public"."coupons" FROM "authenticated";

GRANT SELECT ON TABLE "public"."coupons" TO "authenticated";

REVOKE ALL ON TABLE "public"."coupons" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."coupons" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."coupons" TO "service_role";

REVOKE ALL ON TABLE "public"."deal_votes" FROM "authenticated";

REVOKE ALL ("vote") ON TABLE "public"."deal_votes" FROM "authenticated";

GRANT UPDATE ("vote") ON TABLE "public"."deal_votes" TO "authenticated";

GRANT DELETE, INSERT, SELECT ON TABLE "public"."deal_votes" TO "authenticated";

REVOKE ALL ON TABLE "public"."deal_votes" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."deal_votes" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."deal_votes" TO "service_role";

REVOKE ALL ON TABLE "public"."deals" FROM "anon";

GRANT SELECT ON TABLE "public"."deals" TO "anon";

REVOKE ALL ON TABLE "public"."deals" FROM "authenticated";

REVOKE ALL ("category_id") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("category_id") ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ("coupon_code") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("coupon_code") ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ("description") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("description") ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ("discount_label") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("discount_label") ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ("old_price") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("old_price") ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ("price") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("price") ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ("location_id") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("location_id") ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ("title") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("title") ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ("valid_until") ON TABLE "public"."deals" FROM "authenticated";

GRANT UPDATE ("valid_until") ON TABLE "public"."deals" TO "authenticated";

GRANT DELETE, SELECT ON TABLE "public"."deals" TO "authenticated";

REVOKE ALL ON TABLE "public"."deals" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."deals" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."deals" TO "service_role";

REVOKE ALL ON TABLE "public"."profiles" FROM "authenticated";

REVOKE ALL ("first_name") ON TABLE "public"."profiles" FROM "authenticated";

GRANT UPDATE ("first_name") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("last_name") ON TABLE "public"."profiles" FROM "authenticated";

GRANT UPDATE ("last_name") ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ("username") ON TABLE "public"."profiles" FROM "authenticated";

GRANT UPDATE ("username") ON TABLE "public"."profiles" TO "authenticated";

GRANT SELECT ON TABLE "public"."profiles" TO "authenticated";

REVOKE ALL ON TABLE "public"."profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "service_role";

REVOKE ALL ON TABLE "public"."locations" FROM "anon";

GRANT SELECT ON TABLE "public"."locations" TO "anon";

REVOKE ALL ON TABLE "public"."locations" FROM "authenticated";

GRANT SELECT ON TABLE "public"."locations" TO "authenticated";

REVOKE ALL ON TABLE "public"."locations" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."locations" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."locations" TO "service_role";

GRANT USAGE ON TYPE "public"."deal_vote" TO "anon", "authenticated";

GRANT USAGE ON TYPE "public"."moderation_status" TO "anon", "authenticated";

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

alter default privileges in schema public
  revoke all on tables from anon, authenticated;
alter default privileges in schema public
  revoke all on functions from public, anon, authenticated;


-- Deal submission, storage and reporting

-- KAN-14: Deal submission, photo storage, server-side moderation & reporting.
--
-- Design notes:
--   * Deals have an optional price (`NULL` = unspecified, `0` = Gratis, `> 0` = PLN)
--     and an optional `valid_until` (`NULL` = no expiration / until revoked).
--   * `image_url` stores only verified `deal-images` Storage object paths owned
--     by the author (`<user_uuid>/<file>.(jpg|png|webp)`), never arbitrary URLs.
--   * `submit_deal` enforces server-side profanity filtering (`contains_profanity`)
--     before publishing immediately (`moderation_status = 'approved'`).
--   * `report_deal` records at most one report per user per deal (`PRIMARY KEY (deal_id, user_id)`):
--       - 1st–2nd distinct user report -> `moderation_status = 'in_moderation'` (flagged for review, still visible on map).
--       - 3rd+ distinct user report    -> `moderation_status = 'needs_approval'` (hidden from map until moderator approval).

-- Storage bucket & RLS policies for deal photos ------------------------------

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

-- Public bucket URLs serve files without SELECT RLS (which would allow bucket-wide .list()).
-- Own-folder SELECT is scoped strictly to the uploader so storage.remove() cleanup still works.
drop policy if exists "deal_images_public_read" on storage.objects;

drop policy if exists "deal_images_auth_select_own" on storage.objects;
create policy "deal_images_auth_select_own" on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'deal-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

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

-- Deal image and RLS policies for visible deals

alter table public.deals
  add column if not exists image_url text;

alter table public.deals
  add constraint deals_image_url_check check (
    image_url is null or (
      char_length(image_url) <= 255
      and image_url ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9_-]+\.(jpg|png|webp)$'
    )
  );

-- Deals in 'approved' or 'in_moderation' (1-2 reports) stay publicly visible and votable;
-- 'needs_approval' (3+ distinct reports), 'pending', and 'rejected' are hidden from the public.
create policy "deals_select_approved_or_own" on public.deals
  for select
  to anon, authenticated
  using (
    moderation_status::text in ('approved', 'in_moderation')
    or created_by = (select auth.uid())
  );

create policy "deal_votes_insert_own" on public.deal_votes
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.deals d
      where d.id = deal_votes.deal_id
        and d.moderation_status::text in ('approved', 'in_moderation')
        and (d.valid_until is null or d.valid_until > now())
        and d.created_by is distinct from (select auth.uid())
    )
  );

create policy "deal_votes_update_own" on public.deal_votes
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.deals d
      where d.id = deal_votes.deal_id
        and d.moderation_status::text in ('approved', 'in_moderation')
        and (d.valid_until is null or d.valid_until > now())
        and d.created_by is distinct from (select auth.uid())
    )
  );

-- Server-side Polish profanity dictionary & check ----------------------------
-- Keep this dictionary aligned with the mobile filter; verify both with
-- node --test supabase/tests/profanity-dictionary.test.mjs.

create table if not exists public.profanity_words (
  word text not null,
  constraint profanity_words_pkey primary key (word)
);

alter table public.profanity_words enable row level security;

revoke all on table public.profanity_words from public, anon, authenticated;
grant all on table public.profanity_words to postgres, service_role;

insert into public.profanity_words (word)
select distinct unnest(
  string_to_array(
    'brandzlowac brandzlowal brandzlowala brandzlowalaby brandzlowalabym'
    || ' brandzlowalabys brandzlowalam brandzlowalas brandzlowalby brandzlowalbym'
    || ' brandzlowalbys brandzlowalem brandzlowales brandzlowali brandzlowaliby'
    || ' brandzlowalibyscie brandzlowalibysmy brandzlowaliscie brandzlowalismy'
    || ' brandzlowalo brandzlowaloby brandzlowalobym brandzlowalobys brandzlowalom'
    || ' brandzlowalos brandzlowaly brandzlowalyby brandzlowalybyscie'
    || ' brandzlowalybysmy brandzlowalyscie brandzlowalysmy brandzlowano brandzluj'
    || ' brandzluja brandzlujac brandzlujcie brandzluje brandzlujecie brandzlujemy'
    || ' brandzlujesz brandzlujmy branzlowac branzlowal branzlowala branzlowalaby'
    || ' branzlowalabym branzlowalabys branzlowalam branzlowalas branzlowalby'
    || ' branzlowalbym branzlowalbys branzlowalem branzlowales branzlowali'
    || ' branzlowaliby branzlowalibyscie branzlowalibysmy branzlowaliscie'
    || ' branzlowalismy branzlowalo branzlowaloby branzlowalobym branzlowalobys'
    || ' branzlowalom branzlowalos branzlowaly branzlowalyby branzlowalybyscie'
    || ' branzlowalybysmy branzlowalyscie branzlowalysmy branzlowan branzlowania'
    || ' branzlowaniach branzlowaniami branzlowanie branzlowaniem branzlowaniom'
    || ' branzlowaniu branzlowano branzluj branzluja branzlujac branzlujaca'
    || ' branzlujace branzlujacego branzlujacej branzlujacemu branzlujaco'
    || ' branzlujacy branzlujacych branzlujacym branzlujacymi branzlujcie branzluje'
    || ' branzlujecie branzlujemy branzlujesz branzlujmy bydlacy bydlak bydlaka'
    || ' bydlakach bydlakami bydlaki bydlakiem bydlakom bydlakow bydlakowi bydlaku'
    || ' bzdziacy bzdziak bzdziaka bzdziakach bzdziakami bzdziaki bzdziakiem'
    || ' bzdziakom bzdziakow bzdziakowi bzdziaku chamce chamek chamka chamkach'
    || ' chamkami chamke chamki chamko chamkom chuj chuja chujach chujami chuje'
    || ' chujek chujem chujka chujkach chujkami chujki chujkiem chujkom chujkow'
    || ' chujkowi chujkowie chujku chujni chujnia chujniach chujniami chujnie'
    || ' chujnio chujniom chujom chujostw chujostwa chujostwach chujostwami'
    || ' chujostwem chujostwie chujostwo chujostwom chujostwu chujow chujowa'
    || ' chujowe chujowego chujowej chujowemu chujowi chujowizn chujowizna'
    || ' chujowiznach chujowiznami chujowizne chujowiznie chujowizno chujowiznom'
    || ' chujowizny chujowo chujowosc chujowosci chujowoscia chujowosciach'
    || ' chujowosciami chujowosciom chujowy chujowych chujowym chujowymi chujoz'
    || ' chujoza chujozach chujozami chujoze chujozie chujozo chujozom chujozy'
    || ' chujstw chujstwa chujstwach chujstwami chujstwem chujstwie chujstwo'
    || ' chujstwom chujstwu chuju cip cipa cipach cipami cipe cipie cipo cipom'
    || ' cipowaci cipowata cipowate cipowatego cipowatej cipowatemu cipowato'
    || ' cipowatosc cipowatosci cipowatoscia cipowatosciach cipowatosciami'
    || ' cipowatosciom cipowaty cipowatych cipowatym cipowatymi cipy ciul ciula'
    || ' ciulach ciulami ciule ciulem ciuli ciulom ciulow ciulowi ciulowie ciulu'
    || ' ciupcia ciupciac ciupciacie ciupciaj ciupciaja ciupciajac ciupciajcie'
    || ' ciupciajmy ciupcial ciupciala ciupcialaby ciupcialabym ciupcialabys'
    || ' ciupcialam ciupcialas ciupcialby ciupcialbym ciupcialbys ciupcialem'
    || ' ciupciales ciupciali ciupcialiby ciupcialibyscie ciupcialibysmy'
    || ' ciupcialiscie ciupcialismy ciupcialo ciupcialoby ciupcialobym ciupcialobys'
    || ' ciupcialom ciupcialos ciupcialy ciupcialyby ciupcialybyscie ciupcialybysmy'
    || ' ciupcialyscie ciupcialysmy ciupciam ciupciamy ciupciano ciupciasz cyc cyca'
    || ' cycach cycami cyce cycem cycom cycow cycowi cycu dojeb dojebac dojebal'
    || ' dojebala dojebalaby dojebalabym dojebalabys dojebalam dojebalas dojebalby'
    || ' dojebalbym dojebalbys dojebalem dojebales dojebali dojebaliby'
    || ' dojebalibyscie dojebalibysmy dojebaliscie dojebalismy dojebalo dojebaloby'
    || ' dojebalobym dojebalobys dojebalom dojebalos dojebaly dojebalyby'
    || ' dojebalybyscie dojebalybysmy dojebalyscie dojebalysmy dojebano dojebawszy'
    || ' dojebcie dojebia dojebie dojebiecie dojebiemy dojebiesz dojebmy dojebuj'
    || ' dojebuja dojebujac dojebujcie dojebuje dojebujecie dojebujemy dojebujesz'
    || ' dojebujmy dojebywac dojebywal dojebywala dojebywalaby dojebywalabym'
    || ' dojebywalabys dojebywalam dojebywalas dojebywalby dojebywalbym'
    || ' dojebywalbys dojebywalem dojebywales dojebywali dojebywaliby'
    || ' dojebywalibyscie dojebywalibysmy dojebywaliscie dojebywalismy dojebywalo'
    || ' dojebywaloby dojebywalobym dojebywalobys dojebywalom dojebywalos'
    || ' dojebywaly dojebywalyby dojebywalybyscie dojebywalybysmy dojebywalyscie'
    || ' dojebywalysmy dojebywano dopierdala dopierdalac dopierdalacie dopierdalaj'
    || ' dopierdalaja dopierdalajac dopierdalajcie dopierdalajmy dopierdalal'
    || ' dopierdalala dopierdalalaby dopierdalalabym dopierdalalabys dopierdalalam'
    || ' dopierdalalas dopierdalalby dopierdalalbym dopierdalalbys dopierdalalem'
    || ' dopierdalales dopierdalali dopierdalaliby dopierdalalibyscie'
    || ' dopierdalalibysmy dopierdalaliscie dopierdalalismy dopierdalalo'
    || ' dopierdalaloby dopierdalalobym dopierdalalobys dopierdalalom dopierdalalos'
    || ' dopierdalaly dopierdalalyby dopierdalalybyscie dopierdalalybysmy'
    || ' dopierdalalyscie dopierdalalysmy dopierdalam dopierdalamy dopierdalano'
    || ' dopierdalasz dopierdol dopierdola dopierdolcie dopierdole dopierdoli'
    || ' dopierdolic dopierdolicie dopierdolil dopierdolila dopierdolilaby'
    || ' dopierdolilabym dopierdolilabys dopierdolilam dopierdolilas dopierdolilby'
    || ' dopierdolilbym dopierdolilbys dopierdolilem dopierdoliles dopierdolili'
    || ' dopierdoliliby dopierdolilibyscie dopierdolilibysmy dopierdoliliscie'
    || ' dopierdolilismy dopierdolilo dopierdoliloby dopierdolilobym'
    || ' dopierdolilobys dopierdolilom dopierdolilos dopierdolily dopierdolilyby'
    || ' dopierdolilybyscie dopierdolilybysmy dopierdolilyscie dopierdolilysmy'
    || ' dopierdolimy dopierdolisz dopierdoliwszy dopierdolmy dopierdolono'
    || ' dopierdziela dopierdzielac dopierdzielacie dopierdzielaj dopierdzielaja'
    || ' dopierdzielajac dopierdzielajcie dopierdzielajmy dopierdzielal'
    || ' dopierdzielala dopierdzielalaby dopierdzielalabym dopierdzielalabys'
    || ' dopierdzielalam dopierdzielalas dopierdzielalby dopierdzielalbym'
    || ' dopierdzielalbys dopierdzielalem dopierdzielales dopierdzielali'
    || ' dopierdzielaliby dopierdzielalibyscie dopierdzielalibysmy'
    || ' dopierdzielaliscie dopierdzielalismy dopierdzielalo dopierdzielaloby'
    || ' dopierdzielalobym dopierdzielalobys dopierdzielalom dopierdzielalos'
    || ' dopierdzielaly dopierdzielalyby dopierdzielalybyscie dopierdzielalybysmy'
    || ' dopierdzielalyscie dopierdzielalysmy dopierdzielam dopierdzielamy'
    || ' dopierdzielano dopierdzielasz dup dupa dupach dupami dupcz dupcza dupczac'
    || ' dupczcie dupcze dupczmy dupczono dupczy dupczyc dupczycie dupczyl dupczyla'
    || ' dupczylaby dupczylabym dupczylabys dupczylam dupczylas dupczylby'
    || ' dupczylbym dupczylbys dupczylem dupczyles dupczyli dupczyliby'
    || ' dupczylibyscie dupczylibysmy dupczyliscie dupczylismy dupczylo dupczyloby'
    || ' dupczylobym dupczylobys dupczylom dupczylos dupczyly dupczylyby'
    || ' dupczylybyscie dupczylybysmy dupczylyscie dupczylysmy dupczymy dupczysz'
    || ' dupe dupie dupo dupodajce dupodajek dupodajka dupodajkach dupodajkami'
    || ' dupodajke dupodajki dupodajko dupodajkom dupom dupowaci dupowata dupowate'
    || ' dupowatego dupowatej dupowatemu dupowato dupowaty dupowatych dupowatym'
    || ' dupowatymi dupy dyma dymac dymacie dymaj dymaja dymajac dymajcie dymajmy'
    || ' dymal dymala dymalaby dymalabym dymalabys dymalam dymalas dymalby dymalbym'
    || ' dymalbys dymalem dymales dymali dymaliby dymalibyscie dymalibysmy'
    || ' dymaliscie dymalismy dymalo dymaloby dymalobym dymalobys dymalom dymalos'
    || ' dymaly dymalyby dymalybyscie dymalybysmy dymalyscie dymalysmy dymam dymamy'
    || ' dymano dymasz flecie flet fleta fletach fletami fletem fletom fletow'
    || ' fletowi flety gowien gowna gownach gownami gownem gownie gowno gownom'
    || ' gownu hudrys huj huja hujach hujami huje hujem hujom hujow hujowi huju jeb'
    || ' jebac jebacy jebak jebaka jebakach jebakami jebaki jebakiem jebakom'
    || ' jebakow jebakowi jebaku jebal jebala jebalaby jebalabym jebalabys jebalam'
    || ' jebalas jebalby jebalbym jebalbys jebalem jebales jebali jebaliby'
    || ' jebalibyscie jebalibysmy jebaliscie jebalismy jebalo jebaloby jebalobym'
    || ' jebalobys jebalom jebalos jebaly jebalyby jebalybyscie jebalybysmy'
    || ' jebalyscie jebalysmy jebano jebcie jebia jebiac jebie jebiecie jebiemy'
    || ' jebiesz jebmy jebna jebnac jebnal jebnalby jebnalbym jebnalbys jebnalem'
    || ' jebnales jebnawszy jebne jebnela jebnelaby jebnelabym jebnelabys jebnelam'
    || ' jebnelas jebneli jebneliby jebnelibyscie jebnelibysmy jebneliscie'
    || ' jebnelismy jebnelo jebneloby jebnelobym jebnelobys jebnelom jebnelos'
    || ' jebnely jebnelyby jebnelybyscie jebnelybysmy jebnelyscie jebnelysmy jebnie'
    || ' jebniecie jebniemy jebniesz jebnieto jebnij jebnijcie jebnijmy kaku'
    || ' kapucyn kapucyna kapucynach kapucynami kapucynem kapucynie kapucynom'
    || ' kapucynow kapucynowi kapucyny kurew kurw kurwa kurwach kurwami kurwcie'
    || ' kurwe kurwi kurwia kurwiac kurwiarn kurwiarni kurwiarnia kurwiarniach'
    || ' kurwiarniami kurwiarnie kurwiarnio kurwiarniom kurwic kurwica kurwicach'
    || ' kurwicami kurwice kurwicie kurwico kurwicom kurwicy kurwie kurwij'
    || ' kurwijcie kurwijmy kurwil kurwila kurwilaby kurwilabym kurwilabys kurwilam'
    || ' kurwilas kurwilby kurwilbym kurwilbys kurwilem kurwiles kurwili kurwiliby'
    || ' kurwilibyscie kurwilibysmy kurwiliscie kurwilismy kurwilo kurwiloby'
    || ' kurwilobym kurwilobys kurwilom kurwilos kurwily kurwilyby kurwilybyscie'
    || ' kurwilybysmy kurwilyscie kurwilysmy kurwimy kurwiono kurwisz kurwmy kurwo'
    || ' kurwom kurwy kutas kutasa kutasach kutasami kutasem kutasi kutasie kutasom'
    || ' kutasow kutasowi kutasy mordobic mordobicia mordobiciach mordobiciami'
    || ' mordobicie mordobiciem mordobiciom mordobiciu najeb najebac najebal'
    || ' najebala najebalaby najebalabym najebalabys najebalam najebalas najebalby'
    || ' najebalbym najebalbys najebalem najebales najebali najebaliby'
    || ' najebalibyscie najebalibysmy najebaliscie najebalismy najebalo najebaloby'
    || ' najebalobym najebalobys najebalom najebalos najebaly najebalyby'
    || ' najebalybyscie najebalybysmy najebalyscie najebalysmy najebano najebawszy'
    || ' najebcie najebia najebie najebiecie najebiemy najebiesz najebmy'
    || ' naopierdala naopierdalac naopierdalacie naopierdalaj naopierdalaja'
    || ' naopierdalajcie naopierdalajmy naopierdalal naopierdalala naopierdalalaby'
    || ' naopierdalalabym naopierdalalabys naopierdalalam naopierdalalas'
    || ' naopierdalalby naopierdalalbym naopierdalalbys naopierdalalem'
    || ' naopierdalales naopierdalali naopierdalaliby naopierdalalibyscie'
    || ' naopierdalalibysmy naopierdalaliscie naopierdalalismy naopierdalalo'
    || ' naopierdalaloby naopierdalalobym naopierdalalobys naopierdalalom'
    || ' naopierdalalos naopierdalaly naopierdalalyby naopierdalalybyscie'
    || ' naopierdalalybysmy naopierdalalyscie naopierdalalysmy naopierdalam'
    || ' naopierdalamy naopierdalano naopierdalasz naopierdalawszy napierdala'
    || ' napierdalac napierdalacie napierdalaj napierdalaja napierdalajac'
    || ' napierdalajcie napierdalajmy napierdalal napierdalala napierdalalaby'
    || ' napierdalalabym napierdalalabys napierdalalam napierdalalas napierdalalby'
    || ' napierdalalbym napierdalalbys napierdalalem napierdalales napierdalali'
    || ' napierdalaliby napierdalalibyscie napierdalalibysmy napierdalaliscie'
    || ' napierdalalismy napierdalalo napierdalaloby napierdalalobym'
    || ' napierdalalobys napierdalalom napierdalalos napierdalaly napierdalalyby'
    || ' napierdalalybyscie napierdalalybysmy napierdalalyscie napierdalalysmy'
    || ' napierdalam napierdalamy napierdalance napierdalanek napierdalanka'
    || ' napierdalankach napierdalankami napierdalanke napierdalanki napierdalanko'
    || ' napierdalankom napierdalano napierdalasz napierdol napierdola napierdolcie'
    || ' napierdole napierdoli napierdolic napierdolicie napierdolil napierdolila'
    || ' napierdolilaby napierdolilabym napierdolilabys napierdolilam napierdolilas'
    || ' napierdolilby napierdolilbym napierdolilbys napierdolilem napierdoliles'
    || ' napierdolili napierdoliliby napierdolilibyscie napierdolilibysmy'
    || ' napierdoliliscie napierdolilismy napierdolilo napierdoliloby'
    || ' napierdolilobym napierdolilobys napierdolilom napierdolilos napierdolily'
    || ' napierdolilyby napierdolilybyscie napierdolilybysmy napierdolilyscie'
    || ' napierdolilysmy napierdolimy napierdolisz napierdoliwszy napierdolmy'
    || ' napierdolono napierdziel napierdziela napierdzielac napierdzielacie'
    || ' napierdzielaj napierdzielaja napierdzielajac napierdzielajcie'
    || ' napierdzielajmy napierdzielal napierdzielala napierdzielalaby'
    || ' napierdzielalabym napierdzielalabys napierdzielalam napierdzielalas'
    || ' napierdzielalby napierdzielalbym napierdzielalbys napierdzielalem'
    || ' napierdzielales napierdzielali napierdzielaliby napierdzielalibyscie'
    || ' napierdzielalibysmy napierdzielaliscie napierdzielalismy napierdzielalo'
    || ' napierdzielaloby napierdzielalobym napierdzielalobys napierdzielalom'
    || ' napierdzielalos napierdzielaly napierdzielalyby napierdzielalybyscie'
    || ' napierdzielalybysmy napierdzielalyscie napierdzielalysmy napierdzielam'
    || ' napierdzielamy napierdzielano napierdzielasz napierdzielcie napierdziele'
    || ' napierdzieli napierdzielic napierdzielicie napierdzielil napierdzielila'
    || ' napierdzielilaby napierdzielilabym napierdzielilabys napierdzielilam'
    || ' napierdzielilas napierdzielilby napierdzielilbym napierdzielilbys'
    || ' napierdzielilem napierdzieliles napierdzielili napierdzieliliby'
    || ' napierdzielilibyscie napierdzielilibysmy napierdzieliliscie'
    || ' napierdzielilismy napierdzielilo napierdzieliloby napierdzielilobym'
    || ' napierdzielilobys napierdzielilom napierdzielilos napierdzielily'
    || ' napierdzielilyby napierdzielilybyscie napierdzielilybysmy'
    || ' napierdzielilyscie napierdzielilysmy napierdzielimy napierdzielisz'
    || ' napierdzieliwszy napierdzielmy napierdzielono nasra nasrac nasracie nasraj'
    || ' nasraja nasrajcie nasrajmy nasral nasrala nasralaby nasralabym nasralabys'
    || ' nasralam nasralas nasralby nasralbym nasralbys nasralem nasrales nasrali'
    || ' nasraliby nasralibyscie nasralibysmy nasraliscie nasralismy nasralo'
    || ' nasraloby nasralobym nasralobys nasralom nasralos nasraly nasralyby'
    || ' nasralybyscie nasralybysmy nasralyscie nasralysmy nasram nasramy nasrano'
    || ' nasrasz nasrawszy nasrywa nasrywac nasrywacie nasrywaj nasrywaja'
    || ' nasrywajac nasrywajcie nasrywajmy nasrywal nasrywala nasrywalaby'
    || ' nasrywalabym nasrywalabys nasrywalam nasrywalas nasrywalby nasrywalbym'
    || ' nasrywalbys nasrywalem nasrywales nasrywali nasrywaliby nasrywalibyscie'
    || ' nasrywalibysmy nasrywaliscie nasrywalismy nasrywalo nasrywaloby'
    || ' nasrywalobym nasrywalobys nasrywalom nasrywalos nasrywaly nasrywalyby'
    || ' nasrywalybyscie nasrywalybysmy nasrywalyscie nasrywalysmy nasrywam'
    || ' nasrywamy nasrywano nasrywasz nawpierdala nawpierdalac nawpierdalacie'
    || ' nawpierdalaj nawpierdalaja nawpierdalajcie nawpierdalajmy nawpierdalal'
    || ' nawpierdalala nawpierdalalaby nawpierdalalabym nawpierdalalabys'
    || ' nawpierdalalam nawpierdalalas nawpierdalalby nawpierdalalbym'
    || ' nawpierdalalbys nawpierdalalem nawpierdalales nawpierdalali'
    || ' nawpierdalaliby nawpierdalalibyscie nawpierdalalibysmy nawpierdalaliscie'
    || ' nawpierdalalismy nawpierdalalo nawpierdalaloby nawpierdalalobym'
    || ' nawpierdalalobys nawpierdalalom nawpierdalalos nawpierdalaly'
    || ' nawpierdalalyby nawpierdalalybyscie nawpierdalalybysmy nawpierdalalyscie'
    || ' nawpierdalalysmy nawpierdalam nawpierdalamy nawpierdalano nawpierdalasz'
    || ' nawpierdalawszy niebranzlowan niebranzlowania niebranzlowaniach'
    || ' niebranzlowaniami niebranzlowanie niebranzlowaniem niebranzlowaniom'
    || ' niebranzlowaniu niebranzlujaca niebranzlujace niebranzlujacego'
    || ' niebranzlujacej niebranzlujacemu niebranzlujacy niebranzlujacych'
    || ' niebranzlujacym niebranzlujacymi niecipowaci niecipowata niecipowate'
    || ' niecipowatego niecipowatej niecipowatemu niecipowato niecipowatosc'
    || ' niecipowatosci niecipowatoscia niecipowatosciach niecipowatosciami'
    || ' niecipowatosciom niecipowaty niecipowatych niecipowatym niecipowatymi'
    || ' nieojeban nieojebana nieojebane nieojebanego nieojebanej nieojebanemu'
    || ' nieojebani nieojebania nieojebaniach nieojebaniami nieojebanie'
    || ' nieojebaniem nieojebaniom nieojebaniu nieojebany nieojebanych nieojebanym'
    || ' nieojebanymi niepizdowaci niepizdowata niepizdowate niepizdowatego'
    || ' niepizdowatej niepizdowatemu niepizdowato niepizdowatosc niepizdowatosci'
    || ' niepizdowatoscia niepizdowatosciach niepizdowatosciami niepizdowatosciom'
    || ' niepizdowaty niepizdowatych niepizdowatym niepizdowatymi niewybranzlowan'
    || ' niewybranzlowania niewybranzlowaniach niewybranzlowaniami'
    || ' niewybranzlowanie niewybranzlowaniem niewybranzlowaniom niewybranzlowaniu'
    || ' obesra obesrac obesracie obesraj obesraja obesrajcie obesrajmy obesral'
    || ' obesrala obesralaby obesralabym obesralabys obesralam obesralas obesralby'
    || ' obesralbym obesralbys obesralem obesrales obesrali obesraliby'
    || ' obesralibyscie obesralibysmy obesraliscie obesralismy obesralo obesraloby'
    || ' obesralobym obesralobys obesralom obesralos obesraly obesralyby'
    || ' obesralybyscie obesralybysmy obesralyscie obesralysmy obesram obesramy'
    || ' obesrano obesrasz obesrawszy obesrywa obesrywac obesrywacie obesrywaj'
    || ' obesrywaja obesrywajac obesrywajcie obesrywajmy obesrywal obesrywala'
    || ' obesrywalaby obesrywalabym obesrywalabys obesrywalam obesrywalas'
    || ' obesrywalby obesrywalbym obesrywalbys obesrywalem obesrywales obesrywali'
    || ' obesrywaliby obesrywalibyscie obesrywalibysmy obesrywaliscie obesrywalismy'
    || ' obesrywalo obesrywaloby obesrywalobym obesrywalobys obesrywalom'
    || ' obesrywalos obesrywaly obesrywalyby obesrywalybyscie obesrywalybysmy'
    || ' obesrywalyscie obesrywalysmy obesrywam obesrywamy obesrywano obesrywasz'
    || ' obsra obsrac obsracie obsraj obsraja obsrajcie obsrajmy obsral obsrala'
    || ' obsralaby obsralabym obsralabys obsralam obsralas obsralby obsralbym'
    || ' obsralbys obsralem obsrales obsrali obsraliby obsralibyscie obsralibysmy'
    || ' obsraliscie obsralismy obsralo obsraloby obsralobym obsralobys obsralom'
    || ' obsralos obsraly obsralyby obsralybyscie obsralybysmy obsralyscie'
    || ' obsralysmy obsram obsramy obsrano obsrasz obsrawszy obsrywa obsrywac'
    || ' obsrywacie obsrywaj obsrywaja obsrywajac obsrywajcie obsrywajmy obsrywal'
    || ' obsrywala obsrywalaby obsrywalabym obsrywalabys obsrywalam obsrywalas'
    || ' obsrywalby obsrywalbym obsrywalbys obsrywalem obsrywales obsrywali'
    || ' obsrywaliby obsrywalibyscie obsrywalibysmy obsrywaliscie obsrywalismy'
    || ' obsrywalo obsrywaloby obsrywalobym obsrywalobys obsrywalom obsrywalos'
    || ' obsrywaly obsrywalyby obsrywalybyscie obsrywalybysmy obsrywalyscie'
    || ' obsrywalysmy obsrywam obsrywamy obsrywano obsrywasz ochujal ochujala'
    || ' ochujalaby ochujalabym ochujalabys ochujalam ochujalas ochujalby'
    || ' ochujalbym ochujalbys ochujalem ochujales ochujalo ochujaloby ochujalobym'
    || ' ochujalobys ochujalom ochujalos ochujaly ochujalyby ochujalybyscie'
    || ' ochujalybysmy ochujalyscie ochujalysmy ochujano ochujawszy ochujec ochujej'
    || ' ochujeja ochujejcie ochujeje ochujejecie ochujejemy ochujejesz ochujejmy'
    || ' ochujeli ochujeliby ochujelibyscie ochujelibysmy ochujeliscie ochujelismy'
    || ' odjeb odjebac odjebal odjebala odjebalaby odjebalabym odjebalabys'
    || ' odjebalam odjebalas odjebalby odjebalbym odjebalbys odjebalem odjebales'
    || ' odjebali odjebaliby odjebalibyscie odjebalibysmy odjebaliscie odjebalismy'
    || ' odjebalo odjebaloby odjebalobym odjebalobys odjebalom odjebalos odjebaly'
    || ' odjebalyby odjebalybyscie odjebalybysmy odjebalyscie odjebalysmy odjebano'
    || ' odjebawszy odjebcie odjebia odjebie odjebiecie odjebiemy odjebiesz odjebmy'
    || ' odjebuj odjebuja odjebujac odjebujcie odjebuje odjebujecie odjebujemy'
    || ' odjebujesz odjebujmy odjebywac odjebywal odjebywala odjebywalaby'
    || ' odjebywalabym odjebywalabys odjebywalam odjebywalas odjebywalby'
    || ' odjebywalbym odjebywalbys odjebywalem odjebywales odjebywali odjebywaliby'
    || ' odjebywalibyscie odjebywalibysmy odjebywaliscie odjebywalismy odjebywalo'
    || ' odjebywaloby odjebywalobym odjebywalobys odjebywalom odjebywalos'
    || ' odjebywaly odjebywalyby odjebywalybyscie odjebywalybysmy odjebywalyscie'
    || ' odjebywalysmy odjebywano odpierdala odpierdalac odpierdalacie odpierdalaj'
    || ' odpierdalaja odpierdalajac odpierdalajcie odpierdalajmy odpierdalal'
    || ' odpierdalala odpierdalalaby odpierdalalabym odpierdalalabys odpierdalalam'
    || ' odpierdalalas odpierdalalby odpierdalalbym odpierdalalbys odpierdalalem'
    || ' odpierdalales odpierdalali odpierdalaliby odpierdalalibyscie'
    || ' odpierdalalibysmy odpierdalaliscie odpierdalalismy odpierdalalo'
    || ' odpierdalaloby odpierdalalobym odpierdalalobys odpierdalalom odpierdalalos'
    || ' odpierdalaly odpierdalalyby odpierdalalybyscie odpierdalalybysmy'
    || ' odpierdalalyscie odpierdalalysmy odpierdalam odpierdalamy odpierdalano'
    || ' odpierdalasz odpierdol odpierdola odpierdolcie odpierdole odpierdoli'
    || ' odpierdolic odpierdolicie odpierdolil odpierdolila odpierdolilaby'
    || ' odpierdolilabym odpierdolilabys odpierdolilam odpierdolilas odpierdolilby'
    || ' odpierdolilbym odpierdolilbys odpierdolilem odpierdoliles odpierdolili'
    || ' odpierdoliliby odpierdolilibyscie odpierdolilibysmy odpierdoliliscie'
    || ' odpierdolilismy odpierdolilo odpierdoliloby odpierdolilobym'
    || ' odpierdolilobys odpierdolilom odpierdolilos odpierdolily odpierdolilyby'
    || ' odpierdolilybyscie odpierdolilybysmy odpierdolilyscie odpierdolilysmy'
    || ' odpierdolimy odpierdolisz odpierdoliwszy odpierdolmy odpierdolono ojeb'
    || ' ojebac ojebal ojebala ojebalaby ojebalabym ojebalabys ojebalam ojebalas'
    || ' ojebalby ojebalbym ojebalbys ojebalem ojebales ojebali ojebaliby'
    || ' ojebalibyscie ojebalibysmy ojebaliscie ojebalismy ojebalo ojebaloby'
    || ' ojebalobym ojebalobys ojebalom ojebalos ojebaly ojebalyby ojebalybyscie'
    || ' ojebalybysmy ojebalyscie ojebalysmy ojeban ojebana ojebane ojebanego'
    || ' ojebanej ojebanemu ojebani ojebania ojebaniach ojebaniami ojebanie'
    || ' ojebaniem ojebaniom ojebaniu ojebano ojebany ojebanych ojebanym ojebanymi'
    || ' ojebawszy ojebcie ojebia ojebie ojebiecie ojebiemy ojebiesz ojebmy'
    || ' opierdala opierdalac opierdalacie opierdalaj opierdalaja opierdalajac'
    || ' opierdalajcie opierdalajmy opierdalal opierdalala opierdalalaby'
    || ' opierdalalabym opierdalalabys opierdalalam opierdalalas opierdalalby'
    || ' opierdalalbym opierdalalbys opierdalalem opierdalales opierdalali'
    || ' opierdalaliby opierdalalibyscie opierdalalibysmy opierdalaliscie'
    || ' opierdalalismy opierdalalo opierdalaloby opierdalalobym opierdalalobys'
    || ' opierdalalom opierdalalos opierdalaly opierdalalyby opierdalalybyscie'
    || ' opierdalalybysmy opierdalalyscie opierdalalysmy opierdalam opierdalamy'
    || ' opierdalano opierdalasz opierdol opierdola opierdolcie opierdole opierdoli'
    || ' opierdolic opierdolicie opierdolil opierdolila opierdolilaby'
    || ' opierdolilabym opierdolilabys opierdolilam opierdolilas opierdolilby'
    || ' opierdolilbym opierdolilbys opierdolilem opierdoliles opierdolili'
    || ' opierdoliliby opierdolilibyscie opierdolilibysmy opierdoliliscie'
    || ' opierdolilismy opierdolilo opierdoliloby opierdolilobym opierdolilobys'
    || ' opierdolilom opierdolilos opierdolily opierdolilyby opierdolilybyscie'
    || ' opierdolilybysmy opierdolilyscie opierdolilysmy opierdolimy opierdolisz'
    || ' opierdoliwszy opierdolmy opierdolono opierdziel opierdziela opierdzielac'
    || ' opierdzielacie opierdzielaj opierdzielaja opierdzielajac opierdzielajcie'
    || ' opierdzielajmy opierdzielal opierdzielala opierdzielalaby opierdzielalabym'
    || ' opierdzielalabys opierdzielalam opierdzielalas opierdzielalby'
    || ' opierdzielalbym opierdzielalbys opierdzielalem opierdzielales'
    || ' opierdzielali opierdzielaliby opierdzielalibyscie opierdzielalibysmy'
    || ' opierdzielaliscie opierdzielalismy opierdzielalo opierdzielaloby'
    || ' opierdzielalobym opierdzielalobys opierdzielalom opierdzielalos'
    || ' opierdzielaly opierdzielalyby opierdzielalybyscie opierdzielalybysmy'
    || ' opierdzielalyscie opierdzielalysmy opierdzielam opierdzielamy'
    || ' opierdzielano opierdzielasz opierdzielcie opierdziele opierdzieli'
    || ' opierdzielic opierdzielicie opierdzielil opierdzielila opierdzielilaby'
    || ' opierdzielilabym opierdzielilabys opierdzielilam opierdzielilas'
    || ' opierdzielilby opierdzielilbym opierdzielilbys opierdzielilem'
    || ' opierdzieliles opierdzielili opierdzieliliby opierdzielilibyscie'
    || ' opierdzielilibysmy opierdzieliliscie opierdzielilismy opierdzielilo'
    || ' opierdzieliloby opierdzielilobym opierdzielilobys opierdzielilom'
    || ' opierdzielilos opierdzielily opierdzielilyby opierdzielilybyscie'
    || ' opierdzielilybysmy opierdzielilyscie opierdzielilysmy opierdzielimy'
    || ' opierdzielisz opierdzieliwszy opierdzielmy opierdzielono osra osrac'
    || ' osracie osraj osraja osrajcie osrajmy osral osrala osralaby osralabym'
    || ' osralabys osralam osralas osralby osralbym osralbys osralem osrales osrali'
    || ' osraliby osralibyscie osralibysmy osraliscie osralismy osralo osraloby'
    || ' osralobym osralobys osralom osralos osraly osralyby osralybyscie'
    || ' osralybysmy osralyscie osralysmy osram osramy osrano osrasz osrawszy'
    || ' osrywa osrywac osrywacie osrywaj osrywaja osrywajac osrywajcie osrywajmy'
    || ' osrywal osrywala osrywalaby osrywalabym osrywalabys osrywalam osrywalas'
    || ' osrywalby osrywalbym osrywalbys osrywalem osrywales osrywali osrywaliby'
    || ' osrywalibyscie osrywalibysmy osrywaliscie osrywalismy osrywalo osrywaloby'
    || ' osrywalobym osrywalobys osrywalom osrywalos osrywaly osrywalyby'
    || ' osrywalybyscie osrywalybysmy osrywalyscie osrywalysmy osrywam osrywamy'
    || ' osrywano osrywasz pedal pedala pedalach pedalami pedale pedalem pedalom'
    || ' pedalow pedalowi pedalowie pedalstw pedalstwa pedalstwach pedalstwami'
    || ' pedalstwem pedalstwie pedalstwo pedalstwom pedalstwu pedaly pedzia'
    || ' pedziach pedziami pedzie pedziem pedzio pedziom pedziow pedziowi pedziowie'
    || ' pedziu picz picza piczach piczami piczce picze piczek piczka piczkach'
    || ' piczkami piczke piczki piczko piczkom piczo piczom piczy pierdas'
    || ' pierdascie pierdasi pierdasic pierdasicie pierdasil pierdasila'
    || ' pierdasilaby pierdasilabym pierdasilabys pierdasilam pierdasilas'
    || ' pierdasilby pierdasilbym pierdasilbys pierdasilem pierdasiles pierdasili'
    || ' pierdasiliby pierdasilibyscie pierdasilibysmy pierdasiliscie pierdasilismy'
    || ' pierdasilo pierdasiloby pierdasilobym pierdasilobys pierdasilom'
    || ' pierdasilos pierdasily pierdasilyby pierdasilybyscie pierdasilybysmy'
    || ' pierdasilyscie pierdasilysmy pierdasimy pierdasisz pierdasmy pierdasza'
    || ' pierdaszac pierdasze pierdaszono pierdna pierdnac pierdnal pierdnalby'
    || ' pierdnalbym pierdnalbys pierdnalem pierdnales pierdnawszy pierdne'
    || ' pierdnela pierdnelaby pierdnelabym pierdnelabys pierdnelam pierdnelas'
    || ' pierdneli pierdneliby pierdnelibyscie pierdnelibysmy pierdneliscie'
    || ' pierdnelismy pierdnelo pierdneloby pierdnelobym pierdnelobys pierdnelom'
    || ' pierdnelos pierdnely pierdnelyby pierdnelybyscie pierdnelybysmy'
    || ' pierdnelyscie pierdnelysmy pierdnie pierdniecie pierdniemy pierdniesz'
    || ' pierdnieto pierdnij pierdnijcie pierdnijmy pierdol pierdola pierdolac'
    || ' pierdolach pierdolami pierdolca pierdolcach pierdolcami pierdolce'
    || ' pierdolcem pierdolcie pierdolcom pierdolcow pierdolcowi pierdolcu pierdole'
    || ' pierdolec pierdolek pierdoli pierdolic pierdolicie pierdolil pierdolila'
    || ' pierdolilaby pierdolilabym pierdolilabys pierdolilam pierdolilas'
    || ' pierdolilby pierdolilbym pierdolilbys pierdolilem pierdoliles pierdolili'
    || ' pierdoliliby pierdolilibyscie pierdolilibysmy pierdoliliscie pierdolilismy'
    || ' pierdolilo pierdoliloby pierdolilobym pierdolilobys pierdolilom'
    || ' pierdolilos pierdolily pierdolilyby pierdolilybyscie pierdolilybysmy'
    || ' pierdolilyscie pierdolilysmy pierdolimy pierdolisz pierdolkach pierdolkami'
    || ' pierdolki pierdolkom pierdolmy pierdolna pierdolnac pierdolnal'
    || ' pierdolnalby pierdolnalbym pierdolnalbys pierdolnalem pierdolnales'
    || ' pierdolnawszy pierdolne pierdolnela pierdolnelaby pierdolnelabym'
    || ' pierdolnelabys pierdolnelam pierdolnelas pierdolneli pierdolneliby'
    || ' pierdolnelibyscie pierdolnelibysmy pierdolneliscie pierdolnelismy'
    || ' pierdolnelo pierdolneloby pierdolnelobym pierdolnelobys pierdolnelom'
    || ' pierdolnelos pierdolnely pierdolnelyby pierdolnelybyscie pierdolnelybysmy'
    || ' pierdolnelyscie pierdolnelysmy pierdolnie pierdolniecie pierdolniemy'
    || ' pierdolniesz pierdolnieto pierdolnij pierdolnijcie pierdolnijmy pierdolo'
    || ' pierdolom pierdolono pierdolow pierdolowie pierdoly pierdz pierdza'
    || ' pierdzac pierdzcie pierdze pierdzi pierdzial pierdziala pierdzialaby'
    || ' pierdzialabym pierdzialabys pierdzialam pierdzialas pierdzialby'
    || ' pierdzialbym pierdzialbys pierdzialem pierdziales pierdzialo pierdzialoby'
    || ' pierdzialobym pierdzialobys pierdzialom pierdzialos pierdzialy'
    || ' pierdzialyby pierdzialybyscie pierdzialybysmy pierdzialyscie pierdzialysmy'
    || ' pierdziano pierdzicie pierdziec pierdziel pierdziela pierdzielac'
    || ' pierdzielcie pierdziele pierdzieli pierdzieliby pierdzielibyscie'
    || ' pierdzielibysmy pierdzielic pierdzielicie pierdzielil pierdzielila'
    || ' pierdzielilaby pierdzielilabym pierdzielilabys pierdzielilam pierdzielilas'
    || ' pierdzielilby pierdzielilbym pierdzielilbys pierdzielilem pierdzieliles'
    || ' pierdzielili pierdzieliliby pierdzielilibyscie pierdzielilibysmy'
    || ' pierdzieliliscie pierdzielilismy pierdzielilo pierdzieliloby'
    || ' pierdzielilobym pierdzielilobys pierdzielilom pierdzielilos pierdzielily'
    || ' pierdzielilyby pierdzielilybyscie pierdzielilybysmy pierdzielilyscie'
    || ' pierdzielilysmy pierdzielimy pierdzieliscie pierdzielismy pierdzielisz'
    || ' pierdzielmy pierdzielono pierdzimy pierdzisz pierdzmy pisior pisiora'
    || ' pisiorach pisiorami pisiorem pisiorom pisiorow pisiorowi pisiory pisiorze'
    || ' pizd pizda pizdach pizdami pizde pizdo pizdom pizdowaci pizdowata'
    || ' pizdowate pizdowatego pizdowatej pizdowatemu pizdowato pizdowatosc'
    || ' pizdowatosci pizdowatoscia pizdowatosciach pizdowatosciami pizdowatosciom'
    || ' pizdowaty pizdowatych pizdowatym pizdowatymi pizdy pizdz pizdza pizdzac'
    || ' pizdzcie pizdze pizdzi pizdzic pizdzicie pizdzie pizdzij pizdzijcie'
    || ' pizdzijmy pizdzil pizdzila pizdzilaby pizdzilabym pizdzilabys pizdzilam'
    || ' pizdzilas pizdzilby pizdzilbym pizdzilbys pizdzilem pizdziles pizdzili'
    || ' pizdziliby pizdzilibyscie pizdzilibysmy pizdziliscie pizdzilismy pizdzilo'
    || ' pizdziloby pizdzilobym pizdzilobys pizdzilom pizdzilos pizdzily pizdzilyby'
    || ' pizdzilybyscie pizdzilybysmy pizdzilyscie pizdzilysmy pizdzimy pizdzisz'
    || ' pizdzmy pizdzono podesra podesrac podesracie podesraj podesraja'
    || ' podesrajcie podesrajmy podesral podesrala podesralaby podesralabym'
    || ' podesralabys podesralam podesralas podesralby podesralbym podesralbys'
    || ' podesralem podesrales podesrali podesraliby podesralibyscie podesralibysmy'
    || ' podesraliscie podesralismy podesralo podesraloby podesralobym podesralobys'
    || ' podesralom podesralos podesraly podesralyby podesralybyscie podesralybysmy'
    || ' podesralyscie podesralysmy podesram podesramy podesrano podesrasz'
    || ' podesrawszy podjeb podjebac podjebal podjebala podjebalaby podjebalabym'
    || ' podjebalabys podjebalam podjebalas podjebalby podjebalbym podjebalbys'
    || ' podjebalem podjebales podjebali podjebaliby podjebalibyscie podjebalibysmy'
    || ' podjebaliscie podjebalismy podjebalo podjebaloby podjebalobym podjebalobys'
    || ' podjebalom podjebalos podjebaly podjebalyby podjebalybyscie podjebalybysmy'
    || ' podjebalyscie podjebalysmy podjebano podjebawszy podjebcie podjebia'
    || ' podjebie podjebiecie podjebiemy podjebiesz podjebmy podjebuj podjebuja'
    || ' podjebujac podjebujcie podjebuje podjebujecie podjebujemy podjebujesz'
    || ' podjebujmy podjebywac podjebywal podjebywala podjebywalaby podjebywalabym'
    || ' podjebywalabys podjebywalam podjebywalas podjebywalby podjebywalbym'
    || ' podjebywalbys podjebywalem podjebywales podjebywali podjebywaliby'
    || ' podjebywalibyscie podjebywalibysmy podjebywaliscie podjebywalismy'
    || ' podjebywalo podjebywaloby podjebywalobym podjebywalobys podjebywalom'
    || ' podjebywalos podjebywaly podjebywalyby podjebywalybyscie podjebywalybysmy'
    || ' podjebywalyscie podjebywalysmy podjebywano podkurw podkurwcie podkurwi'
    || ' podkurwia podkurwiac podkurwiacie podkurwiaj podkurwiaja podkurwiajac'
    || ' podkurwiajcie podkurwiajmy podkurwial podkurwiala podkurwialaby'
    || ' podkurwialabym podkurwialabys podkurwialam podkurwialas podkurwialby'
    || ' podkurwialbym podkurwialbys podkurwialem podkurwiales podkurwiali'
    || ' podkurwialiby podkurwialibyscie podkurwialibysmy podkurwialiscie'
    || ' podkurwialismy podkurwialo podkurwialoby podkurwialobym podkurwialobys'
    || ' podkurwialom podkurwialos podkurwialy podkurwialyby podkurwialybyscie'
    || ' podkurwialybysmy podkurwialyscie podkurwialysmy podkurwiam podkurwiamy'
    || ' podkurwiano podkurwiasz podkurwic podkurwicie podkurwie podkurwij'
    || ' podkurwijcie podkurwijmy podkurwil podkurwila podkurwilaby podkurwilabym'
    || ' podkurwilabys podkurwilam podkurwilas podkurwilby podkurwilbym'
    || ' podkurwilbys podkurwilem podkurwiles podkurwili podkurwiliby'
    || ' podkurwilibyscie podkurwilibysmy podkurwiliscie podkurwilismy podkurwilo'
    || ' podkurwiloby podkurwilobym podkurwilobys podkurwilom podkurwilos'
    || ' podkurwily podkurwilyby podkurwilybyscie podkurwilybysmy podkurwilyscie'
    || ' podkurwilysmy podkurwimy podkurwiono podkurwisz podkurwiwszy podkurwmy'
    || ' podpierdala podpierdalac podpierdalacie podpierdalaj podpierdalaja'
    || ' podpierdalajac podpierdalajcie podpierdalajmy podpierdalal podpierdalala'
    || ' podpierdalalaby podpierdalalabym podpierdalalabys podpierdalalam'
    || ' podpierdalalas podpierdalalby podpierdalalbym podpierdalalbys'
    || ' podpierdalalem podpierdalales podpierdalali podpierdalaliby'
    || ' podpierdalalibyscie podpierdalalibysmy podpierdalaliscie podpierdalalismy'
    || ' podpierdalalo podpierdalaloby podpierdalalobym podpierdalalobys'
    || ' podpierdalalom podpierdalalos podpierdalaly podpierdalalyby'
    || ' podpierdalalybyscie podpierdalalybysmy podpierdalalyscie podpierdalalysmy'
    || ' podpierdalam podpierdalamy podpierdalano podpierdalasz podpierdol'
    || ' podpierdola podpierdolcie podpierdole podpierdoli podpierdolic'
    || ' podpierdolicie podpierdolil podpierdolila podpierdolilaby podpierdolilabym'
    || ' podpierdolilabys podpierdolilam podpierdolilas podpierdolilby'
    || ' podpierdolilbym podpierdolilbys podpierdolilem podpierdoliles'
    || ' podpierdolili podpierdoliliby podpierdolilibyscie podpierdolilibysmy'
    || ' podpierdoliliscie podpierdolilismy podpierdolilo podpierdoliloby'
    || ' podpierdolilobym podpierdolilobys podpierdolilom podpierdolilos'
    || ' podpierdolily podpierdolilyby podpierdolilybyscie podpierdolilybysmy'
    || ' podpierdolilyscie podpierdolilysmy podpierdolimy podpierdolisz'
    || ' podpierdoliwszy podpierdolmy podpierdolono podsrywa podsrywac podsrywacie'
    || ' podsrywaj podsrywaja podsrywajac podsrywajcie podsrywajmy podsrywal'
    || ' podsrywala podsrywalaby podsrywalabym podsrywalabys podsrywalam'
    || ' podsrywalas podsrywalby podsrywalbym podsrywalbys podsrywalem podsrywales'
    || ' podsrywali podsrywaliby podsrywalibyscie podsrywalibysmy podsrywaliscie'
    || ' podsrywalismy podsrywalo podsrywaloby podsrywalobym podsrywalobys'
    || ' podsrywalom podsrywalos podsrywaly podsrywalyby podsrywalybyscie'
    || ' podsrywalybysmy podsrywalyscie podsrywalysmy podsrywam podsrywamy'
    || ' podsrywano podsrywasz pojeb pojeba pojebac pojebach pojebal pojebala'
    || ' pojebalaby pojebalabym pojebalabys pojebalam pojebalas pojebalby'
    || ' pojebalbym pojebalbys pojebalem pojebales pojebali pojebaliby'
    || ' pojebalibyscie pojebalibysmy pojebaliscie pojebalismy pojebalo pojebaloby'
    || ' pojebalobym pojebalobys pojebalom pojebalos pojebaly pojebalyby'
    || ' pojebalybyscie pojebalybysmy pojebalyscie pojebalysmy pojebami pojebanca'
    || ' pojebancach pojebancami pojebance pojebancem pojebancom pojebancow'
    || ' pojebancowi pojebancu pojebancy pojebaniec pojebano pojebawszy pojebcie'
    || ' pojebem pojebia pojebie pojebiecie pojebiemy pojebiesz pojebmy pojebom'
    || ' pojebow pojebowi pojebowie pojeby poldupek poldupka poldupkach poldupkami'
    || ' poldupki poldupkiem poldupkom poldupkow poldupkowi poldupku popierdas'
    || ' popierdascie popierdasi popierdasic popierdasicie popierdasil popierdasila'
    || ' popierdasilaby popierdasilabym popierdasilabys popierdasilam popierdasilas'
    || ' popierdasilby popierdasilbym popierdasilbys popierdasilem popierdasiles'
    || ' popierdasili popierdasiliby popierdasilibyscie popierdasilibysmy'
    || ' popierdasiliscie popierdasilismy popierdasilo popierdasiloby'
    || ' popierdasilobym popierdasilobys popierdasilom popierdasilos popierdasily'
    || ' popierdasilyby popierdasilybyscie popierdasilybysmy popierdasilyscie'
    || ' popierdasilysmy popierdasimy popierdasisz popierdasiwszy popierdasmy'
    || ' popierdasza popierdasze popierdaszono popierdol popierdola popierdolcie'
    || ' popierdole popierdolenca popierdolencach popierdolencami popierdolence'
    || ' popierdolencem popierdolencom popierdolencow popierdolencowi popierdolencu'
    || ' popierdolency popierdolencze popierdoleniec popierdoli popierdolic'
    || ' popierdolicie popierdolil popierdolila popierdolilaby popierdolilabym'
    || ' popierdolilabys popierdolilam popierdolilas popierdolilby popierdolilbym'
    || ' popierdolilbys popierdolilem popierdoliles popierdolili popierdoliliby'
    || ' popierdolilibyscie popierdolilibysmy popierdoliliscie popierdolilismy'
    || ' popierdolilo popierdoliloby popierdolilobym popierdolilobys popierdolilom'
    || ' popierdolilos popierdolily popierdolilyby popierdolilybyscie'
    || ' popierdolilybysmy popierdolilyscie popierdolilysmy popierdolimy'
    || ' popierdolisz popierdoliwszy popierdolmy popierdolono popierduj popierduja'
    || ' popierdujac popierdujcie popierduje popierdujecie popierdujemy'
    || ' popierdujesz popierdujmy popierdywac popierdywal popierdywala'
    || ' popierdywalaby popierdywalabym popierdywalabys popierdywalam popierdywalas'
    || ' popierdywalby popierdywalbym popierdywalbys popierdywalem popierdywales'
    || ' popierdywali popierdywaliby popierdywalibyscie popierdywalibysmy'
    || ' popierdywaliscie popierdywalismy popierdywalo popierdywaloby'
    || ' popierdywalobym popierdywalobys popierdywalom popierdywalos popierdywaly'
    || ' popierdywalyby popierdywalybyscie popierdywalybysmy popierdywalyscie'
    || ' popierdywalysmy popierdywano porozpierdala porozpierdalac porozpierdalacie'
    || ' porozpierdalaj porozpierdalaja porozpierdalajcie porozpierdalajmy'
    || ' porozpierdalal porozpierdalala porozpierdalalaby porozpierdalalabym'
    || ' porozpierdalalabys porozpierdalalam porozpierdalalas porozpierdalalby'
    || ' porozpierdalalbym porozpierdalalbys porozpierdalalem porozpierdalales'
    || ' porozpierdalali porozpierdalaliby porozpierdalalibyscie'
    || ' porozpierdalalibysmy porozpierdalaliscie porozpierdalalismy'
    || ' porozpierdalalo porozpierdalaloby porozpierdalalobym porozpierdalalobys'
    || ' porozpierdalalom porozpierdalalos porozpierdalaly porozpierdalalyby'
    || ' porozpierdalalybyscie porozpierdalalybysmy porozpierdalalyscie'
    || ' porozpierdalalysmy porozpierdalam porozpierdalamy porozpierdalano'
    || ' porozpierdalasz porozpierdalawszy porucha poruchac poruchacie poruchaj'
    || ' poruchaja poruchajcie poruchajmy poruchal poruchala poruchalaby'
    || ' poruchalabym poruchalabys poruchalam poruchalas poruchalby poruchalbym'
    || ' poruchalbys poruchalem poruchales poruchali poruchaliby poruchalibyscie'
    || ' poruchalibysmy poruchaliscie poruchalismy poruchalo poruchaloby'
    || ' poruchalobym poruchalobys poruchalom poruchalos poruchaly poruchalyby'
    || ' poruchalybyscie poruchalybysmy poruchalyscie poruchalysmy porucham'
    || ' poruchamy poruchano poruchasz poruchawszy poryp porypac porypal porypala'
    || ' porypalaby porypalabym porypalabys porypalam porypalas porypalby'
    || ' porypalbym porypalbys porypalem porypales porypali porypaliby'
    || ' porypalibyscie porypalibysmy porypaliscie porypalismy porypalo porypaloby'
    || ' porypalobym porypalobys porypalom porypalos porypaly porypalyby'
    || ' porypalybyscie porypalybysmy porypalyscie porypalysmy porypano porypawszy'
    || ' porypcie porypia porypie porypiecie porypiemy porypiesz porypmy posra'
    || ' posrac posracie posraj posraja posrajcie posrajmy posral posrala posralaby'
    || ' posralabym posralabys posralam posralas posralby posralbym posralbys'
    || ' posralem posrales posrali posraliby posralibyscie posralibysmy posraliscie'
    || ' posralismy posralo posraloby posralobym posralobys posralom posralos'
    || ' posraly posralyby posralybyscie posralybysmy posralyscie posralysmy posram'
    || ' posramy posrano posrasz posrawszy posrywa posrywac posrywacie posrywaj'
    || ' posrywaja posrywajac posrywajcie posrywajmy posrywal posrywala posrywalaby'
    || ' posrywalabym posrywalabys posrywalam posrywalas posrywalby posrywalbym'
    || ' posrywalbys posrywalem posrywales posrywali posrywaliby posrywalibyscie'
    || ' posrywalibysmy posrywaliscie posrywalismy posrywalo posrywaloby'
    || ' posrywalobym posrywalobys posrywalom posrywalos posrywaly posrywalyby'
    || ' posrywalybyscie posrywalybysmy posrywalyscie posrywalysmy posrywam'
    || ' posrywamy posrywano posrywasz przejeb przejebac przejebal przejebala'
    || ' przejebalaby przejebalabym przejebalabys przejebalam przejebalas'
    || ' przejebalby przejebalbym przejebalbys przejebalem przejebales przejebali'
    || ' przejebaliby przejebalibyscie przejebalibysmy przejebaliscie przejebalismy'
    || ' przejebalo przejebaloby przejebalobym przejebalobys przejebalom'
    || ' przejebalos przejebaly przejebalyby przejebalybyscie przejebalybysmy'
    || ' przejebalyscie przejebalysmy przejebano przejebawszy przejebcie przejebia'
    || ' przejebie przejebiecie przejebiemy przejebiesz przejebmy przejebuj'
    || ' przejebuja przejebujac przejebujcie przejebuje przejebujecie przejebujemy'
    || ' przejebujesz przejebujmy przejebywac przejebywal przejebywala'
    || ' przejebywalaby przejebywalabym przejebywalabys przejebywalam przejebywalas'
    || ' przejebywalby przejebywalbym przejebywalbys przejebywalem przejebywales'
    || ' przejebywali przejebywaliby przejebywalibyscie przejebywalibysmy'
    || ' przejebywaliscie przejebywalismy przejebywalo przejebywaloby'
    || ' przejebywalobym przejebywalobys przejebywalom przejebywalos przejebywaly'
    || ' przejebywalyby przejebywalybyscie przejebywalybysmy przejebywalyscie'
    || ' przejebywalysmy przejebywano przesra przesrac przesracie przesraj'
    || ' przesraja przesrajcie przesrajmy przesral przesrala przesralaby'
    || ' przesralabym przesralabys przesralam przesralas przesralby przesralbym'
    || ' przesralbys przesralem przesrales przesrali przesraliby przesralibyscie'
    || ' przesralibysmy przesraliscie przesralismy przesralo przesraloby'
    || ' przesralobym przesralobys przesralom przesralos przesraly przesralyby'
    || ' przesralybyscie przesralybysmy przesralyscie przesralysmy przesram'
    || ' przesramy przesrano przesrasz przesrawszy przesrywa przesrywac'
    || ' przesrywacie przesrywaj przesrywaja przesrywajac przesrywajcie'
    || ' przesrywajmy przesrywal przesrywala przesrywalaby przesrywalabym'
    || ' przesrywalabys przesrywalam przesrywalas przesrywalby przesrywalbym'
    || ' przesrywalbys przesrywalem przesrywales przesrywali przesrywaliby'
    || ' przesrywalibyscie przesrywalibysmy przesrywaliscie przesrywalismy'
    || ' przesrywalo przesrywaloby przesrywalobym przesrywalobys przesrywalom'
    || ' przesrywalos przesrywaly przesrywalyby przesrywalybyscie przesrywalybysmy'
    || ' przesrywalyscie przesrywalysmy przesrywam przesrywamy przesrywano'
    || ' przesrywasz przydupas przydupasa przydupasach przydupasami przydupasem'
    || ' przydupasi przydupasie przydupasom przydupasow przydupasowi przydupasy'
    || ' przyjeb przyjebac przyjebal przyjebala przyjebalaby przyjebalabym'
    || ' przyjebalabys przyjebalam przyjebalas przyjebalby przyjebalbym'
    || ' przyjebalbys przyjebalem przyjebales przyjebali przyjebaliby'
    || ' przyjebalibyscie przyjebalibysmy przyjebaliscie przyjebalismy przyjebalo'
    || ' przyjebaloby przyjebalobym przyjebalobys przyjebalom przyjebalos'
    || ' przyjebaly przyjebalyby przyjebalybyscie przyjebalybysmy przyjebalyscie'
    || ' przyjebalysmy przyjebano przyjebawszy przyjebcie przyjebia przyjebie'
    || ' przyjebiecie przyjebiemy przyjebiesz przyjebmy przyjebuj przyjebuja'
    || ' przyjebujac przyjebujcie przyjebuje przyjebujecie przyjebujemy'
    || ' przyjebujesz przyjebujmy przyjebywac przyjebywal przyjebywala'
    || ' przyjebywalaby przyjebywalabym przyjebywalabys przyjebywalam przyjebywalas'
    || ' przyjebywalby przyjebywalbym przyjebywalbys przyjebywalem przyjebywales'
    || ' przyjebywali przyjebywaliby przyjebywalibyscie przyjebywalibysmy'
    || ' przyjebywaliscie przyjebywalismy przyjebywalo przyjebywaloby'
    || ' przyjebywalobym przyjebywalobys przyjebywalom przyjebywalos przyjebywaly'
    || ' przyjebywalyby przyjebywalybyscie przyjebywalybysmy przyjebywalyscie'
    || ' przyjebywalysmy przyjebywano przypieprz przypieprza przypieprzac'
    || ' przypieprzacie przypieprzaj przypieprzaja przypieprzajac przypieprzajcie'
    || ' przypieprzajmy przypieprzal przypieprzala przypieprzalaby przypieprzalabym'
    || ' przypieprzalabys przypieprzalam przypieprzalas przypieprzalby'
    || ' przypieprzalbym przypieprzalbys przypieprzalem przypieprzales'
    || ' przypieprzali przypieprzaliby przypieprzalibyscie przypieprzalibysmy'
    || ' przypieprzaliscie przypieprzalismy przypieprzalo przypieprzaloby'
    || ' przypieprzalobym przypieprzalobys przypieprzalom przypieprzalos'
    || ' przypieprzaly przypieprzalyby przypieprzalybyscie przypieprzalybysmy'
    || ' przypieprzalyscie przypieprzalysmy przypieprzam przypieprzamy'
    || ' przypieprzano przypieprzasz przypieprzcie przypieprze przypieprzmy'
    || ' przypieprzono przypieprzy przypieprzyc przypieprzycie przypieprzyl'
    || ' przypieprzyla przypieprzylaby przypieprzylabym przypieprzylabys'
    || ' przypieprzylam przypieprzylas przypieprzylby przypieprzylbym'
    || ' przypieprzylbys przypieprzylem przypieprzyles przypieprzyli'
    || ' przypieprzyliby przypieprzylibyscie przypieprzylibysmy przypieprzyliscie'
    || ' przypieprzylismy przypieprzylo przypieprzyloby przypieprzylobym'
    || ' przypieprzylobys przypieprzylom przypieprzylos przypieprzyly'
    || ' przypieprzylyby przypieprzylybyscie przypieprzylybysmy przypieprzylyscie'
    || ' przypieprzylysmy przypieprzymy przypieprzysz przypieprzywszy przypierdala'
    || ' przypierdalac przypierdalacie przypierdalaj przypierdalaja przypierdalajac'
    || ' przypierdalajcie przypierdalajmy przypierdalal przypierdalala'
    || ' przypierdalalaby przypierdalalabym przypierdalalabys przypierdalalam'
    || ' przypierdalalas przypierdalalby przypierdalalbym przypierdalalbys'
    || ' przypierdalalem przypierdalales przypierdalali przypierdalaliby'
    || ' przypierdalalibyscie przypierdalalibysmy przypierdalaliscie'
    || ' przypierdalalismy przypierdalalo przypierdalaloby przypierdalalobym'
    || ' przypierdalalobys przypierdalalom przypierdalalos przypierdalaly'
    || ' przypierdalalyby przypierdalalybyscie przypierdalalybysmy'
    || ' przypierdalalyscie przypierdalalysmy przypierdalam przypierdalamy'
    || ' przypierdalano przypierdalasz przypierdol przypierdola przypierdolcie'
    || ' przypierdole przypierdoli przypierdolic przypierdolicie przypierdolil'
    || ' przypierdolila przypierdolilaby przypierdolilabym przypierdolilabys'
    || ' przypierdolilam przypierdolilas przypierdolilby przypierdolilbym'
    || ' przypierdolilbys przypierdolilem przypierdoliles przypierdolili'
    || ' przypierdoliliby przypierdolilibyscie przypierdolilibysmy'
    || ' przypierdoliliscie przypierdolilismy przypierdolilo przypierdoliloby'
    || ' przypierdolilobym przypierdolilobys przypierdolilom przypierdolilos'
    || ' przypierdolily przypierdolilyby przypierdolilybyscie przypierdolilybysmy'
    || ' przypierdolilyscie przypierdolilysmy przypierdolimy przypierdolisz'
    || ' przypierdoliwszy przypierdolmy przypierdolono przypierdziela'
    || ' przypierdzielac przypierdzielacie przypierdzielaj przypierdzielaja'
    || ' przypierdzielajac przypierdzielajcie przypierdzielajmy przypierdzielal'
    || ' przypierdzielala przypierdzielalaby przypierdzielalabym'
    || ' przypierdzielalabys przypierdzielalam przypierdzielalas przypierdzielalby'
    || ' przypierdzielalbym przypierdzielalbys przypierdzielalem przypierdzielales'
    || ' przypierdzielali przypierdzielaliby przypierdzielalibyscie'
    || ' przypierdzielalibysmy przypierdzielaliscie przypierdzielalismy'
    || ' przypierdzielalo przypierdzielaloby przypierdzielalobym'
    || ' przypierdzielalobys przypierdzielalom przypierdzielalos przypierdzielaly'
    || ' przypierdzielalyby przypierdzielalybyscie przypierdzielalybysmy'
    || ' przypierdzielalyscie przypierdzielalysmy przypierdzielam przypierdzielamy'
    || ' przypierdzielano przypierdzielasz przysra przysrac przysracie przysraj'
    || ' przysraja przysrajcie przysrajmy przysral przysrala przysralaby'
    || ' przysralabym przysralabys przysralam przysralas przysralby przysralbym'
    || ' przysralbys przysralem przysrales przysrali przysraliby przysralibyscie'
    || ' przysralibysmy przysraliscie przysralismy przysralo przysraloby'
    || ' przysralobym przysralobys przysralom przysralos przysraly przysralyby'
    || ' przysralybyscie przysralybysmy przysralyscie przysralysmy przysram'
    || ' przysramy przysrano przysrasz przysrawszy przysrywa przysrywac'
    || ' przysrywacie przysrywaj przysrywaja przysrywajac przysrywajcie'
    || ' przysrywajmy przysrywal przysrywala przysrywalaby przysrywalabym'
    || ' przysrywalabys przysrywalam przysrywalas przysrywalby przysrywalbym'
    || ' przysrywalbys przysrywalem przysrywales przysrywali przysrywaliby'
    || ' przysrywalibyscie przysrywalibysmy przysrywaliscie przysrywalismy'
    || ' przysrywalo przysrywaloby przysrywalobym przysrywalobys przysrywalom'
    || ' przysrywalos przysrywaly przysrywalyby przysrywalybyscie przysrywalybysmy'
    || ' przysrywalyscie przysrywalysmy przysrywam przysrywamy przysrywano'
    || ' przysrywasz rozjeb rozjebac rozjebal rozjebala rozjebalaby rozjebalabym'
    || ' rozjebalabys rozjebalam rozjebalas rozjebalby rozjebalbym rozjebalbys'
    || ' rozjebalem rozjebales rozjebali rozjebaliby rozjebalibyscie rozjebalibysmy'
    || ' rozjebaliscie rozjebalismy rozjebalo rozjebaloby rozjebalobym rozjebalobys'
    || ' rozjebalom rozjebalos rozjebaly rozjebalyby rozjebalybyscie rozjebalybysmy'
    || ' rozjebalyscie rozjebalysmy rozjebano rozjebawszy rozjebcie rozjebia'
    || ' rozjebie rozjebiecie rozjebiemy rozjebiesz rozjebmy rozjebuj rozjebuja'
    || ' rozjebujac rozjebujcie rozjebuje rozjebujecie rozjebujemy rozjebujesz'
    || ' rozjebujmy rozjebywac rozjebywal rozjebywala rozjebywalaby rozjebywalabym'
    || ' rozjebywalabys rozjebywalam rozjebywalas rozjebywalby rozjebywalbym'
    || ' rozjebywalbys rozjebywalem rozjebywales rozjebywali rozjebywaliby'
    || ' rozjebywalibyscie rozjebywalibysmy rozjebywaliscie rozjebywalismy'
    || ' rozjebywalo rozjebywaloby rozjebywalobym rozjebywalobys rozjebywalom'
    || ' rozjebywalos rozjebywaly rozjebywalyby rozjebywalybyscie rozjebywalybysmy'
    || ' rozjebywalyscie rozjebywalysmy rozjebywano rozpierdala rozpierdalac'
    || ' rozpierdalacie rozpierdalaj rozpierdalaja rozpierdalajac rozpierdalajcie'
    || ' rozpierdalajmy rozpierdalal rozpierdalala rozpierdalalaby rozpierdalalabym'
    || ' rozpierdalalabys rozpierdalalam rozpierdalalas rozpierdalalby'
    || ' rozpierdalalbym rozpierdalalbys rozpierdalalem rozpierdalales'
    || ' rozpierdalali rozpierdalaliby rozpierdalalibyscie rozpierdalalibysmy'
    || ' rozpierdalaliscie rozpierdalalismy rozpierdalalo rozpierdalaloby'
    || ' rozpierdalalobym rozpierdalalobys rozpierdalalom rozpierdalalos'
    || ' rozpierdalaly rozpierdalalyby rozpierdalalybyscie rozpierdalalybysmy'
    || ' rozpierdalalyscie rozpierdalalysmy rozpierdalam rozpierdalamy'
    || ' rozpierdalano rozpierdalasz rozpierdol rozpierdola rozpierdolcie'
    || ' rozpierdole rozpierdoli rozpierdolic rozpierdolicie rozpierdolil'
    || ' rozpierdolila rozpierdolilaby rozpierdolilabym rozpierdolilabys'
    || ' rozpierdolilam rozpierdolilas rozpierdolilby rozpierdolilbym'
    || ' rozpierdolilbys rozpierdolilem rozpierdoliles rozpierdolili'
    || ' rozpierdoliliby rozpierdolilibyscie rozpierdolilibysmy rozpierdoliliscie'
    || ' rozpierdolilismy rozpierdolilo rozpierdoliloby rozpierdolilobym'
    || ' rozpierdolilobys rozpierdolilom rozpierdolilos rozpierdolily'
    || ' rozpierdolilyby rozpierdolilybyscie rozpierdolilybysmy rozpierdolilyscie'
    || ' rozpierdolilysmy rozpierdolimy rozpierdolisz rozpierdoliwszy rozpierdolmy'
    || ' rozpierdolono rozpizdz rozpizdza rozpizdzcie rozpizdze rozpizdzi'
    || ' rozpizdzic rozpizdzicie rozpizdzij rozpizdzijcie rozpizdzijmy rozpizdzil'
    || ' rozpizdzila rozpizdzilaby rozpizdzilabym rozpizdzilabys rozpizdzilam'
    || ' rozpizdzilas rozpizdzilby rozpizdzilbym rozpizdzilbys rozpizdzilem'
    || ' rozpizdziles rozpizdzili rozpizdziliby rozpizdzilibyscie rozpizdzilibysmy'
    || ' rozpizdziliscie rozpizdzilismy rozpizdzilo rozpizdziloby rozpizdzilobym'
    || ' rozpizdzilobys rozpizdzilom rozpizdzilos rozpizdzily rozpizdzilyby'
    || ' rozpizdzilybyscie rozpizdzilybysmy rozpizdzilyscie rozpizdzilysmy'
    || ' rozpizdzimy rozpizdzisz rozpizdziwszy rozpizdzmy rozpizdzono rucha ruchac'
    || ' ruchacie ruchaj ruchaja ruchajac ruchajcie ruchajmy ruchal ruchala'
    || ' ruchalaby ruchalabym ruchalabys ruchalam ruchalas ruchalby ruchalbym'
    || ' ruchalbys ruchalem ruchales ruchali ruchaliby ruchalibyscie ruchalibysmy'
    || ' ruchaliscie ruchalismy ruchalo ruchaloby ruchalobym ruchalobys ruchalom'
    || ' ruchalos ruchaly ruchalyby ruchalybyscie ruchalybysmy ruchalyscie'
    || ' ruchalysmy rucham ruchamy ruchano ruchasz ruchawic ruchawica ruchawicach'
    || ' ruchawicami ruchawice ruchawico ruchawicom ruchawicy rzygach rzygami rzygi'
    || ' rzygom rzygow skurw skurwcie skurwi skurwia skurwic skurwicie skurwie'
    || ' skurwij skurwijcie skurwijmy skurwil skurwila skurwilaby skurwilabym'
    || ' skurwilabys skurwilam skurwilas skurwilby skurwilbym skurwilbys skurwilem'
    || ' skurwiles skurwili skurwiliby skurwilibyscie skurwilibysmy skurwiliscie'
    || ' skurwilismy skurwilo skurwiloby skurwilobym skurwilobys skurwilom'
    || ' skurwilos skurwily skurwilyby skurwilybyscie skurwilybysmy skurwilyscie'
    || ' skurwilysmy skurwimy skurwiono skurwisz skurwiwszy skurwmy skurwysyn'
    || ' skurwysyna skurwysynach skurwysynami skurwysynem skurwysyni skurwysynie'
    || ' skurwysynom skurwysynow skurwysynowac skurwysynowal skurwysynowala'
    || ' skurwysynowalaby skurwysynowalabym skurwysynowalabys skurwysynowalam'
    || ' skurwysynowalas skurwysynowalby skurwysynowalbym skurwysynowalbys'
    || ' skurwysynowalem skurwysynowales skurwysynowali skurwysynowaliby'
    || ' skurwysynowalibyscie skurwysynowalibysmy skurwysynowaliscie'
    || ' skurwysynowalismy skurwysynowalo skurwysynowaloby skurwysynowalobym'
    || ' skurwysynowalobys skurwysynowalom skurwysynowalos skurwysynowaly'
    || ' skurwysynowalyby skurwysynowalybyscie skurwysynowalybysmy'
    || ' skurwysynowalyscie skurwysynowalysmy skurwysynowano skurwysynowi'
    || ' skurwysynowie skurwysynu skurwysynuj skurwysynuja skurwysynujac'
    || ' skurwysynujcie skurwysynuje skurwysynujecie skurwysynujemy skurwysynujesz'
    || ' skurwysynujmy skurwysyny spierdala spierdalac spierdalacie spierdalaj'
    || ' spierdalaja spierdalajac spierdalajcie spierdalajmy spierdalal spierdalala'
    || ' spierdalalaby spierdalalabym spierdalalabys spierdalalam spierdalalas'
    || ' spierdalalby spierdalalbym spierdalalbys spierdalalem spierdalales'
    || ' spierdalali spierdalaliby spierdalalibyscie spierdalalibysmy'
    || ' spierdalaliscie spierdalalismy spierdalalo spierdalaloby spierdalalobym'
    || ' spierdalalobys spierdalalom spierdalalos spierdalaly spierdalalyby'
    || ' spierdalalybyscie spierdalalybysmy spierdalalyscie spierdalalysmy'
    || ' spierdalam spierdalamy spierdalano spierdalasz spierdas spierdascie'
    || ' spierdasi spierdasic spierdasicie spierdasil spierdasila spierdasilaby'
    || ' spierdasilabym spierdasilabys spierdasilam spierdasilas spierdasilby'
    || ' spierdasilbym spierdasilbys spierdasilem spierdasiles spierdasili'
    || ' spierdasiliby spierdasilibyscie spierdasilibysmy spierdasiliscie'
    || ' spierdasilismy spierdasilo spierdasiloby spierdasilobym spierdasilobys'
    || ' spierdasilom spierdasilos spierdasily spierdasilyby spierdasilybyscie'
    || ' spierdasilybysmy spierdasilyscie spierdasilysmy spierdasimy spierdasisz'
    || ' spierdasiwszy spierdasmy spierdasza spierdaszac spierdaszacie spierdaszaj'
    || ' spierdaszaja spierdaszajac spierdaszajcie spierdaszajmy spierdaszal'
    || ' spierdaszala spierdaszalaby spierdaszalabym spierdaszalabys spierdaszalam'
    || ' spierdaszalas spierdaszalby spierdaszalbym spierdaszalbys spierdaszalem'
    || ' spierdaszales spierdaszali spierdaszaliby spierdaszalibyscie'
    || ' spierdaszalibysmy spierdaszaliscie spierdaszalismy spierdaszalo'
    || ' spierdaszaloby spierdaszalobym spierdaszalobys spierdaszalom spierdaszalos'
    || ' spierdaszaly spierdaszalyby spierdaszalybyscie spierdaszalybysmy'
    || ' spierdaszalyscie spierdaszalysmy spierdaszam spierdaszamy spierdaszano'
    || ' spierdaszasz spierdasze spierdaszono spierdol spierdola spierdolcie'
    || ' spierdole spierdoli spierdolic spierdolicie spierdolil spierdolila'
    || ' spierdolilaby spierdolilabym spierdolilabys spierdolilam spierdolilas'
    || ' spierdolilby spierdolilbym spierdolilbys spierdolilem spierdoliles'
    || ' spierdolili spierdoliliby spierdolilibyscie spierdolilibysmy'
    || ' spierdoliliscie spierdolilismy spierdolilo spierdoliloby spierdolilobym'
    || ' spierdolilobys spierdolilom spierdolilos spierdolily spierdolilyby'
    || ' spierdolilybyscie spierdolilybysmy spierdolilyscie spierdolilysmy'
    || ' spierdolimy spierdolisz spierdoliwszy spierdolmy spierdolono spierdziela'
    || ' spierdzielac spierdzielacie spierdzielaj spierdzielaja spierdzielajac'
    || ' spierdzielajcie spierdzielajmy spierdzielal spierdzielala spierdzielalaby'
    || ' spierdzielalabym spierdzielalabys spierdzielalam spierdzielalas'
    || ' spierdzielalby spierdzielalbym spierdzielalbys spierdzielalem'
    || ' spierdzielales spierdzielali spierdzielaliby spierdzielalibyscie'
    || ' spierdzielalibysmy spierdzielaliscie spierdzielalismy spierdzielalo'
    || ' spierdzielaloby spierdzielalobym spierdzielalobys spierdzielalom'
    || ' spierdzielalos spierdzielaly spierdzielalyby spierdzielalybyscie'
    || ' spierdzielalybysmy spierdzielalyscie spierdzielalysmy spierdzielam'
    || ' spierdzielamy spierdzielano spierdzielasz sra srac srace sracie sracz'
    || ' sracza sraczach sraczami sraczce sracze sraczek sraczem sraczka sraczkach'
    || ' sraczkami sraczke sraczki sraczko sraczkom sraczom sraczow sraczowi sraczu'
    || ' sraczy sraj sraja srajac srajcie srajmy srak sraka srakach srakami srake'
    || ' sraki srako srakom sral srala sralaby sralabym sralabys sralam sralas'
    || ' sralby sralbym sralbys sralem srales srali sraliby sralibyscie sralibysmy'
    || ' sraliscie sralismy sralo sraloby sralobym sralobys sralom sralos sraluch'
    || ' sralucha sraluchach sraluchami sraluchem sraluchom sraluchow sraluchowi'
    || ' sraluchowie sraluchu sraluchy sraly sralyby sralybyscie sralybysmy'
    || ' sralyscie sralysmy sram sramy srano srasz syf syfa syfach syfami syfem'
    || ' syfie syfom syfow syfowi syfu syfy szczochach szczochami szczochom'
    || ' szczochow szczochy ujeb ujebac ujebal ujebala ujebalaby ujebalabym'
    || ' ujebalabys ujebalam ujebalas ujebalby ujebalbym ujebalbys ujebalem'
    || ' ujebales ujebali ujebaliby ujebalibyscie ujebalibysmy ujebaliscie'
    || ' ujebalismy ujebalo ujebaloby ujebalobym ujebalobys ujebalom ujebalos'
    || ' ujebaly ujebalyby ujebalybyscie ujebalybysmy ujebalyscie ujebalysmy'
    || ' ujebano ujebawszy ujebcie ujebia ujebie ujebiecie ujebiemy ujebiesz ujebmy'
    || ' ujebuj ujebuja ujebujac ujebujcie ujebuje ujebujecie ujebujemy ujebujesz'
    || ' ujebujmy ujebywac ujebywal ujebywala ujebywalaby ujebywalabym ujebywalabys'
    || ' ujebywalam ujebywalas ujebywalby ujebywalbym ujebywalbys ujebywalem'
    || ' ujebywales ujebywali ujebywaliby ujebywalibyscie ujebywalibysmy'
    || ' ujebywaliscie ujebywalismy ujebywalo ujebywaloby ujebywalobym ujebywalobys'
    || ' ujebywalom ujebywalos ujebywaly ujebywalyby ujebywalybyscie ujebywalybysmy'
    || ' ujebywalyscie ujebywalysmy ujebywano upierdala upierdalac upierdalacie'
    || ' upierdalaj upierdalaja upierdalajac upierdalajcie upierdalajmy upierdalal'
    || ' upierdalala upierdalalaby upierdalalabym upierdalalabys upierdalalam'
    || ' upierdalalas upierdalalby upierdalalbym upierdalalbys upierdalalem'
    || ' upierdalales upierdalali upierdalaliby upierdalalibyscie upierdalalibysmy'
    || ' upierdalaliscie upierdalalismy upierdalalo upierdalaloby upierdalalobym'
    || ' upierdalalobys upierdalalom upierdalalos upierdalaly upierdalalyby'
    || ' upierdalalybyscie upierdalalybysmy upierdalalyscie upierdalalysmy'
    || ' upierdalam upierdalamy upierdalano upierdalasz upierdliwca upierdliwcach'
    || ' upierdliwcami upierdliwce upierdliwcem upierdliwcom upierdliwcow'
    || ' upierdliwcowi upierdliwcu upierdliwcy upierdliwcze upierdliwiec upierdol'
    || ' upierdola upierdolcie upierdole upierdoli upierdolic upierdolicie'
    || ' upierdolil upierdolila upierdolilaby upierdolilabym upierdolilabys'
    || ' upierdolilam upierdolilas upierdolilby upierdolilbym upierdolilbys'
    || ' upierdolilem upierdoliles upierdolili upierdoliliby upierdolilibyscie'
    || ' upierdolilibysmy upierdoliliscie upierdolilismy upierdolilo upierdoliloby'
    || ' upierdolilobym upierdolilobys upierdolilom upierdolilos upierdolily'
    || ' upierdolilyby upierdolilybyscie upierdolilybysmy upierdolilyscie'
    || ' upierdolilysmy upierdolimy upierdolisz upierdoliwszy upierdolmy'
    || ' upierdolono usra usrac usracie usraj usraja usrajcie usrajmy usral usrala'
    || ' usralaby usralabym usralabys usralam usralas usralby usralbym usralbys'
    || ' usralem usrales usrali usraliby usralibyscie usralibysmy usraliscie'
    || ' usralismy usralo usraloby usralobym usralobys usralom usralos usraly'
    || ' usralyby usralybyscie usralybysmy usralyscie usralysmy usram usramy usrano'
    || ' usrasz usrawszy usrywa usrywac usrywacie usrywaj usrywaja usrywajac'
    || ' usrywajcie usrywajmy usrywal usrywala usrywalaby usrywalabym usrywalabys'
    || ' usrywalam usrywalas usrywalby usrywalbym usrywalbys usrywalem usrywales'
    || ' usrywali usrywaliby usrywalibyscie usrywalibysmy usrywaliscie usrywalismy'
    || ' usrywalo usrywaloby usrywalobym usrywalobys usrywalom usrywalos usrywaly'
    || ' usrywalyby usrywalybyscie usrywalybysmy usrywalyscie usrywalysmy usrywam'
    || ' usrywamy usrywano usrywasz wal wala walach walami wale walem walom walow'
    || ' walowi walowie waly wjeb wjebac wjebal wjebala wjebalaby wjebalabym'
    || ' wjebalabys wjebalam wjebalas wjebalby wjebalbym wjebalbys wjebalem'
    || ' wjebales wjebali wjebaliby wjebalibyscie wjebalibysmy wjebaliscie'
    || ' wjebalismy wjebalo wjebaloby wjebalobym wjebalobys wjebalom wjebalos'
    || ' wjebaly wjebalyby wjebalybyscie wjebalybysmy wjebalyscie wjebalysmy'
    || ' wjebano wjebawszy wjebcie wjebia wjebie wjebiecie wjebiemy wjebiesz wjebmy'
    || ' wjebuj wjebuja wjebujac wjebujcie wjebuje wjebujecie wjebujemy wjebujesz'
    || ' wjebujmy wjebywac wjebywal wjebywala wjebywalaby wjebywalabym wjebywalabys'
    || ' wjebywalam wjebywalas wjebywalby wjebywalbym wjebywalbys wjebywalem'
    || ' wjebywales wjebywali wjebywaliby wjebywalibyscie wjebywalibysmy'
    || ' wjebywaliscie wjebywalismy wjebywalo wjebywaloby wjebywalobym wjebywalobys'
    || ' wjebywalom wjebywalos wjebywaly wjebywalyby wjebywalybyscie wjebywalybysmy'
    || ' wjebywalyscie wjebywalysmy wjebywano wkurw wkurwcie wkurwi wkurwia'
    || ' wkurwiac wkurwiacie wkurwiaj wkurwiaja wkurwiajac wkurwiajcie wkurwiajmy'
    || ' wkurwial wkurwiala wkurwialaby wkurwialabym wkurwialabys wkurwialam'
    || ' wkurwialas wkurwialby wkurwialbym wkurwialbys wkurwialem wkurwiales'
    || ' wkurwiali wkurwialiby wkurwialibyscie wkurwialibysmy wkurwialiscie'
    || ' wkurwialismy wkurwialo wkurwialoby wkurwialobym wkurwialobys wkurwialom'
    || ' wkurwialos wkurwialy wkurwialyby wkurwialybyscie wkurwialybysmy'
    || ' wkurwialyscie wkurwialysmy wkurwiam wkurwiamy wkurwiano wkurwiasz wkurwic'
    || ' wkurwicie wkurwie wkurwij wkurwijcie wkurwijmy wkurwil wkurwila wkurwilaby'
    || ' wkurwilabym wkurwilabys wkurwilam wkurwilas wkurwilby wkurwilbym'
    || ' wkurwilbys wkurwilem wkurwiles wkurwili wkurwiliby wkurwilibyscie'
    || ' wkurwilibysmy wkurwiliscie wkurwilismy wkurwilo wkurwiloby wkurwilobym'
    || ' wkurwilobys wkurwilom wkurwilos wkurwily wkurwilyby wkurwilybyscie'
    || ' wkurwilybysmy wkurwilyscie wkurwilysmy wkurwimy wkurwiono wkurwisz'
    || ' wkurwiwszy wkurwmy wpierdala wpierdalac wpierdalacie wpierdalaj'
    || ' wpierdalaja wpierdalajac wpierdalajcie wpierdalajmy wpierdalal wpierdalala'
    || ' wpierdalalaby wpierdalalabym wpierdalalabys wpierdalalam wpierdalalas'
    || ' wpierdalalby wpierdalalbym wpierdalalbys wpierdalalem wpierdalales'
    || ' wpierdalali wpierdalaliby wpierdalalibyscie wpierdalalibysmy'
    || ' wpierdalaliscie wpierdalalismy wpierdalalo wpierdalaloby wpierdalalobym'
    || ' wpierdalalobys wpierdalalom wpierdalalos wpierdalaly wpierdalalyby'
    || ' wpierdalalybyscie wpierdalalybysmy wpierdalalyscie wpierdalalysmy'
    || ' wpierdalam wpierdalamy wpierdalano wpierdalasz wpierdol wpierdola'
    || ' wpierdolach wpierdolami wpierdolcie wpierdole wpierdolem wpierdoli'
    || ' wpierdolic wpierdolicie wpierdolil wpierdolila wpierdolilaby'
    || ' wpierdolilabym wpierdolilabys wpierdolilam wpierdolilas wpierdolilby'
    || ' wpierdolilbym wpierdolilbys wpierdolilem wpierdoliles wpierdolili'
    || ' wpierdoliliby wpierdolilibyscie wpierdolilibysmy wpierdoliliscie'
    || ' wpierdolilismy wpierdolilo wpierdoliloby wpierdolilobym wpierdolilobys'
    || ' wpierdolilom wpierdolilos wpierdolily wpierdolilyby wpierdolilybyscie'
    || ' wpierdolilybysmy wpierdolilyscie wpierdolilysmy wpierdolimy wpierdolisz'
    || ' wpierdoliwszy wpierdolmy wpierdolom wpierdolono wpierdolow wpierdolowi'
    || ' wpierdolu wybrandzlowac wybrandzlowal wybrandzlowala wybrandzlowalaby'
    || ' wybrandzlowalabym wybrandzlowalabys wybrandzlowalam wybrandzlowalas'
    || ' wybrandzlowalby wybrandzlowalbym wybrandzlowalbys wybrandzlowalem'
    || ' wybrandzlowales wybrandzlowali wybrandzlowaliby wybrandzlowalibyscie'
    || ' wybrandzlowalibysmy wybrandzlowaliscie wybrandzlowalismy wybrandzlowalo'
    || ' wybrandzlowaloby wybrandzlowalobym wybrandzlowalobys wybrandzlowalom'
    || ' wybrandzlowalos wybrandzlowaly wybrandzlowalyby wybrandzlowalybyscie'
    || ' wybrandzlowalybysmy wybrandzlowalyscie wybrandzlowalysmy wybrandzlowano'
    || ' wybrandzlowawszy wybrandzluj wybrandzluja wybrandzlujcie wybrandzluje'
    || ' wybrandzlujecie wybrandzlujemy wybrandzlujesz wybrandzlujmy wybranzlowac'
    || ' wybranzlowal wybranzlowala wybranzlowalaby wybranzlowalabym'
    || ' wybranzlowalabys wybranzlowalam wybranzlowalas wybranzlowalby'
    || ' wybranzlowalbym wybranzlowalbys wybranzlowalem wybranzlowales'
    || ' wybranzlowali wybranzlowaliby wybranzlowalibyscie wybranzlowalibysmy'
    || ' wybranzlowaliscie wybranzlowalismy wybranzlowalo wybranzlowaloby'
    || ' wybranzlowalobym wybranzlowalobys wybranzlowalom wybranzlowalos'
    || ' wybranzlowaly wybranzlowalyby wybranzlowalybyscie wybranzlowalybysmy'
    || ' wybranzlowalyscie wybranzlowalysmy wybranzlowan wybranzlowania'
    || ' wybranzlowaniach wybranzlowaniami wybranzlowanie wybranzlowaniem'
    || ' wybranzlowaniom wybranzlowaniu wybranzlowano wybranzlowawszy wybranzluj'
    || ' wybranzluja wybranzlujcie wybranzluje wybranzlujecie wybranzlujemy'
    || ' wybranzlujesz wybranzlujmy wyciupcia wyciupciac wyciupciacie wyciupciaj'
    || ' wyciupciaja wyciupciajcie wyciupciajmy wyciupcial wyciupciala'
    || ' wyciupcialaby wyciupcialabym wyciupcialabys wyciupcialam wyciupcialas'
    || ' wyciupcialby wyciupcialbym wyciupcialbys wyciupcialem wyciupciales'
    || ' wyciupciali wyciupcialiby wyciupcialibyscie wyciupcialibysmy'
    || ' wyciupcialiscie wyciupcialismy wyciupcialo wyciupcialoby wyciupcialobym'
    || ' wyciupcialobys wyciupcialom wyciupcialos wyciupcialy wyciupcialyby'
    || ' wyciupcialybyscie wyciupcialybysmy wyciupcialyscie wyciupcialysmy'
    || ' wyciupciam wyciupciamy wyciupciano wyciupciasz wyciupciawszy wydupcz'
    || ' wydupcza wydupczcie wydupcze wydupczmy wydupczono wydupczy wydupczyc'
    || ' wydupczycie wydupczyl wydupczyla wydupczylaby wydupczylabym wydupczylabys'
    || ' wydupczylam wydupczylas wydupczylby wydupczylbym wydupczylbys wydupczylem'
    || ' wydupczyles wydupczyli wydupczyliby wydupczylibyscie wydupczylibysmy'
    || ' wydupczyliscie wydupczylismy wydupczylo wydupczyloby wydupczylobym'
    || ' wydupczylobys wydupczylom wydupczylos wydupczyly wydupczylyby'
    || ' wydupczylybyscie wydupczylybysmy wydupczylyscie wydupczylysmy wydupczymy'
    || ' wydupczysz wydupczywszy wydyma wydymac wydymacie wydymaj wydymaja'
    || ' wydymajcie wydymajmy wydymal wydymala wydymalaby wydymalabym wydymalabys'
    || ' wydymalam wydymalas wydymalby wydymalbym wydymalbys wydymalem wydymales'
    || ' wydymali wydymaliby wydymalibyscie wydymalibysmy wydymaliscie wydymalismy'
    || ' wydymalo wydymaloby wydymalobym wydymalobys wydymalom wydymalos wydymaly'
    || ' wydymalyby wydymalybyscie wydymalybysmy wydymalyscie wydymalysmy wydymam'
    || ' wydymamy wydymano wydymasz wydymawszy wyjeb wyjebac wyjebal wyjebala'
    || ' wyjebalaby wyjebalabym wyjebalabys wyjebalam wyjebalas wyjebalby'
    || ' wyjebalbym wyjebalbys wyjebalem wyjebales wyjebali wyjebaliby'
    || ' wyjebalibyscie wyjebalibysmy wyjebaliscie wyjebalismy wyjebalo wyjebaloby'
    || ' wyjebalobym wyjebalobys wyjebalom wyjebalos wyjebaly wyjebalyby'
    || ' wyjebalybyscie wyjebalybysmy wyjebalyscie wyjebalysmy wyjebano wyjebawszy'
    || ' wyjebcie wyjebia wyjebie wyjebiecie wyjebiemy wyjebiesz wyjebmy wyjebuj'
    || ' wyjebuja wyjebujac wyjebujcie wyjebuje wyjebujecie wyjebujemy wyjebujesz'
    || ' wyjebujmy wyjebywac wyjebywal wyjebywala wyjebywalaby wyjebywalabym'
    || ' wyjebywalabys wyjebywalam wyjebywalas wyjebywalby wyjebywalbym'
    || ' wyjebywalbys wyjebywalem wyjebywales wyjebywali wyjebywaliby'
    || ' wyjebywalibyscie wyjebywalibysmy wyjebywaliscie wyjebywalismy wyjebywalo'
    || ' wyjebywaloby wyjebywalobym wyjebywalobys wyjebywalom wyjebywalos'
    || ' wyjebywaly wyjebywalyby wyjebywalybyscie wyjebywalybysmy wyjebywalyscie'
    || ' wyjebywalysmy wyjebywano wypierdala wypierdalac wypierdalacie wypierdalaj'
    || ' wypierdalaja wypierdalajac wypierdalajcie wypierdalajmy wypierdalal'
    || ' wypierdalala wypierdalalaby wypierdalalabym wypierdalalabys wypierdalalam'
    || ' wypierdalalas wypierdalalby wypierdalalbym wypierdalalbys wypierdalalem'
    || ' wypierdalales wypierdalali wypierdalaliby wypierdalalibyscie'
    || ' wypierdalalibysmy wypierdalaliscie wypierdalalismy wypierdalalo'
    || ' wypierdalaloby wypierdalalobym wypierdalalobys wypierdalalom wypierdalalos'
    || ' wypierdalaly wypierdalalyby wypierdalalybyscie wypierdalalybysmy'
    || ' wypierdalalyscie wypierdalalysmy wypierdalam wypierdalamy wypierdalano'
    || ' wypierdalasz wypierdol wypierdola wypierdolcie wypierdole wypierdoli'
    || ' wypierdolic wypierdolicie wypierdolil wypierdolila wypierdolilaby'
    || ' wypierdolilabym wypierdolilabys wypierdolilam wypierdolilas wypierdolilby'
    || ' wypierdolilbym wypierdolilbys wypierdolilem wypierdoliles wypierdolili'
    || ' wypierdoliliby wypierdolilibyscie wypierdolilibysmy wypierdoliliscie'
    || ' wypierdolilismy wypierdolilo wypierdoliloby wypierdolilobym'
    || ' wypierdolilobys wypierdolilom wypierdolilos wypierdolily wypierdolilyby'
    || ' wypierdolilybyscie wypierdolilybysmy wypierdolilyscie wypierdolilysmy'
    || ' wypierdolimy wypierdolisz wypierdoliwszy wypierdolmy wypierdolono wyrucha'
    || ' wyruchac wyruchacie wyruchaj wyruchaja wyruchajcie wyruchajmy wyruchal'
    || ' wyruchala wyruchalaby wyruchalabym wyruchalabys wyruchalam wyruchalas'
    || ' wyruchalby wyruchalbym wyruchalbys wyruchalem wyruchales wyruchali'
    || ' wyruchaliby wyruchalibyscie wyruchalibysmy wyruchaliscie wyruchalismy'
    || ' wyruchalo wyruchaloby wyruchalobym wyruchalobys wyruchalom wyruchalos'
    || ' wyruchaly wyruchalyby wyruchalybyscie wyruchalybysmy wyruchalyscie'
    || ' wyruchalysmy wyrucham wyruchamy wyruchano wyruchasz wyruchawszy wysra'
    || ' wysrac wysracie wysraj wysraja wysrajcie wysrajmy wysral wysrala wysralaby'
    || ' wysralabym wysralabys wysralam wysralas wysralby wysralbym wysralbys'
    || ' wysralem wysrales wysrali wysraliby wysralibyscie wysralibysmy wysraliscie'
    || ' wysralismy wysralo wysraloby wysralobym wysralobys wysralom wysralos'
    || ' wysraly wysralyby wysralybyscie wysralybysmy wysralyscie wysralysmy wysram'
    || ' wysramy wysrano wysrasz wysrawszy zadyma zadymac zadymacie zadymaj'
    || ' zadymaja zadymajcie zadymajmy zadymal zadymala zadymalaby zadymalabym'
    || ' zadymalabys zadymalam zadymalas zadymalby zadymalbym zadymalbys zadymalem'
    || ' zadymales zadymali zadymaliby zadymalibyscie zadymalibysmy zadymaliscie'
    || ' zadymalismy zadymalo zadymaloby zadymalobym zadymalobys zadymalom'
    || ' zadymalos zadymaly zadymalyby zadymalybyscie zadymalybysmy zadymalyscie'
    || ' zadymalysmy zadymam zadymamy zadymano zadymasz zadymawszy zajeb zajebac'
    || ' zajebal zajebala zajebalaby zajebalabym zajebalabys zajebalam zajebalas'
    || ' zajebalby zajebalbym zajebalbys zajebalem zajebales zajebali zajebaliby'
    || ' zajebalibyscie zajebalibysmy zajebaliscie zajebalismy zajebalo zajebaloby'
    || ' zajebalobym zajebalobys zajebalom zajebalos zajebaly zajebalyby'
    || ' zajebalybyscie zajebalybysmy zajebalyscie zajebalysmy zajebano zajebawszy'
    || ' zajebcie zajebia zajebie zajebiecie zajebiemy zajebiesz zajebmy zapierdala'
    || ' zapierdalac zapierdalacie zapierdalaj zapierdalaja zapierdalajac'
    || ' zapierdalajcie zapierdalajmy zapierdalal zapierdalala zapierdalalaby'
    || ' zapierdalalabym zapierdalalabys zapierdalalam zapierdalalas zapierdalalby'
    || ' zapierdalalbym zapierdalalbys zapierdalalem zapierdalales zapierdalali'
    || ' zapierdalaliby zapierdalalibyscie zapierdalalibysmy zapierdalaliscie'
    || ' zapierdalalismy zapierdalalo zapierdalaloby zapierdalalobym'
    || ' zapierdalalobys zapierdalalom zapierdalalos zapierdalaly zapierdalalyby'
    || ' zapierdalalybyscie zapierdalalybysmy zapierdalalyscie zapierdalalysmy'
    || ' zapierdalam zapierdalamy zapierdalano zapierdalasz zapierdol zapierdola'
    || ' zapierdolcie zapierdole zapierdoli zapierdolic zapierdolicie zapierdolil'
    || ' zapierdolila zapierdolilaby zapierdolilabym zapierdolilabys zapierdolilam'
    || ' zapierdolilas zapierdolilby zapierdolilbym zapierdolilbys zapierdolilem'
    || ' zapierdoliles zapierdolili zapierdoliliby zapierdolilibyscie'
    || ' zapierdolilibysmy zapierdoliliscie zapierdolilismy zapierdolilo'
    || ' zapierdoliloby zapierdolilobym zapierdolilobys zapierdolilom zapierdolilos'
    || ' zapierdolily zapierdolilyby zapierdolilybyscie zapierdolilybysmy'
    || ' zapierdolilyscie zapierdolilysmy zapierdolimy zapierdolisz zapierdoliwszy'
    || ' zapierdolmy zapierdolono zapierdziela zapierdzielac zapierdzielacie'
    || ' zapierdzielaj zapierdzielaja zapierdzielajac zapierdzielajcie'
    || ' zapierdzielajmy zapierdzielal zapierdzielala zapierdzielalaby'
    || ' zapierdzielalabym zapierdzielalabys zapierdzielalam zapierdzielalas'
    || ' zapierdzielalby zapierdzielalbym zapierdzielalbys zapierdzielalem'
    || ' zapierdzielales zapierdzielali zapierdzielaliby zapierdzielalibyscie'
    || ' zapierdzielalibysmy zapierdzielaliscie zapierdzielalismy zapierdzielalo'
    || ' zapierdzielaloby zapierdzielalobym zapierdzielalobys zapierdzielalom'
    || ' zapierdzielalos zapierdzielaly zapierdzielalyby zapierdzielalybyscie'
    || ' zapierdzielalybysmy zapierdzielalyscie zapierdzielalysmy zapierdzielam'
    || ' zapierdzielamy zapierdzielano zapierdzielasz zaprzegna zaprzegnac'
    || ' zaprzegnal zaprzegnalby zaprzegnalbym zaprzegnalbys zaprzegnalem'
    || ' zaprzegnales zaprzegnawszy zaprzegne zaprzegnela zaprzegnelaby'
    || ' zaprzegnelabym zaprzegnelabys zaprzegnelam zaprzegnelas zaprzegneli'
    || ' zaprzegneliby zaprzegnelibyscie zaprzegnelibysmy zaprzegneliscie'
    || ' zaprzegnelismy zaprzegnelo zaprzegneloby zaprzegnelobym zaprzegnelobys'
    || ' zaprzegnelom zaprzegnelos zaprzegnely zaprzegnelyby zaprzegnelybyscie'
    || ' zaprzegnelybysmy zaprzegnelyscie zaprzegnelysmy zaprzegnie zaprzegniecie'
    || ' zaprzegniemy zaprzegniesz zaprzegnieto zaprzegnij zaprzegnijcie'
    || ' zaprzegnijmy zasra zasrac zasracie zasraj zasraja zasrajcie zasrajmy'
    || ' zasral zasrala zasralaby zasralabym zasralabys zasralam zasralas zasralby'
    || ' zasralbym zasralbys zasralem zasrales zasrali zasraliby zasralibyscie'
    || ' zasralibysmy zasraliscie zasralismy zasralo zasraloby zasralobym'
    || ' zasralobys zasralom zasralos zasraly zasralyby zasralybyscie zasralybysmy'
    || ' zasralyscie zasralysmy zasram zasramy zasrano zasrasz zasrawszy zasrywa'
    || ' zasrywac zasrywacie zasrywaj zasrywaja zasrywajac zasrywajcie zasrywajmy'
    || ' zasrywal zasrywala zasrywalaby zasrywalabym zasrywalabys zasrywalam'
    || ' zasrywalas zasrywalby zasrywalbym zasrywalbys zasrywalem zasrywales'
    || ' zasrywali zasrywaliby zasrywalibyscie zasrywalibysmy zasrywaliscie'
    || ' zasrywalismy zasrywalo zasrywaloby zasrywalobym zasrywalobys zasrywalom'
    || ' zasrywalos zasrywaly zasrywalyby zasrywalybyscie zasrywalybysmy'
    || ' zasrywalyscie zasrywalysmy zasrywam zasrywamy zasrywano zasrywasz zesra'
    || ' zesrac zesracie zesraj zesraja zesrajcie zesrajmy zesral zesrala zesralaby'
    || ' zesralabym zesralabys zesralam zesralas zesralby zesralbym zesralbys'
    || ' zesralem zesrales zesrali zesraliby zesralibyscie zesralibysmy zesraliscie'
    || ' zesralismy zesralo zesraloby zesralobym zesralobys zesralom zesralos'
    || ' zesraly zesralyby zesralybyscie zesralybysmy zesralyscie zesralysmy zesram'
    || ' zesramy zesrano zesrasz zesrawszy zesrywa zesrywac zesrywacie zesrywaj'
    || ' zesrywaja zesrywajac zesrywajcie zesrywajmy zesrywal zesrywala zesrywalaby'
    || ' zesrywalabym zesrywalabys zesrywalam zesrywalas zesrywalby zesrywalbym'
    || ' zesrywalbys zesrywalem zesrywales zesrywali zesrywaliby zesrywalibyscie'
    || ' zesrywalibysmy zesrywaliscie zesrywalismy zesrywalo zesrywaloby'
    || ' zesrywalobym zesrywalobys zesrywalom zesrywalos zesrywaly zesrywalyby'
    || ' zesrywalybyscie zesrywalybysmy zesrywalyscie zesrywalysmy zesrywam'
    || ' zesrywamy zesrywano zesrywasz zjeb zjebac zjebal zjebala zjebalaby'
    || ' zjebalabym zjebalabys zjebalam zjebalas zjebalby zjebalbym zjebalbys'
    || ' zjebalem zjebales zjebali zjebaliby zjebalibyscie zjebalibysmy zjebaliscie'
    || ' zjebalismy zjebalo zjebaloby zjebalobym zjebalobys zjebalom zjebalos'
    || ' zjebaly zjebalyby zjebalybyscie zjebalybysmy zjebalyscie zjebalysmy'
    || ' zjebano zjebawszy zjebcie zjebia zjebie zjebiecie zjebiemy zjebiesz zjebmy',
    ' '
  )
)
on conflict (word) do nothing;

create or replace function public.contains_profanity(p_text text)
  returns boolean
  language sql
  stable
  security definer
  set search_path to 'public'
  as $function$
  with normalized as (
    select translate(lower(coalesce(p_text, '')), 'ąćęłńóśźż', 'acelnoszz') as txt
  ),
  raw_tokens as (
    select tok
    from normalized,
      regexp_split_to_table(normalized.txt, '[^a-z0-9@$]+') as tok
    where tok <> ''
  ),
  candidates as (
    select
      tok,
      regexp_replace(
        translate(tok, '0134@5$78', 'oieaasstb'),
        '(.)\1{2,}',
        '\1',
        'g'
      ) as deobf
    from raw_tokens
  )
  select exists (
    select 1
    from candidates c
    join public.profanity_words pw
      on pw.word = c.tok or pw.word = c.deobf
  );
$function$;

revoke all on function public.contains_profanity(text) from public, anon, authenticated;
grant execute on function public.contains_profanity(text) to postgres, service_role;

-- Query nearby visible deals --------------------------------------------------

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
  where d.moderation_status::text in ('approved', 'in_moderation')
    and (
      coalesce(p_include_expired, false)
      or d.valid_until is null
      or d.valid_until > now()
    )
  order by st_distance(l.location, o.point)
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$function$;

revoke all on function public.deals_near(double precision, double precision, integer, boolean, integer)
  from public;
grant execute on function public.deals_near(double precision, double precision, integer, boolean, integer)
  to anon, authenticated, postgres, service_role;

-- Nearby store locations for the form picker ---------------------------------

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

-- Deal submission RPC (optional price & valid_until, verified storage) -------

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
  p_image_url          text                     default null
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

  if v_location_id is not null then
    perform 1 from public.locations l where l.id = v_location_id;
    if not found then
      raise exception 'unknown location' using errcode = '23503';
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
    v_image_path,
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

-- Deal reporting: 1+ report -> 'in_moderation', 3+ -> 'needs_approval' (hidden)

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

create policy "deal_reports_select_own" on public.deal_reports
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.report_deal (
  p_deal_id uuid,
  p_reason  text default null
)
  returns public.moderation_status
  language plpgsql
  security definer
  set search_path to 'public'
  as $function$
declare
  v_hide_threshold constant integer := 3;
  v_user uuid := auth.uid();
  v_author uuid;
  v_status public.moderation_status;
  v_distinct_reporters bigint;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if p_deal_id is null then
    raise exception 'deal_id is required' using errcode = '22023';
  end if;

  select d.created_by, d.moderation_status
  into v_author, v_status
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

  select count(*)
  into v_distinct_reporters
  from public.deal_reports r
  where r.deal_id = p_deal_id;

  perform set_config('lappka.bypass_moderation_guard', 'true', true);

  if v_distinct_reporters >= v_hide_threshold then
    update public.deals
    set moderation_status = 'needs_approval'::public.moderation_status
    where id = p_deal_id
      and moderation_status::text in ('approved', 'in_moderation')
    returning moderation_status into v_status;
  else
    update public.deals
    set moderation_status = 'in_moderation'::public.moderation_status
    where id = p_deal_id
      and moderation_status::text = 'approved'
    returning moderation_status into v_status;
  end if;

  if v_status is null then
    select d.moderation_status
    into v_status
    from public.deals d
    where d.id = p_deal_id;
  end if;

  return v_status;
end;
$function$;

revoke all on function public.report_deal(uuid, text) from public, anon;
grant execute on function public.report_deal(uuid, text)
  to authenticated, postgres, service_role;


-- Personal data masking and controlled disclosure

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


-- Registration details

CREATE OR REPLACE FUNCTION public.require_profile_registration_details()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $function$
BEGIN
  IF new.first_name IS NULL OR btrim(new.first_name) = ''
    OR new.last_name IS NULL OR btrim(new.last_name) = ''
    OR new.age IS NULL
  THEN
    RAISE EXCEPTION 'First name, last name and age are required'
      USING ERRCODE = '22023';
  END IF;

  IF new.terms_accepted IS DISTINCT FROM true
    OR new.terms_accepted_at IS NULL
  THEN
    RAISE EXCEPTION 'Terms acceptance is required'
      USING ERRCODE = '22023';
  END IF;

  RETURN new;
END;
$function$;

CREATE TRIGGER profiles_require_registration_details
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.require_profile_registration_details();

REVOKE ALL ON FUNCTION public.require_profile_registration_details() FROM PUBLIC;


-- Administration and moderation

-- KAN-66 (Step 1): Admin flag, user bans, deal moderation RPCs, and admin RLS for brands/coupons.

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

create trigger deals_reject_banned_user
  before insert or update or delete on public.deals
  for each row execute function private.reject_banned_user();

create trigger deal_reports_reject_banned_user
  before insert or update on public.deal_reports
  for each row execute function private.reject_banned_user();

create trigger deal_votes_reject_banned_user
  before insert or update or delete on public.deal_votes
  for each row execute function private.reject_banned_user();

-- 4. Admin write policies on brands and coupons ------------------------------

grant insert, update, delete on table public.brands to authenticated;
grant insert, update, delete on table public.coupons to authenticated;

create policy "brands_admin_insert" on public.brands
  for insert to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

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

create policy "brands_admin_delete" on public.brands
  for delete to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

create policy "coupons_admin_insert" on public.coupons
  for insert to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_admin and not p.is_banned
    )
  );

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


-- Map viewport queries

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

ALTER TABLE public.profiles
  ADD COLUMN age smallint,
  ADD COLUMN marketing_email_consent boolean NOT NULL DEFAULT false,
  ADD COLUMN marketing_email_consent_at timestamp with time zone,
  ADD COLUMN terms_accepted boolean NOT NULL DEFAULT false,
  ADD COLUMN terms_accepted_at timestamp with time zone,
  ADD CONSTRAINT profiles_age_check
    CHECK (age IS NULL OR age BETWEEN 1 AND 120),
  ADD CONSTRAINT profiles_marketing_email_consent_timestamp_check
    CHECK (marketing_email_consent = (marketing_email_consent_at IS NOT NULL)),
  ADD CONSTRAINT profiles_terms_accepted_timestamp_check
    CHECK (terms_accepted = (terms_accepted_at IS NOT NULL));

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

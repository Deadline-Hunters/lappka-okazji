-- KAN-85: Reject profane profile names and usernames in public.profiles.

CREATE OR REPLACE FUNCTION public.check_profile_profanity()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $function$
BEGIN
  IF tg_op = 'INSERT' THEN
    IF public.contains_profanity(new.first_name)
      OR public.contains_profanity(new.last_name)
      OR public.contains_profanity(new.username::text)
    THEN
      RAISE EXCEPTION 'content contains prohibited words'
        USING ERRCODE = '22023';
    END IF;
  ELSIF tg_op = 'UPDATE' THEN
    IF (new.first_name IS DISTINCT FROM old.first_name AND public.contains_profanity(new.first_name))
      OR (new.last_name IS DISTINCT FROM old.last_name AND public.contains_profanity(new.last_name))
      OR (new.username::text IS DISTINCT FROM old.username::text AND public.contains_profanity(new.username::text))
    THEN
      RAISE EXCEPTION 'content contains prohibited words'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN new;
END;
$function$;

REVOKE ALL ON FUNCTION public.check_profile_profanity() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER profiles_check_profanity
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.check_profile_profanity();

-- Run against an isolated or local Supabase database with migrations applied.
begin;

do $$
declare
  sample_word text;
begin
  select word into strict sample_word
  from public.profanity_words
  where word like '%a%'
  order by word
  limit 1;

  if not public.contains_profanity(sample_word)
    or not public.contains_profanity(upper(sample_word))
    or not public.contains_profanity('(' || sample_word || ')')
    or not public.contains_profanity(replace(sample_word, 'a', '@'))
  then
    raise exception 'Profanity normalization did not match the dictionary';
  end if;

  if public.contains_profanity(null)
    or public.contains_profanity('')
    or public.contains_profanity('sukienka kuchnia')
  then
    raise exception 'Benign text was rejected';
  end if;
end;
$$;

rollback;

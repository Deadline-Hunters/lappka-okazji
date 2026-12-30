-- KAN-89: Full Polish stopwords dictionary for duplicate deal title matching.
-- Keep in sync with `apps/mobile/src/lib/polish-stopwords.ts`; verified by
-- `supabase/tests/polish-stopwords.test.mjs`.

create table if not exists public.polish_stopwords (
  word text not null,
  constraint polish_stopwords_pkey primary key (word)
);

alter table public.polish_stopwords enable row level security;

revoke all on table public.polish_stopwords from public, anon, authenticated;
grant all on table public.polish_stopwords to postgres, service_role;

insert into public.polish_stopwords (word)
select distinct translate(lower(w), 'ąćęłńóśźż', 'acelnoszz')
from unnest(
  string_to_array(
    'a aby ach acz aczkolwiek aj albo ale alez ależ ani az aż'
    || ' bardziej bardzo beda bedzie bez deda będą bede będę będzie'
    || ' bo bowiem by byc być byl byla byli bylo byly był była było były bynajmniej'
    || ' cala cali caly cała cały ci cie ciebie cię co cokolwiek cos coś'
    || ' czasami czasem czemu czy czyli'
    || ' daleko dla dlaczego dlatego do dobrze dokad dokąd dosc dość duzo dużo'
    || ' dwa dwaj dwie dwoje dzis dzisiaj dziś'
    || ' gdy gdyby gdyz gdyż gdzie gdziekolwiek gdzies gdzieś go'
    || ' i ich ile im inna inne inny innych iz iż'
    || ' ja jak jakas jakaś jakby jaki jakichs jakichś jakie jakis jakiś'
    || ' jakiz jakiż jakkolwiek jako jakos jakoś ją je jeden jedna jednak'
    || ' jednakze jednakże jedno jego jej jemu jesli jest jestem jeszcze jeśli jezeli jeżeli juz już'
    || ' kazdy każdy kiedy kilka kims kimś kto ktokolwiek'
    || ' ktora ktore ktorego ktorej ktory ktorych ktorym ktorzy ktos ktoś'
    || ' która które którego której który których którym którzy ku'
    || ' lat lecz lub ma mają mało mam mi miedzy między mimo mna mną mnie'
    || ' moga mogą moi moim moj moja moje moze mozliwe mozna może możliwe można mój mu musi my'
    || ' na nad nam nami nas nasi nasz nasza nasze naszego naszych'
    || ' natomiast natychmiast nawet nia nią nic nich nie niech niego niej niemu nigdy nim nimi niz niż no'
    || ' o obok od około on ona one oni ono oraz oto owszem'
    || ' pan pana pani po pod podczas pomimo ponad poniewaz ponieważ'
    || ' powinien powinna powinni powinno poza prawie przeciez przecież przed przede przedtem przez przy'
    || ' roku rowniez również sam sama są sie się skad skąd soba sobą sobie sposob sposób swoje'
    || ' ta tak taka taki takie takze także tam te tego tej ten teraz też'
    || ' to toba tobą tobie totez toteż totobą trzeba tu tutaj'
    || ' twoi twoim twoj twoja twoje twój twym ty tych tylko tym'
    || ' u w wam wami was wasz wasza wasze we według wiele wielu więc więcej'
    || ' wlasnie właśnie wszyscy wszystkich wszystkie wszystkim wszystko wtedy wy'
    || ' z za zaden zadna zadne zadnych zapewne zawsze ze zeby zeznowu zł znow znowu znów zostal został'
    || ' żaden żadna żadne żadnych że żeby',
    ' '
  )
) as w
where w <> ''
on conflict (word) do nothing;

create or replace function public.normalize_deal_product_tokens(p_title text)
  returns text[]
  language plpgsql
  stable
  security definer
  set search_path to 'public'
  as $function$
declare
  v_text text;
  v_raw_tokens text[];
  v_non_stop_tokens text[];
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
  into v_raw_tokens
  from regexp_split_to_table(v_text, '[^a-z0-9]+') as tok
  where tok <> ''
    and (tok ~ '\d' or char_length(tok) >= 2);

  select coalesce(array_agg(tok order by tok), '{}'::text[])
  into v_non_stop_tokens
  from unnest(v_raw_tokens) as tok
  where tok ~ '\d'
    or not exists (
      select 1
      from public.polish_stopwords sw
      where sw.word = tok
    );

  v_base_tokens := case
    when coalesce(array_length(v_non_stop_tokens, 1), 0) > 0 then v_non_stop_tokens
    else coalesce(v_raw_tokens, '{}'::text[])
  end;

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
  'Extracts sorted, normalized Polish product tokens from a deal title, stripping prices, discounts, stopwords and promo filler words.';

revoke all on function public.normalize_deal_product_tokens(text) from public;
grant execute on function public.normalize_deal_product_tokens(text)
  to anon, authenticated, postgres, service_role;

create or replace function public.are_similar_deal_titles(
  p_title_a text,
  p_title_b text
)
  returns boolean
  language plpgsql
  stable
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
  'Returns true when two deal titles describe the same discounted product, ignoring prices, discounts, stopwords and minor Polish inflection.';

revoke all on function public.are_similar_deal_titles(text, text) from public;
grant execute on function public.are_similar_deal_titles(text, text)
  to anon, authenticated, postgres, service_role;

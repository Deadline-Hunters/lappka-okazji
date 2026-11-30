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

-- 1. Extend moderation_status enum -------------------------------------------

alter type public.moderation_status add value if not exists 'in_moderation';
alter type public.moderation_status add value if not exists 'needs_approval';

-- 2. Storage bucket & RLS policies for deal photos ---------------------------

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

-- 3. Deals schema & RLS policies for 'in_moderation' and nullable valid_until

alter table public.deals
  add column if not exists image_url text;

alter table public.deals
  alter column price drop not null,
  alter column price drop default,
  alter column valid_until drop not null,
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
      char_length(image_url) <= 255
      and image_url ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9_-]+\.(jpg|png|webp)$'
    )
  );

-- Deals in 'approved' or 'in_moderation' (1-2 reports) stay publicly visible and votable;
-- 'needs_approval' (3+ distinct reports), 'pending', and 'rejected' are hidden from the public.
drop policy if exists "deals_select_approved_or_own" on public.deals;
create policy "deals_select_approved_or_own" on public.deals
  for select
  to anon, authenticated
  using (
    moderation_status::text in ('approved', 'in_moderation')
    or created_by = (select auth.uid())
  );

drop policy if exists "deal_votes_insert_own" on public.deal_votes;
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

drop policy if exists "deal_votes_update_own" on public.deal_votes;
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

-- 4. Server-side Polish profanity dictionary & check -------------------------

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

-- 5. Moderation trigger: guard status, validate edits & storage ownership ----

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

revoke all on function public.protect_deal_moderation() from public, anon, authenticated;
grant execute on function public.protect_deal_moderation() to postgres, service_role;

-- 6. Update deals_near: keep 'approved'/'in_moderation' and null valid_until -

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

-- 7. Nearby store locations for the form picker ------------------------------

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

-- 8. Deal submission RPC (optional price & valid_until, verified storage) ----

drop function if exists public.submit_deal(
  text, text, numeric, timestamp with time zone, uuid, text, text,
  double precision, double precision, text, numeric, text, text
);

drop function if exists public.submit_deal(
  text, text, timestamp with time zone, numeric, uuid, text, text,
  double precision, double precision, text, numeric, text, text, text
);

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

-- 9. Deal reporting: 1+ report -> 'in_moderation', 3+ distinct -> 'needs_approval' (hidden)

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

drop function if exists public.report_deal(uuid, text);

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

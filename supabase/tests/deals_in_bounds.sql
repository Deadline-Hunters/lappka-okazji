-- KAN-60/67/68: deals_in_bounds filters, limit, ordering and index use, plus
-- the store-chain storage rules and branch expansion.
-- Run against the local database with:
-- docker exec -i supabase_db_lappkaOkazji psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/deals_in_bounds.sql
-- Test data is rolled back.
BEGIN;

-- A small, known area far from the seed data (Kraków): 5 deals with different states.
INSERT INTO public.locations (id, name, location) VALUES
  ('d6000000-0000-4000-8000-000000000001', 'KAN-60 A', st_setsrid(st_makepoint(22.0000, 50.0000), 4326)::geography),
  ('d6000000-0000-4000-8000-000000000002', 'KAN-60 B', st_setsrid(st_makepoint(22.0010, 50.0010), 4326)::geography),
  ('d6000000-0000-4000-8000-000000000003', 'KAN-60 C', st_setsrid(st_makepoint(22.0020, 50.0020), 4326)::geography),
  ('d6000000-0000-4000-8000-000000000009', 'KAN-60 outside', st_setsrid(st_makepoint(22.1000, 50.1000), 4326)::geography);

INSERT INTO public.deals (id, location_id, category_id, title, price, valid_until, moderation_status) VALUES
  -- visible
  ('d6100000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-000000000001', 'kawa', 'KAN-60 approved', 5, now() + interval '1 day', 'approved'),
  ('d6100000-0000-4000-8000-000000000002', 'd6000000-0000-4000-8000-000000000002', 'kawa', 'KAN-60 reported', 5, null, 'in_moderation'),
  ('d6100000-0000-4000-8000-000000000003', 'd6000000-0000-4000-8000-000000000003', 'kawa', 'KAN-60 no price', null, now() + interval '1 hour', 'approved'),
  -- hidden
  ('d6100000-0000-4000-8000-000000000004', 'd6000000-0000-4000-8000-000000000001', 'kawa', 'KAN-60 expired', 5, now() - interval '1 minute', 'approved'),
  ('d6100000-0000-4000-8000-000000000005', 'd6000000-0000-4000-8000-000000000002', 'kawa', 'KAN-60 hidden', 5, null, 'needs_approval'),
  ('d6100000-0000-4000-8000-000000000006', 'd6000000-0000-4000-8000-000000000003', 'kawa', 'KAN-60 rejected', 5, null, 'rejected'),
  ('d6100000-0000-4000-8000-000000000007', 'd6000000-0000-4000-8000-000000000003', 'kawa', 'KAN-60 pending', 5, null, 'pending'),
  -- outside the box
  ('d6100000-0000-4000-8000-000000000009', 'd6000000-0000-4000-8000-000000000009', 'kawa', 'KAN-60 outside', 5, null, 'approved');

-- KAN-68: a chain-wide deal must expand to every branch in the requested area.
-- Kept far from the KAN-60 fixtures so the existing counts stay unchanged.
INSERT INTO public.brands (id, name, logo_url) VALUES
  ('d6300000-0000-4000-8000-000000000001', 'KAN-68 chain', '');

INSERT INTO public.locations (id, name, location, brand_id) VALUES
  ('d6000000-0000-4000-8000-000000000010', 'KAN-68 branch A', st_setsrid(st_makepoint(-30.0000, 50.0000), 4326)::geography, 'd6300000-0000-4000-8000-000000000001'),
  ('d6000000-0000-4000-8000-000000000011', 'KAN-68 branch B', st_setsrid(st_makepoint(-30.0010, 50.0010), 4326)::geography, 'd6300000-0000-4000-8000-000000000001');

INSERT INTO public.deals (id, location_id, brand_id, category_id, title, price, valid_until, moderation_status) VALUES
  ('d6100000-0000-4000-8000-000000000010', 'd6000000-0000-4000-8000-000000000010', 'd6300000-0000-4000-8000-000000000001', 'kawa', 'KAN-68 chain deal', 5, null, 'approved'),
  ('d6100000-0000-4000-8000-000000000011', 'd6000000-0000-4000-8000-000000000011', null, 'kawa', 'KAN-68 normal deal', 5, null, 'approved');

-- Performance data: 5000 stores with one deal each around Kraków.
INSERT INTO public.locations (id, name, location)
SELECT
  ('d6200000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  'KAN-60 perf ' || i,
  st_setsrid(st_makepoint(19.0 + (i % 100) * 0.02, 49.5 + (i / 100) * 0.02), 4326)::geography
FROM generate_series(1, 5000) AS i;

INSERT INTO public.deals (location_id, category_id, title, price, valid_until, moderation_status)
SELECT
  ('d6200000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  'kawa', 'KAN-60 perf deal ' || i, 10, null, 'approved'
FROM generate_series(1, 5000) AS i;

ANALYZE public.locations;
ANALYZE public.deals;

DO $test$
DECLARE
  ids uuid[];
  total integer;
  plan text;
  line text;
BEGIN
  -- Only visible deals inside the box, nearest to the center first.
  SELECT array_agg(id ORDER BY distance_m) INTO ids
  FROM public.deals_in_bounds(49.999, 21.999, 50.003, 22.003, 300, 50.0, 22.0);
  IF ids IS DISTINCT FROM ARRAY[
    'd6100000-0000-4000-8000-000000000001',
    'd6100000-0000-4000-8000-000000000002',
    'd6100000-0000-4000-8000-000000000003'
  ]::uuid[] THEN
    RAISE EXCEPTION 'Unexpected deals in the box: %', ids;
  END IF;

  -- The returned order is by distance from the center.
  SELECT array_agg(id) INTO ids
  FROM public.deals_in_bounds(49.999, 21.999, 50.003, 22.003, 300, 50.002, 22.002);
  IF ids[1] IS DISTINCT FROM 'd6100000-0000-4000-8000-000000000003'::uuid THEN
    RAISE EXCEPTION 'Nearest deal should come first, got %', ids;
  END IF;

  -- Without a center, the box center is used.
  SELECT count(*) INTO total FROM public.deals_in_bounds(49.999, 21.999, 50.003, 22.003);
  IF total <> 3 THEN
    RAISE EXCEPTION 'Expected 3 deals with the default center, got %', total;
  END IF;

  -- The limit caps the result; asking for limit + 1 tells the app there are more.
  SELECT count(*) INTO total FROM public.deals_in_bounds(49.4, 18.9, 50.6, 21.1, 300);
  IF total <> 300 THEN
    RAISE EXCEPTION 'Expected the limit of 300, got %', total;
  END IF;
  SELECT count(*) INTO total FROM public.deals_in_bounds(49.4, 18.9, 50.6, 21.1, 301);
  IF total <> 301 THEN
    RAISE EXCEPTION 'Expected 301 rows to signal more results, got %', total;
  END IF;
  SELECT count(*) INTO total FROM public.deals_in_bounds(49.4, 18.9, 50.6, 21.1, 100000);
  IF total <> 501 THEN
    RAISE EXCEPTION 'Expected the hard cap of 501, got %', total;
  END IF;

  -- Invalid boxes return nothing instead of an error.
  SELECT count(*) INTO total FROM public.deals_in_bounds(50.1, 22.0, 50.0, 22.1);
  IF total <> 0 THEN
    RAISE EXCEPTION 'Inverted latitude should return nothing, got %', total;
  END IF;
  SELECT count(*) INTO total FROM public.deals_in_bounds(NULL, 22.0, 50.0, 22.1);
  IF total <> 0 THEN
    RAISE EXCEPTION 'NULL bound should return nothing, got %', total;
  END IF;

  -- A world-wide box (span >= 180 degrees) still returns the closest deals.
  SELECT count(*) INTO total FROM public.deals_in_bounds(-90, -180, 90, 180, 300, 50.0, 22.0);
  IF total <> 300 THEN
    RAISE EXCEPTION 'Full-world box should return the limit of 300, got %', total;
  END IF;
  SELECT array_agg(id) INTO ids FROM public.deals_in_bounds(0, -90, 80, 100, 3, 50.0, 22.0);
  IF ids[1] IS DISTINCT FROM 'd6100000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Wide box should return the nearest deal first, got %', ids;
  END IF;

  -- A wide box (but under 180 degrees) must still contain what is inside it:
  -- the great-circle edges of a geography box would miss the deals at 50N.
  SELECT count(*) INTO total FROM public.deals_in_bounds(49, 0, 51, 179.9, 300);
  IF total < 4 THEN
    RAISE EXCEPTION 'Wide lat/lng box lost the deals inside it, got %', total;
  END IF;
  SELECT count(*) INTO total FROM public.deals_in_bounds(49, 40, 51, 179.9, 300);
  IF total <> 0 THEN
    RAISE EXCEPTION 'Wide box must not return deals west of it, got %', total;
  END IF;

  -- KAN-68: one stored chain deal yields one row per branch inside the box.
  SELECT array_agg(location_id ORDER BY location_id) INTO ids
  FROM public.deals_in_bounds(49.999, -30.001, 50.003, -29.999, 300, 50.0, -30.0)
  WHERE id = 'd6100000-0000-4000-8000-000000000010';
  IF ids IS DISTINCT FROM ARRAY[
    'd6000000-0000-4000-8000-000000000010',
    'd6000000-0000-4000-8000-000000000011'
  ]::uuid[] THEN
    RAISE EXCEPTION 'Chain deal should expand to both branches, got %', ids;
  END IF;

  SELECT count(*) INTO total
  FROM public.deals_in_bounds(49.999, -30.001, 50.003, -29.999, 300, 50.0, -30.0)
  WHERE id = 'd6100000-0000-4000-8000-000000000010'
    AND deal_brand_id = 'd6300000-0000-4000-8000-000000000001'
    AND deal_brand_name = 'KAN-68 chain';
  IF total <> 2 THEN
    RAISE EXCEPTION 'Both chain rows should carry the chain scope, got %', total;
  END IF;

  -- A normal deal at a branch of the same chain is not expanded or labelled.
  SELECT count(*) INTO total
  FROM public.deals_in_bounds(49.999, -30.001, 50.003, -29.999, 300, 50.0, -30.0)
  WHERE id = 'd6100000-0000-4000-8000-000000000011';
  IF total <> 1 THEN
    RAISE EXCEPTION 'Normal deal should appear once, got %', total;
  END IF;

  SELECT count(*) INTO total
  FROM public.deals_in_bounds(49.999, -30.001, 50.003, -29.999, 300, 50.0, -30.0)
  WHERE id = 'd6100000-0000-4000-8000-000000000011'
    AND deal_brand_id IS NULL AND deal_brand_name IS NULL;
  IF total <> 1 THEN
    RAISE EXCEPTION 'Normal deal must not be labelled as chain-wide, got %', total;
  END IF;

  -- deals_near applies the radius to each displayed branch and expands the same way.
  SELECT array_agg(location_id ORDER BY location_id) INTO ids
  FROM public.deals_near(50.0, -30.0, 2000, false, 300)
  WHERE id = 'd6100000-0000-4000-8000-000000000010';
  IF ids IS DISTINCT FROM ARRAY[
    'd6000000-0000-4000-8000-000000000010',
    'd6000000-0000-4000-8000-000000000011'
  ]::uuid[] THEN
    RAISE EXCEPTION 'deals_near should expand to both branches, got %', ids;
  END IF;

  -- A normal deal at a chain store is returned once and stays unlabelled.
  SELECT count(*) INTO total
  FROM public.deals_near(50.0, -30.0, 2000, false, 300)
  WHERE id = 'd6100000-0000-4000-8000-000000000011'
    AND deal_brand_id IS NULL AND deal_brand_name IS NULL;
  IF total <> 1 THEN
    RAISE EXCEPTION 'deals_near normal deal should appear once unlabelled, got %', total;
  END IF;

  -- KAN-67: the branch that is displayed decides visibility, so a chain deal
  -- still appears when only another branch is inside the box/radius.
  SELECT array_agg(location_id ORDER BY location_id) INTO ids
  FROM public.deals_in_bounds(50.0005, -30.0015, 50.0015, -29.9995, 300, 50.001, -30.001)
  WHERE id = 'd6100000-0000-4000-8000-000000000010';
  IF ids IS DISTINCT FROM ARRAY[
    'd6000000-0000-4000-8000-000000000011'
  ]::uuid[] THEN
    RAISE EXCEPTION 'Chain deal should appear at the branch inside the box, got %', ids;
  END IF;

  SELECT array_agg(location_id ORDER BY location_id) INTO ids
  FROM public.deals_near(50.001, -30.001, 100, false, 300)
  WHERE id = 'd6100000-0000-4000-8000-000000000010';
  IF ids IS DISTINCT FROM ARRAY[
    'd6000000-0000-4000-8000-000000000011'
  ]::uuid[] THEN
    RAISE EXCEPTION 'deals_near should apply the radius to the displayed branch, got %', ids;
  END IF;

  -- The bounding box predicate uses the GiST index on locations.location.
  plan := '';
  FOR line IN EXECUTE $q$
    EXPLAIN (FORMAT TEXT)
    SELECT l.id FROM public.locations l
    WHERE l.location && st_makeenvelope(21.999, 49.999, 22.003, 50.003, 4326)::geography
  $q$ LOOP
    plan := plan || line || E'\n';
  END LOOP;
  IF plan NOT LIKE '%locations_location_idx%' THEN
    RAISE EXCEPTION 'Bounding box query does not use locations_location_idx: %', plan;
  END IF;

  -- The OR expansion is index-backed: deals by reporting store and by brand.
  plan := '';
  FOR line IN EXECUTE $q$
    EXPLAIN (FORMAT TEXT)
    SELECT l.id
    FROM public.locations l
    JOIN public.deals d ON (
      l.id = d.location_id
      OR (d.brand_id IS NOT NULL AND l.brand_id = d.brand_id)
    )
    WHERE l.location && st_makeenvelope(21.999, 49.999, 22.003, 50.003, 4326)::geography
  $q$ LOOP
    plan := plan || line || E'\n';
  END LOOP;
  IF plan NOT LIKE '%deals_location_id_idx%'
    OR plan NOT LIKE '%deals_brand_id_idx%' THEN
    RAISE EXCEPTION 'Chain expansion does not use both deal indexes: %', plan;
  END IF;
END
$test$;

-- KAN-67: chain scope on stores and deals.
DO $test$
DECLARE
  v_chain_brand         uuid := 'd6300000-0000-4000-8000-000000000001';
  v_chain_deal          uuid := 'd6100000-0000-4000-8000-000000000010';
  v_chain_branch        uuid := 'd6000000-0000-4000-8000-000000000010';
  v_standalone_location uuid := 'd6000000-0000-4000-8000-000000000001';
  v_names   text[];
  v_count   integer;
  v_id      uuid;
  v_brand   uuid;
  v_store   uuid;
  v_status  text;
BEGIN
  -- locations_near exposes the chain of each store.
  SELECT array_agg(brand_name ORDER BY id) INTO v_names
  FROM public.locations_near(50.0, -30.0, 2000, 10);
  IF v_names IS DISTINCT FROM ARRAY[
    'KAN-68 chain',
    'KAN-68 chain'
  ]::text[] THEN
    RAISE EXCEPTION 'locations_near should return the chain name, got %', v_names;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.locations_near(50.0, -30.0, 2000, 10)
  WHERE brand_id = v_chain_brand;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'locations_near should return the chain id, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.locations_near(50.0, 22.0, 2000, 10)
  WHERE brand_id IS NULL AND brand_name IS NULL;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'standalone stores must have no chain, got %', v_count;
  END IF;

  -- A chain-wide deal must be reported at a store of the same chain.
  BEGIN
    INSERT INTO public.deals (location_id, brand_id, category_id, title, moderation_status)
    VALUES (v_standalone_location, v_chain_brand, 'kawa', 'KAN-67 mismatched brand', 'approved');
    RAISE EXCEPTION 'a chain deal at a store of another chain must fail';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  -- submit_deal derives the chain from the selected store (seeded user without
  -- any chain-wide deals).
  PERFORM set_config('request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111113"}', true);

  v_id := public.submit_deal(
    p_category_id => 'kawa',
    p_title => 'KAN-67 chain submission',
    p_location_id => v_chain_branch,
    p_apply_to_all_stores => true
  );

  SELECT brand_id, location_id, moderation_status::text
  INTO v_brand, v_store, v_status
  FROM public.deals
  WHERE id = v_id;

  IF v_brand IS DISTINCT FROM v_chain_brand
    OR v_store IS DISTINCT FROM v_chain_branch
    OR v_status <> 'approved' THEN
    RAISE EXCEPTION 'submit_deal should derive the chain, got % % %',
      v_brand, v_store, v_status;
  END IF;

  -- A normal submission at a chain store stays single-store.
  v_id := public.submit_deal(
    p_category_id => 'kawa',
    p_title => 'KAN-67 normal submission',
    p_location_id => v_chain_branch
  );
  SELECT brand_id INTO v_brand FROM public.deals WHERE id = v_id;
  IF v_brand IS NOT NULL THEN
    RAISE EXCEPTION 'a normal deal must not get a chain, got %', v_brand;
  END IF;

  -- A standalone store cannot be expanded to a chain.
  BEGIN
    PERFORM public.submit_deal(
      p_category_id => 'kawa',
      p_title => 'KAN-67 standalone chain',
      p_location_id => v_standalone_location,
      p_apply_to_all_stores => true
    );
    RAISE EXCEPTION 'a standalone store must not accept a chain-wide deal';
  EXCEPTION WHEN sqlstate '22023' THEN
    NULL;
  END;

  BEGIN
    PERFORM public.submit_deal(
      p_category_id => 'kawa',
      p_title => 'KAN-67 chain without store',
      p_apply_to_all_stores => true
    );
    RAISE EXCEPTION 'a chain-wide deal without a store must fail';
  EXCEPTION WHEN sqlstate '22023' THEN
    NULL;
  END;

  -- Changing the chain scope is a material change and needs re-approval.
  UPDATE public.deals SET brand_id = v_chain_brand WHERE id = v_id;
  SELECT moderation_status::text INTO v_status FROM public.deals WHERE id = v_id;
  IF v_status <> 'needs_approval' THEN
    RAISE EXCEPTION 'changing the chain scope should reset moderation, got %', v_status;
  END IF;

  -- A chain deal cannot be moved to a store outside its chain.
  BEGIN
    UPDATE public.deals SET location_id = v_standalone_location
    WHERE id = v_chain_deal;
    RAISE EXCEPTION 'moving a chain deal outside its chain must fail';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  PERFORM set_config('request.jwt.claims', '', true);

  -- Chain-wide submissions get a tighter cap (seeded user without any).
  PERFORM set_config('request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111114"}', true);

  -- A normal submission at a chain store does not count towards the cap.
  PERFORM public.submit_deal(
    p_category_id => 'kawa',
    p_title => 'KAN-67 normal before cap',
    p_location_id => v_chain_branch
  );

  FOR v_count IN 1..3 LOOP
    PERFORM public.submit_deal(
      p_category_id => 'kawa',
      p_title => 'KAN-67 capped chain ' || v_count,
      p_location_id => v_chain_branch,
      p_apply_to_all_stores => true
    );
  END LOOP;

  BEGIN
    PERFORM public.submit_deal(
      p_category_id => 'kawa',
      p_title => 'KAN-67 capped chain 4',
      p_location_id => v_chain_branch,
      p_apply_to_all_stores => true
    );
    RAISE EXCEPTION 'the fourth chain-wide submission must be rejected';
  EXCEPTION WHEN sqlstate '54000' THEN
    NULL;
  END;

  PERFORM set_config('request.jwt.claims', '', true);
END
$test$;

-- Guests (anon) can call it: EXECUTE grant + table access under security invoker.
SET LOCAL ROLE anon;
DO $test$
DECLARE
  total integer;
BEGIN
  SELECT count(*) INTO total FROM public.deals_in_bounds(49.999, 21.999, 50.003, 22.003);
  IF total <> 3 THEN
    RAISE EXCEPTION 'anon should see the 3 visible deals, got %', total;
  END IF;

  -- RLS itself (not the function's WHERE) hides moderated deals from guests.
  SELECT count(*) INTO total FROM public.deals
  WHERE id IN ('d6100000-0000-4000-8000-000000000005',   -- needs_approval
               'd6100000-0000-4000-8000-000000000006',   -- rejected
               'd6100000-0000-4000-8000-000000000007');  -- pending
  IF total <> 0 THEN
    RAISE EXCEPTION 'RLS should hide moderated deals from anon, got %', total;
  END IF;
END
$test$;
RESET ROLE;

SELECT 'deals_in_bounds tests passed' AS result;

ROLLBACK;

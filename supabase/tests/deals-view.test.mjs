// KAN-84: Integration tests for Deals view (`deals_near`, `deals_in_bounds`),
// deal details RLS, `deal_votes` & `sync_deal_vote_counts`, `bookmarked_deals` RLS,
// and `report_deal` escalation + `deal_reports` RLS.
//
// Run against local Supabase: node --test supabase/tests/deals-view.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createClient } from "@supabase/supabase-js";

const cli = fileURLToPath(
  new URL("../../node_modules/.bin/supabase", import.meta.url),
);
const isWindows = process.platform === "win32";
const status = execFileSync(
  isWindows ? `${cli}.cmd` : cli,
  ["status", "--output", "env"],
  {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    shell: isWindows,
  },
);
const config = Object.fromEntries(
  status
    .split("\n")
    .map((line) => line.match(/^([A-Z_]+)="(.*)"$/))
    .filter(Boolean)
    .map((match) => [match[1], match[2]]),
);
const apiUrl = new URL(config.API_URL);
assert.ok(
  ["localhost", "127.0.0.1", "::1"].includes(apiUrl.hostname),
  "Deals view integration tests must run against local Supabase",
);
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, "Missing local API keys");

const authOptions = { persistSession: false, autoRefreshToken: false };
const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

function uniqueUsername(prefix = "k84") {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
}

async function createUser(options = {}) {
  const email = options.email ?? `kan84-${randomUUID()}@example.com`;
  const password = options.password ?? `Test-${randomUUID()}!`;
  const username = options.username ?? uniqueUsername();

  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      first_name: "Anna",
      last_name: "Testowa",
      age: 26,
      terms_accepted: true,
      username,
    },
  });
  assert.ifError(error);
  return { email, password, userId: data.user.id, username };
}

async function createSignedInFixture(options = {}) {
  const user = await createUser(options);
  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  assert.ifError(signInError);
  return { ...user, client };
}

/**
 * Tracks created rows for a test and deletes them in strict FK order:
 * 1. deals (cascades deal_votes, bookmarked_deals, deal_reports)
 * 2. locations (deals.location_id has no ON DELETE CASCADE)
 * 3. ephemeral auth users
 */
function createCleanup(t) {
  const dealIds = new Set();
  const locationIds = new Set();
  const userIds = new Set();

  t.after(async () => {
    if (dealIds.size > 0) {
      const { error } = await service
        .from("deals")
        .delete()
        .in("id", [...dealIds]);
      assert.ifError(error);
    }
    if (locationIds.size > 0) {
      const { error } = await service
        .from("locations")
        .delete()
        .in("id", [...locationIds]);
      assert.ifError(error);
    }
    for (const userId of userIds) {
      const { error } = await service.auth.admin.deleteUser(userId);
      assert.ifError(error);
    }
  });

  return {
    trackDeal(id) {
      if (id) dealIds.add(id);
    },
    trackLocation(id) {
      if (id) locationIds.add(id);
    },
    trackUser(id) {
      if (id) userIds.add(id);
    },
  };
}

async function createIsolatedLocation(cleanup, opts = {}) {
  const lat = opts.latitude ?? -61.0;
  const lng = opts.longitude ?? -41.0;
  const { data, error } = await service
    .from("locations")
    .insert({
      name: opts.name ?? `Sklep KAN-84 ${randomUUID().slice(0, 8)}`,
      address: opts.address ?? "ul. Widokowa 1",
      location: `SRID=4326;POINT(${lng} ${lat})`,
    })
    .select("id")
    .single();
  assert.ifError(error);
  cleanup.trackLocation(data.id);
  return data.id;
}

async function insertDealAsService(cleanup, fields) {
  const { data, error } = await service
    .from("deals")
    .insert({
      category_id: "kawa",
      title: `Okazja KAN-84 ${randomUUID().slice(0, 6)}`,
      moderation_status: "approved",
      ...fields,
    })
    .select("id")
    .single();
  assert.ifError(error);
  cleanup.trackDeal(data.id);
  return data.id;
}

let primaryUser;
let secondaryUser;
let tertiaryUser;

before(async () => {
  primaryUser = await createSignedInFixture({
    username: uniqueUsername("k84a"),
  });
  secondaryUser = await createSignedInFixture({
    username: uniqueUsername("k84b"),
  });
  tertiaryUser = await createSignedInFixture({
    username: uniqueUsername("k84c"),
  });
});

after(async () => {
  for (const fixture of [primaryUser, secondaryUser, tertiaryUser]) {
    if (fixture?.userId) {
      const { error } = await service.auth.admin.deleteUser(fixture.userId);
      assert.ifError(error);
    }
  }
});

// 1. deals_near RPC edge cases

test("deals_near filters by moderation & expiration, orders by distance, computes is_mine, clamps bounds, and handles out-of-range coords", async (t) => {
  const cleanup = createCleanup(t);
  const originLat = -61.0;
  const originLng = -41.0;

  const nearLocId = await createIsolatedLocation(cleanup, {
    name: "Blisko",
    latitude: originLat,
    longitude: originLng,
  });
  const midLocId = await createIsolatedLocation(cleanup, {
    name: "Średnio",
    latitude: originLat + 0.005, // ~556m
    longitude: originLng,
  });
  const farLocId = await createIsolatedLocation(cleanup, {
    name: "Daleko",
    latitude: originLat + 0.1, // ~11.1 km
    longitude: originLng,
  });

  const approvedMineId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: nearLocId,
    moderation_status: "approved",
    valid_until: null,
    price: 0,
  });
  const inModerationOtherId = await insertDealAsService(cleanup, {
    created_by: secondaryUser.userId,
    location_id: midLocId,
    moderation_status: "in_moderation",
    valid_until: new Date(Date.now() + 3600_000).toISOString(),
    price: null,
  });
  const expiredId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: nearLocId,
    moderation_status: "approved",
    valid_until: new Date(Date.now() - 60_000).toISOString(),
  });
  const farId = await insertDealAsService(cleanup, {
    created_by: secondaryUser.userId,
    location_id: farLocId,
    moderation_status: "approved",
  });

  // Hidden statuses must never be returned by deals_near, even for author
  for (const hiddenStatus of ["pending", "needs_approval", "rejected"]) {
    await insertDealAsService(cleanup, {
      created_by: primaryUser.userId,
      location_id: nearLocId,
      moderation_status: hiddenStatus,
    });
  }

  const anon = anonClient();

  // Default p_include_expired = false, radius = 2000m -> near + mid in distance order
  const authorRes = await primaryUser.client.rpc("deals_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: 2000,
    p_include_expired: false,
    p_limit: 50,
  });
  assert.ifError(authorRes.error);
  assert.deepEqual(
    authorRes.data.map((r) => r.id),
    [approvedMineId, inModerationOtherId],
  );
  assert.equal(authorRes.data[0].is_mine, true);
  assert.equal(authorRes.data[0].price, 0);
  assert.equal(authorRes.data[1].is_mine, false);
  assert.equal(authorRes.data[1].price, null);
  assert.ok(authorRes.data[0].distance_m < authorRes.data[1].distance_m);

  // Secondary user & anon see flipped/false is_mine
  const secondaryRes = await secondaryUser.client.rpc("deals_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: 2000,
  });
  assert.ifError(secondaryRes.error);
  assert.equal(secondaryRes.data[0].is_mine, false);
  assert.equal(secondaryRes.data[1].is_mine, true);

  const anonRes = await anon.rpc("deals_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: 2000,
  });
  assert.ifError(anonRes.error);
  assert.deepEqual(
    anonRes.data.map((r) => r.is_mine),
    [false, false],
  );

  // p_include_expired: true includes the expired approved deal
  const withExpired = await anon.rpc("deals_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: 2000,
    p_include_expired: true,
  });
  assert.ifError(withExpired.error);
  assert.ok(withExpired.data.some((r) => r.id === expiredId));

  // Clamping: p_radius_m <= 0 -> 1m (only origin nearLoc), p_limit <= 0 -> 1
  const minClamped = await anon.rpc("deals_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: -10,
    p_include_expired: false,
    p_limit: 0,
  });
  assert.ifError(minClamped.error);
  assert.deepEqual(
    minClamped.data.map((r) => r.id),
    [approvedMineId],
  );

  // Clamping: p_radius_m = 100000 -> 20000m (includes 11.1 km farId)
  const maxClamped = await anon.rpc("deals_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: 100_000,
    p_include_expired: false,
    p_limit: 50,
  });
  assert.ifError(maxClamped.error);
  assert.deepEqual(
    maxClamped.data.map((r) => r.id),
    [approvedMineId, inModerationOtherId, farId],
  );

  // Out-of-range coordinates return empty array
  const outOfRange = await anon.rpc("deals_near", {
    p_latitude: 95,
    p_longitude: 185,
  });
  assert.ifError(outOfRange.error);
  assert.deepEqual(outOfRange.data, []);
});

// 2. deals_in_bounds RPC edge cases

test("deals_in_bounds handles narrow & wide viewports, visibility filters, is_mine, and empty/inverted boxes", async (t) => {
  const cleanup = createCleanup(t);
  const lat = -62.0;
  const lng = -42.0;

  const insideLocId = await createIsolatedLocation(cleanup, {
    latitude: lat,
    longitude: lng,
  });
  const outsideLocId = await createIsolatedLocation(cleanup, {
    latitude: lat + 2,
    longitude: lng + 2,
  });

  const activeMineId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: insideLocId,
    moderation_status: "approved",
  });
  const inModOtherId = await insertDealAsService(cleanup, {
    created_by: secondaryUser.userId,
    location_id: insideLocId,
    moderation_status: "in_moderation",
  });
  // Excluded: expired, hidden, and outside bounds
  await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: insideLocId,
    moderation_status: "approved",
    valid_until: new Date(Date.now() - 60_000).toISOString(),
  });
  await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: insideLocId,
    moderation_status: "needs_approval",
  });
  await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: outsideLocId,
    moderation_status: "approved",
  });

  const anon = anonClient();

  // Narrow viewport (< 30 deg lng span)
  const narrowAuthor = await primaryUser.client.rpc("deals_in_bounds", {
    p_min_lat: lat - 0.5,
    p_min_lng: lng - 0.5,
    p_max_lat: lat + 0.5,
    p_max_lng: lng + 0.5,
  });
  assert.ifError(narrowAuthor.error);
  assert.deepEqual(
    narrowAuthor.data.map((r) => r.id).sort(),
    [activeMineId, inModOtherId].sort(),
  );
  assert.equal(
    narrowAuthor.data.find((r) => r.id === activeMineId).is_mine,
    true,
  );
  assert.equal(
    narrowAuthor.data.find((r) => r.id === inModOtherId).is_mine,
    false,
  );

  const narrowAnon = await anon.rpc("deals_in_bounds", {
    p_min_lat: lat - 0.5,
    p_min_lng: lng - 0.5,
    p_max_lat: lat + 0.5,
    p_max_lng: lng + 0.5,
  });
  assert.ifError(narrowAnon.error);
  assert.deepEqual(
    narrowAnon.data.map((r) => r.is_mine),
    [false, false],
  );

  // Wide viewport (>= 30 deg lng span) switches to coordinate-range query
  const wideRes = await anon.rpc("deals_in_bounds", {
    p_min_lat: lat - 1,
    p_min_lng: lng - 20,
    p_max_lat: lat + 1,
    p_max_lng: lng + 20,
  });
  assert.ifError(wideRes.error);
  assert.deepEqual(
    wideRes.data.map((r) => r.id).sort(),
    [activeMineId, inModOtherId].sort(),
  );

  // Inverted boxes return [] without error
  for (const box of [
    { p_min_lat: -60, p_min_lng: -42, p_max_lat: -62, p_max_lng: -41 },
    { p_min_lat: -63, p_min_lng: -40, p_max_lat: -61, p_max_lng: -42 },
  ]) {
    const empty = await anon.rpc("deals_in_bounds", box);
    assert.ifError(empty.error);
    assert.deepEqual(empty.data, []);
  }
});

// 3. Deal details SELECT RLS & location join

test("deals SELECT RLS exposes approved/in_moderation publicly with location join and restricts hidden deals to author", async (t) => {
  const cleanup = createCleanup(t);
  const locationId = await createIsolatedLocation(cleanup, {
    name: "Kawiarnia Szczegóły",
    address: "ul. Długa 2",
  });

  const dealsByStatus = {};
  for (const statusName of [
    "approved",
    "in_moderation",
    "pending",
    "needs_approval",
    "rejected",
  ]) {
    dealsByStatus[statusName] = await insertDealAsService(cleanup, {
      created_by: primaryUser.userId,
      location_id: locationId,
      moderation_status: statusName,
      title: `Deal ${statusName}`,
    });
  }

  const anon = anonClient();
  const detailSelect =
    "id, title, moderation_status, locations!deals_location_id_fkey ( name, address, location )";

  for (const viewer of [anon, secondaryUser.client]) {
    for (const publicStatus of ["approved", "in_moderation"]) {
      const res = await viewer
        .from("deals")
        .select(detailSelect)
        .eq("id", dealsByStatus[publicStatus])
        .maybeSingle();
      assert.ifError(res.error);
      assert.ok(res.data, `Expected ${publicStatus} to be visible`);
      assert.equal(res.data.locations.name, "Kawiarnia Szczegóły");
      assert.equal(res.data.locations.address, "ul. Długa 2");
    }

    for (const hiddenStatus of ["pending", "needs_approval", "rejected"]) {
      const res = await viewer
        .from("deals")
        .select("id")
        .eq("id", dealsByStatus[hiddenStatus])
        .maybeSingle();
      assert.ifError(res.error);
      assert.equal(res.data, null, `Expected ${hiddenStatus} to be hidden`);
    }
  }

  // Author can select all 5 of their own deals
  const authorAll = await primaryUser.client
    .from("deals")
    .select("id")
    .in("id", Object.values(dealsByStatus));
  assert.ifError(authorAll.error);
  assert.equal(authorAll.data.length, 5);
});

// 4. deal_votes RLS & sync_deal_vote_counts trigger

test("deal_votes enforces RLS, blocks own/expired/hidden/banned/cross-user votes, and keeps deal counts in sync", async (t) => {
  const cleanup = createCleanup(t);
  const locationId = await createIsolatedLocation(cleanup);

  const activeDealId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: locationId,
    moderation_status: "approved",
  });
  const expiredDealId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: locationId,
    moderation_status: "approved",
    valid_until: new Date(Date.now() - 60_000).toISOString(),
  });
  const hiddenDealId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: locationId,
    moderation_status: "needs_approval",
  });

  const anon = anonClient();

  // Anon cannot read or insert deal_votes
  const anonRead = await anon.from("deal_votes").select("*");
  assert.equal(anonRead.error?.code, "42501");
  const anonInsert = await anon.from("deal_votes").insert({
    deal_id: activeDealId,
    user_id: secondaryUser.userId,
    vote: "confirm",
  });
  assert.equal(anonInsert.error?.code, "42501");

  // Author cannot vote on own deal
  const selfVote = await primaryUser.client.from("deal_votes").insert({
    deal_id: activeDealId,
    user_id: primaryUser.userId,
    vote: "confirm",
  });
  assert.equal(selfVote.error?.code, "42501");

  // Cannot vote on expired or hidden deals
  for (const blockedDealId of [expiredDealId, hiddenDealId]) {
    const res = await secondaryUser.client.from("deal_votes").insert({
      deal_id: blockedDealId,
      user_id: secondaryUser.userId,
      vote: "confirm",
    });
    assert.equal(res.error?.code, "42501");
  }

  // Secondary user inserts confirm -> updates to deny -> deletes vote
  const insVote = await secondaryUser.client.from("deal_votes").insert({
    deal_id: activeDealId,
    user_id: secondaryUser.userId,
    vote: "confirm",
  });
  assert.ifError(insVote.error);

  const afterConfirm = await service
    .from("deals")
    .select("confirmations, denials")
    .eq("id", activeDealId)
    .single();
  assert.deepEqual(afterConfirm.data, { confirmations: 1, denials: 0 });

  // Cross-user isolation: tertiaryUser cannot read, spoof, update, or delete secondaryUser's vote
  const crossRead = await tertiaryUser.client
    .from("deal_votes")
    .select("*")
    .eq("deal_id", activeDealId);
  assert.ifError(crossRead.error);
  assert.deepEqual(crossRead.data, []);

  const spoofInsert = await tertiaryUser.client.from("deal_votes").insert({
    deal_id: activeDealId,
    user_id: secondaryUser.userId,
    vote: "deny",
  });
  assert.equal(spoofInsert.error?.code, "42501");

  const crossUpdate = await tertiaryUser.client
    .from("deal_votes")
    .update({ vote: "deny" })
    .eq("deal_id", activeDealId)
    .eq("user_id", secondaryUser.userId);
  assert.ifError(crossUpdate.error);
  const crossDelete = await tertiaryUser.client
    .from("deal_votes")
    .delete()
    .eq("deal_id", activeDealId)
    .eq("user_id", secondaryUser.userId);
  assert.ifError(crossDelete.error);

  const unchanged = await service
    .from("deals")
    .select("confirmations, denials")
    .eq("id", activeDealId)
    .single();
  assert.deepEqual(unchanged.data, { confirmations: 1, denials: 0 });

  // Owner updates vote from confirm -> deny
  const flipVote = await secondaryUser.client
    .from("deal_votes")
    .update({ vote: "deny" })
    .eq("deal_id", activeDealId)
    .eq("user_id", secondaryUser.userId);
  assert.ifError(flipVote.error);

  const afterDeny = await service
    .from("deals")
    .select("confirmations, denials")
    .eq("id", activeDealId)
    .single();
  assert.deepEqual(afterDeny.data, { confirmations: 0, denials: 1 });

  // Owner deletes vote -> counts return to 0, 0
  const delVote = await secondaryUser.client
    .from("deal_votes")
    .delete()
    .eq("deal_id", activeDealId)
    .eq("user_id", secondaryUser.userId);
  assert.ifError(delVote.error);

  const afterDelete = await service
    .from("deals")
    .select("confirmations, denials")
    .eq("id", activeDealId)
    .single();
  assert.deepEqual(afterDelete.data, { confirmations: 0, denials: 0 });

  // Banned user trigger blocks insert, update, and delete on deal_votes
  const bannedVoter = await createSignedInFixture({
    username: uniqueUsername("k84bv"),
  });
  cleanup.trackUser(bannedVoter.userId);
  const preBanVote = await bannedVoter.client.from("deal_votes").insert({
    deal_id: activeDealId,
    user_id: bannedVoter.userId,
    vote: "confirm",
  });
  assert.ifError(preBanVote.error);

  await service
    .from("profiles")
    .update({
      is_banned: true,
      ban_reason: "Vote abuse",
      banned_at: new Date().toISOString(),
    })
    .eq("id", bannedVoter.userId);

  const bannedUpd = await bannedVoter.client
    .from("deal_votes")
    .update({ vote: "deny" })
    .eq("deal_id", activeDealId)
    .eq("user_id", bannedVoter.userId);
  assert.equal(bannedUpd.error?.code, "42501");
  assert.match(bannedUpd.error.message, /account is banned/i);

  const bannedDel = await bannedVoter.client
    .from("deal_votes")
    .delete()
    .eq("deal_id", activeDealId)
    .eq("user_id", bannedVoter.userId);
  assert.equal(bannedDel.error?.code, "42501");
  assert.match(bannedDel.error.message, /account is banned/i);

  const secondDealId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: locationId,
    moderation_status: "approved",
  });
  const bannedIns = await bannedVoter.client.from("deal_votes").insert({
    deal_id: secondDealId,
    user_id: bannedVoter.userId,
    vote: "confirm",
  });
  assert.equal(bannedIns.error?.code, "42501");
  assert.match(bannedIns.error.message, /account is banned/i);
});

// 5. bookmarked_deals RLS

test("bookmarked_deals allows owner CRUD, prevents duplicates, and isolates users and anon", async (t) => {
  const cleanup = createCleanup(t);
  const locationId = await createIsolatedLocation(cleanup);
  const dealId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: locationId,
    moderation_status: "approved",
  });

  const anon = anonClient();

  // Anon cannot select or insert
  const anonSelect = await anon.from("bookmarked_deals").select("*");
  assert.equal(anonSelect.error?.code, "42501");
  const anonInsert = await anon.from("bookmarked_deals").insert({
    deal_id: dealId,
    user_id: secondaryUser.userId,
  });
  assert.equal(anonInsert.error?.code, "42501");

  // Owner adds bookmark
  const addRes = await secondaryUser.client.from("bookmarked_deals").insert({
    deal_id: dealId,
    user_id: secondaryUser.userId,
  });
  assert.ifError(addRes.error);

  const ownList = await secondaryUser.client
    .from("bookmarked_deals")
    .select("deal_id, user_id")
    .eq("deal_id", dealId);
  assert.ifError(ownList.error);
  assert.deepEqual(ownList.data, [
    { deal_id: dealId, user_id: secondaryUser.userId },
  ]);

  // Duplicate bookmark returns 23505
  const dupRes = await secondaryUser.client.from("bookmarked_deals").insert({
    deal_id: dealId,
    user_id: secondaryUser.userId,
  });
  assert.equal(dupRes.error?.code, "23505");

  // Unknown deal fails policy check
  const unknownDeal = await secondaryUser.client
    .from("bookmarked_deals")
    .insert({
      deal_id: randomUUID(),
      user_id: secondaryUser.userId,
    });
  assert.ok(["42501", "23503"].includes(unknownDeal.error?.code));

  // Cross-user isolation: tertiaryUser cannot read, spoof, or delete secondaryUser's bookmark
  const crossList = await tertiaryUser.client
    .from("bookmarked_deals")
    .select("*")
    .eq("deal_id", dealId);
  assert.ifError(crossList.error);
  assert.deepEqual(crossList.data, []);

  const spoofInsert = await tertiaryUser.client
    .from("bookmarked_deals")
    .insert({
      deal_id: dealId,
      user_id: secondaryUser.userId,
    });
  assert.equal(spoofInsert.error?.code, "42501");

  const crossDelete = await tertiaryUser.client
    .from("bookmarked_deals")
    .delete()
    .eq("deal_id", dealId)
    .eq("user_id", secondaryUser.userId);
  assert.ifError(crossDelete.error);

  const stillBookmarked = await secondaryUser.client
    .from("bookmarked_deals")
    .select("deal_id")
    .eq("deal_id", dealId);
  assert.equal(stillBookmarked.data.length, 1);

  // Owner deletes bookmark cleanly
  const ownDelete = await secondaryUser.client
    .from("bookmarked_deals")
    .delete()
    .eq("deal_id", dealId)
    .eq("user_id", secondaryUser.userId);
  assert.ifError(ownDelete.error);

  const afterDelete = await secondaryUser.client
    .from("bookmarked_deals")
    .select("deal_id")
    .eq("deal_id", dealId);
  assert.deepEqual(afterDelete.data, []);
});

// 6. report_deal RPC escalation & deal_reports RLS

test("report_deal escalates moderation after 3 distinct reporters, blocks self/anon/banned reports, and isolates deal_reports", async (t) => {
  const cleanup = createCleanup(t);
  const locationId = await createIsolatedLocation(cleanup);
  const dealId = await insertDealAsService(cleanup, {
    created_by: primaryUser.userId,
    location_id: locationId,
    moderation_status: "approved",
  });

  const reporter3 = await createSignedInFixture({
    username: uniqueUsername("k84r3"),
  });
  cleanup.trackUser(reporter3.userId);

  const anon = anonClient();

  // Anon cannot call report_deal
  const anonReport = await anon.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: "spam",
  });
  assert.ok(["42501", "28000"].includes(anonReport.error?.code));

  // Direct insert into deal_reports is blocked for authenticated
  const directInsert = await secondaryUser.client.from("deal_reports").insert({
    deal_id: dealId,
    user_id: secondaryUser.userId,
    reason: "direct",
  });
  assert.equal(directInsert.error?.code, "42501");

  // Author cannot report own deal; null / unknown deal_id rejected
  const selfReport = await primaryUser.client.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: "self",
  });
  assert.equal(selfReport.error?.code, "22023");
  assert.match(selfReport.error.message, /cannot report own deal/i);

  const nullDealReport = await secondaryUser.client.rpc("report_deal", {
    p_deal_id: null,
  });
  assert.equal(nullDealReport.error?.code, "22023");

  const unknownDealReport = await secondaryUser.client.rpc("report_deal", {
    p_deal_id: randomUUID(),
  });
  assert.equal(unknownDealReport.error?.code, "23503");

  // 1st distinct report -> 'in_moderation' (still visible to anon)
  const r1 = await secondaryUser.client.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: "Nieaktualna cena",
  });
  assert.ifError(r1.error);
  assert.equal(r1.data, "in_moderation");

  // Repeat report by same user updates reason without incrementing distinct count
  const r1Repeat = await secondaryUser.client.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: "Zaktualizowany powód",
  });
  assert.ifError(r1Repeat.error);
  assert.equal(r1Repeat.data, "in_moderation");

  // 2nd distinct report -> still 'in_moderation'
  const r2 = await tertiaryUser.client.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: "Brak towaru",
  });
  assert.ifError(r2.error);
  assert.equal(r2.data, "in_moderation");

  // deal_reports SELECT RLS shows each reporter only their own report
  const secReports = await secondaryUser.client
    .from("deal_reports")
    .select("user_id, reason")
    .eq("deal_id", dealId);
  assert.ifError(secReports.error);
  assert.deepEqual(secReports.data, [
    { user_id: secondaryUser.userId, reason: "Zaktualizowany powód" },
  ]);

  const stillPublic = await anon
    .from("deals")
    .select("id")
    .eq("id", dealId)
    .maybeSingle();
  assert.ifError(stillPublic.error);
  assert.equal(stillPublic.data.id, dealId);

  // 3rd distinct report -> escalates to 'needs_approval' (hidden from anon & RPCs, visible to author)
  const r3 = await reporter3.client.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: "Wygasła",
  });
  assert.ifError(r3.error);
  assert.equal(r3.data, "needs_approval");

  const hiddenFromAnon = await anon
    .from("deals")
    .select("id")
    .eq("id", dealId)
    .maybeSingle();
  assert.ifError(hiddenFromAnon.error);
  assert.equal(hiddenFromAnon.data, null);

  const visibleToAuthor = await primaryUser.client
    .from("deals")
    .select("id, moderation_status")
    .eq("id", dealId)
    .maybeSingle();
  assert.ifError(visibleToAuthor.error);
  assert.equal(visibleToAuthor.data.moderation_status, "needs_approval");

  // Banned user cannot report deals
  const bannedReporter = await createSignedInFixture({
    username: uniqueUsername("k84br"),
  });
  cleanup.trackUser(bannedReporter.userId);
  await service
    .from("profiles")
    .update({
      is_banned: true,
      ban_reason: "Report spam",
      banned_at: new Date().toISOString(),
    })
    .eq("id", bannedReporter.userId);

  const bannedReport = await bannedReporter.client.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: "spam",
  });
  assert.equal(bannedReport.error?.code, "42501");
  assert.match(bannedReport.error.message, /account is banned/i);
});

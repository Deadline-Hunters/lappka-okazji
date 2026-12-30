// KAN-89: Integration tests for duplicate active promotion blocking in
// `submit_deal` and `find_duplicate_deal` (10 m radius, same store, chain deals).
//
// Run against local Supabase: node --test supabase/tests/duplicate-deal-submission.test.mjs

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
  "Duplicate deal integration tests must run against local Supabase",
);
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, "Missing local API keys");

const authOptions = { persistSession: false, autoRefreshToken: false };
const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

function uniqueUsername(prefix = "k89") {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
}

async function createSignedInFixture() {
  const email = `kan89-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const username = uniqueUsername();

  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      first_name: "Jan",
      last_name: "Testowy",
      age: 27,
      terms_accepted: true,
      username,
    },
  });
  assert.ifError(error);

  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({
    email,
    password,
  });
  assert.ifError(signInError);
  return { email, password, userId: data.user.id, username, client };
}

function createCleanup(t) {
  const dealIds = new Set();
  const locationIds = new Set();
  const brandIds = new Set();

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
    if (brandIds.size > 0) {
      const { error } = await service
        .from("brands")
        .delete()
        .in("id", [...brandIds]);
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
    trackBrand(id) {
      if (id) brandIds.add(id);
    },
  };
}

async function createIsolatedLocation(cleanup, opts = {}) {
  const { data, error } = await service
    .from("locations")
    .insert({
      name: opts.name ?? `Sklep KAN-89 ${randomUUID().slice(0, 8)}`,
      address: opts.address ?? "ul. Testowa 1",
      location: `SRID=4326;POINT(${opts.longitude} ${opts.latitude})`,
      ...(opts.brandId ? { brand_id: opts.brandId } : {}),
    })
    .select("id")
    .single();
  assert.ifError(error);
  cleanup.trackLocation(data.id);
  return data.id;
}

let primaryUser;
let secondaryUser;

before(async () => {
  primaryUser = await createSignedInFixture();
  secondaryUser = await createSignedInFixture();
});

after(async () => {
  for (const fixture of [primaryUser, secondaryUser]) {
    if (fixture?.userId) {
      const { error } = await service.auth.admin.deleteUser(fixture.userId);
      assert.ifError(error);
    }
  }
});

test("submit_deal and find_duplicate_deal block similar active promotions within 10m without orphan locations", async (t) => {
  const cleanup = createCleanup(t);
  const baseLat = -58.1;
  const baseLng = -38.1;
  const sixMetersNorth = baseLat + 6 / 111_195;
  const twentyFiveMetersNorth = baseLat + 25 / 111_195;

  const storeId = await createIsolatedLocation(cleanup, {
    name: `Kawiarnia KAN-89 ${randomUUID().slice(0, 8)}`,
    latitude: baseLat,
    longitude: baseLng,
  });

  const firstRes = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Kawa mrożona -30%",
    p_location_id: storeId,
  });
  assert.ifError(firstRes.error);
  cleanup.trackDeal(firstRes.data);

  const dupLookupNear = await secondaryUser.client.rpc("find_duplicate_deal", {
    p_title: "Promocja: kawa mrozona za 9,99 zł",
    p_location_latitude: sixMetersNorth,
    p_location_longitude: baseLng,
  });
  assert.ifError(dupLookupNear.error);
  assert.equal(dupLookupNear.data.length, 1);
  assert.equal(dupLookupNear.data[0].id, firstRes.data);
  assert.equal(dupLookupNear.data[0].title, "Kawa mrożona -30%");

  const dupLookupFar = await secondaryUser.client.rpc("find_duplicate_deal", {
    p_title: "Promocja: kawa mrozona za 9,99 zł",
    p_location_latitude: twentyFiveMetersNorth,
    p_location_longitude: baseLng,
  });
  assert.ifError(dupLookupFar.error);
  assert.deepEqual(dupLookupFar.data, []);

  const sameStoreDup = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Kawa mrożona za 8 zł",
    p_location_id: storeId,
  });
  assert.equal(sameStoreDup.error?.code, "23505");
  assert.equal(sameStoreDup.error?.details, "Kawa mrożona -30%");

  const orphanName = `OrphanCheck_${randomUUID().slice(0, 8)}`;
  const nearCustomDup = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Promocja: kawa mrozona 25% taniej",
    p_location_name: orphanName,
    p_location_latitude: sixMetersNorth,
    p_location_longitude: baseLng,
  });
  assert.equal(nearCustomDup.error?.code, "23505");
  assert.equal(nearCustomDup.error?.details, "Kawa mrożona -30%");

  const { data: orphanLocations, error: orphanErr } = await service
    .from("locations")
    .select("id")
    .eq("name", orphanName);
  assert.ifError(orphanErr);
  assert.equal(orphanLocations.length, 0);

  const farStoreName = `InnaKawiarnia_${randomUUID().slice(0, 8)}`;
  const farRes = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Kawa mrożona -30%",
    p_location_name: farStoreName,
    p_location_latitude: twentyFiveMetersNorth,
    p_location_longitude: baseLng,
  });
  assert.ifError(farRes.error);
  cleanup.trackDeal(farRes.data);
  const { data: farDealRow } = await service
    .from("deals")
    .select("location_id")
    .eq("id", farRes.data)
    .single();
  cleanup.trackLocation(farDealRow?.location_id);
});

test("submit_deal allows distinct products, expired deals, and rejected deals at the same store", async (t) => {
  const cleanup = createCleanup(t);
  const storeId = await createIsolatedLocation(cleanup, {
    latitude: -58.2,
    longitude: -38.2,
  });

  for (const title of [
    "Sok tłoczony jabłkowy 1l",
    "Sok tłoczony pomarańczowy 1l",
    "Mleko Łaciate 2%",
    "Mleko Łaciate 3,2%",
  ]) {
    const res = await primaryUser.client.rpc("submit_deal", {
      p_category_id: "jedzenie",
      p_title: title,
      p_location_id: storeId,
    });
    assert.ifError(res.error);
    cleanup.trackDeal(res.data);
  }

  const expiringRes = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "jedzenie",
    p_title: "Croissant maślany",
    p_location_id: storeId,
  });
  assert.ifError(expiringRes.error);
  cleanup.trackDeal(expiringRes.data);
  const { error: expireErr } = await service
    .from("deals")
    .update({ valid_until: new Date(Date.now() - 60_000).toISOString() })
    .eq("id", expiringRes.data);
  assert.ifError(expireErr);

  const readdedAfterExpire = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "jedzenie",
    p_title: "Croissant maślany -20%",
    p_location_id: storeId,
  });
  assert.ifError(readdedAfterExpire.error);
  cleanup.trackDeal(readdedAfterExpire.data);

  const rejectedRes = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "jedzenie",
    p_title: "Drożdżówka z serem",
    p_location_id: storeId,
  });
  assert.ifError(rejectedRes.error);
  cleanup.trackDeal(rejectedRes.data);
  const { error: rejectErr } = await service
    .from("deals")
    .update({ moderation_status: "rejected" })
    .eq("id", rejectedRes.data);
  assert.ifError(rejectErr);

  const readdedAfterReject = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "jedzenie",
    p_title: "Drożdżówka z serem za 3 zł",
    p_location_id: storeId,
  });
  assert.ifError(readdedAfterReject.error);
  cleanup.trackDeal(readdedAfterReject.data);
});

test("submit_deal blocks duplicate submission near any branch covered by an active chain-wide deal", async (t) => {
  const cleanup = createCleanup(t);
  const brandName = `Sieć KAN-89 ${randomUUID().slice(0, 8)}`;
  const { data: brand, error: brandErr } = await service
    .from("brands")
    .insert({
      name: brandName,
      logo_url: "https://example.com/logo.png",
    })
    .select("id")
    .single();
  assert.ifError(brandErr);
  cleanup.trackBrand(brand.id);

  const branch1Lat = -58.3;
  const branch2Lat = -58.4;
  const lng = -38.3;

  const branch1Id = await createIsolatedLocation(cleanup, {
    name: `${brandName} #1`,
    latitude: branch1Lat,
    longitude: lng,
    brandId: brand.id,
  });
  const branch2Id = await createIsolatedLocation(cleanup, {
    name: `${brandName} #2`,
    latitude: branch2Lat,
    longitude: lng,
    brandId: brand.id,
  });

  const chainDealRes = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Latte macchiato -25%",
    p_location_id: branch1Id,
    p_apply_to_all_stores: true,
  });
  assert.ifError(chainDealRes.error);
  cleanup.trackDeal(chainDealRes.data);

  const branch2Dup = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Promocja latte macchiato za 11 zł",
    p_location_id: branch2Id,
  });
  assert.equal(branch2Dup.error?.code, "23505");
  assert.equal(branch2Dup.error?.details, "Latte macchiato -25%");

  const nearBranch2Dup = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Latte macchiato taniej",
    p_location_name: `Punkt obok ${randomUUID().slice(0, 6)}`,
    p_location_latitude: branch2Lat + 5 / 111_195,
    p_location_longitude: lng,
  });
  assert.equal(nearBranch2Dup.error?.code, "23505");
  assert.equal(nearBranch2Dup.error?.details, "Latte macchiato -25%");
});

// KAN-83: Integration tests for deal submission (`submit_deal` RPC), `locations_near`,
// `deal-images` Storage RLS, profanity & moderation guards, constraints, rate limits,
// and banned-user enforcement.
//
// Run against local Supabase: node --test supabase/tests/deal-submission.test.mjs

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
  "Deal submission integration tests must run against local Supabase",
);
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, "Missing local API keys");

const authOptions = { persistSession: false, autoRefreshToken: false };
const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

function uniqueUsername(prefix = "k83") {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
}

async function createUser(options = {}) {
  const email = options.email ?? `kan83-${randomUUID()}@example.com`;
  const password = options.password ?? `Test-${randomUUID()}!`;
  const username = options.username ?? uniqueUsername();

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
 * Tracks created rows/objects for a test and deletes them in strict FK order:
 * 1. deals (since deals.location_id has no ON DELETE CASCADE and created_by is SET NULL)
 * 2. locations
 * 3. storage objects in deal-images
 * 4. ephemeral auth users
 */
function createCleanup(t) {
  const dealIds = new Set();
  const locationIds = new Set();
  const storagePaths = new Set();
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
    if (storagePaths.size > 0) {
      const { error } = await service.storage
        .from("deal-images")
        .remove([...storagePaths]);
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
    trackStorage(path) {
      if (path) storagePaths.add(path);
    },
    trackUser(id) {
      if (id) userIds.add(id);
    },
  };
}

async function createIsolatedLocation(cleanup, opts = {}) {
  const lat = opts.latitude ?? -55.0;
  const lng = opts.longitude ?? -35.0;
  const { data, error } = await service
    .from("locations")
    .insert({
      name: opts.name ?? `Sklep KAN-83 ${randomUUID().slice(0, 8)}`,
      address: opts.address ?? "ul. Testowa 1",
      location: `SRID=4326;POINT(${lng} ${lat})`,
    })
    .select("id")
    .single();
  assert.ifError(error);
  cleanup.trackLocation(data.id);
  return data.id;
}

// Minimal valid image byte payloads for Storage bucket MIME validation.
const SAMPLE_JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff,
  0xd9,
]);
const SAMPLE_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
const SAMPLE_WEBP = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x0c, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56,
  0x50, 0x38, 0x20, 0x00, 0x00, 0x00, 0x00,
]);

let primaryUser;
let secondaryUser;

before(async () => {
  primaryUser = await createSignedInFixture({
    username: uniqueUsername("k83a"),
  });
  secondaryUser = await createSignedInFixture({
    username: uniqueUsername("k83b"),
  });
});

after(async () => {
  for (const fixture of [primaryUser, secondaryUser]) {
    if (fixture?.userId) {
      const { error } = await service.auth.admin.deleteUser(fixture.userId);
      assert.ifError(error);
    }
  }
});

// 1. Authentication & direct-table RLS guards

test("anon and authenticated callers cannot bypass submit_deal via direct table inserts, and anon cannot execute submit_deal", async (t) => {
  const cleanup = createCleanup(t);
  const locationId = await createIsolatedLocation(cleanup);
  const anon = anonClient();

  const anonRpc = await anon.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Anon deal attempt",
    p_location_id: locationId,
  });
  assert.ok(anonRpc.error, "Expected anon submit_deal to fail");
  assert.ok(
    ["42501", "28000"].includes(anonRpc.error.code),
    `Unexpected anon submit_deal error code: ${anonRpc.error.code}`,
  );

  const anonDealInsert = await anon.from("deals").insert({
    location_id: locationId,
    category_id: "kawa",
    title: "Direct anon deal",
  });
  assert.equal(anonDealInsert.error?.code, "42501");

  const anonLocInsert = await anon.from("locations").insert({
    name: "Direct anon location",
    location: "SRID=4326;POINT(-35 -55)",
  });
  assert.equal(anonLocInsert.error?.code, "42501");

  const authDealInsert = await primaryUser.client.from("deals").insert({
    created_by: primaryUser.userId,
    location_id: locationId,
    category_id: "kawa",
    title: "Direct auth deal",
  });
  assert.equal(authDealInsert.error?.code, "42501");

  const authLocInsert = await primaryUser.client.from("locations").insert({
    name: "Direct auth location",
    location: "SRID=4326;POINT(-35 -55)",
  });
  assert.equal(authLocInsert.error?.code, "42501");
});

// 2. Happy paths, normalization, public visibility, and 50m location deduplication

test("submit_deal normalizes inputs, persists price 0 vs null, exposes deals publicly, and deduplicates locations within 50m", async (t) => {
  const cleanup = createCleanup(t);
  const anon = anonClient();
  const baseLat = -56.1;
  const baseLng = -36.1;
  const existingLocId = await createIsolatedLocation(cleanup, {
    latitude: baseLat,
    longitude: baseLng,
    name: "Kawiarnia Bazowa KAN-83",
  });

  // Case A: price = 0 (Gratis), old_price set, valid_until = null, padded text
  const freeRes = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "  Darmowe espresso  ",
    p_valid_until: null,
    p_price: 0,
    p_old_price: 12.5,
    p_discount_label: "  GRATIS  ",
    p_coupon_code: "  KAWA0  ",
    p_description: "  Ważne do wyczerpania zapasów  ",
    p_location_id: existingLocId,
  });
  assert.ifError(freeRes.error);
  const freeDealId = freeRes.data;
  cleanup.trackDeal(freeDealId);

  const { data: freeRow, error: freeReadErr } = await service
    .from("deals")
    .select(
      "created_by, location_id, category_id, title, description, price, old_price, discount_label, coupon_code, valid_until, moderation_status",
    )
    .eq("id", freeDealId)
    .single();
  assert.ifError(freeReadErr);
  assert.deepEqual(freeRow, {
    created_by: primaryUser.userId,
    location_id: existingLocId,
    category_id: "kawa",
    title: "Darmowe espresso",
    description: "Ważne do wyczerpania zapasów",
    price: 0,
    old_price: 12.5,
    discount_label: "GRATIS",
    coupon_code: "KAWA0",
    valid_until: null,
    moderation_status: "approved",
  });

  // Publicly visible via anon, secondaryUser, deals_near, and deals_in_bounds
  const anonRead = await anon
    .from("deals")
    .select("id, title, price")
    .eq("id", freeDealId)
    .single();
  assert.ifError(anonRead.error);
  assert.equal(anonRead.data.price, 0);

  const otherRead = await secondaryUser.client
    .from("deals")
    .select("id")
    .eq("id", freeDealId)
    .single();
  assert.ifError(otherRead.error);

  const nearRes = await anon.rpc("deals_near", {
    p_latitude: baseLat,
    p_longitude: baseLng,
    p_radius_m: 500,
    p_include_expired: false,
    p_limit: 20,
  });
  assert.ifError(nearRes.error);
  const nearMatch = nearRes.data.find((d) => d.id === freeDealId);
  assert.ok(nearMatch, "Expected submitted deal in deals_near");
  assert.equal(nearMatch.is_mine, false);
  assert.equal(nearMatch.price, 0);

  const boundsRes = await primaryUser.client.rpc("deals_in_bounds", {
    p_min_lat: baseLat - 0.01,
    p_min_lng: baseLng - 0.01,
    p_max_lat: baseLat + 0.01,
    p_max_lng: baseLng + 0.01,
  });
  assert.ifError(boundsRes.error);
  const boundsMatch = boundsRes.data.find((d) => d.id === freeDealId);
  assert.ok(boundsMatch, "Expected submitted deal in deals_in_bounds");
  assert.equal(boundsMatch.is_mine, true);

  // Case B: price = null, discount_label set, future valid_until, custom location + 50m deduplication
  const futureIso = new Date(
    Date.now() + 3 * 24 * 60 * 60 * 1000,
  ).toISOString();
  const dedupLat = -56.2;
  const dedupLng = -36.2;
  const customStoreName = `Piekarz_${randomUUID().slice(0, 8)}`;

  const customRes1 = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "jedzenie",
    p_title: "Bułki -35%",
    p_valid_until: futureIso,
    p_price: null,
    p_discount_label: "-35%",
    p_location_name: `  ${customStoreName}  `,
    p_location_address: "  ul. Chlebowa 4  ",
    p_location_latitude: dedupLat,
    p_location_longitude: dedupLng,
  });
  assert.ifError(customRes1.error);
  const deal1Id = customRes1.data;
  cleanup.trackDeal(deal1Id);

  const { data: deal1Row, error: deal1Err } = await service
    .from("deals")
    .select("location_id, price, discount_label, valid_until")
    .eq("id", deal1Id)
    .single();
  assert.ifError(deal1Err);
  cleanup.trackLocation(deal1Row.location_id);
  assert.equal(deal1Row.price, null);
  assert.equal(deal1Row.discount_label, "-35%");
  assert.equal(new Date(deal1Row.valid_until).toISOString(), futureIso);

  // Same name in different case within ~15m (0.0001 deg lat ~ 11m) reuses location_id
  const customRes2 = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "jedzenie",
    p_title: "Chleb żytni -20%",
    p_location_name: customStoreName.toUpperCase(),
    p_location_latitude: dedupLat + 0.0001,
    p_location_longitude: dedupLng,
  });
  assert.ifError(customRes2.error);
  const deal2Id = customRes2.data;
  cleanup.trackDeal(deal2Id);

  const { data: deal2Row } = await service
    .from("deals")
    .select("location_id")
    .eq("id", deal2Id)
    .single();
  assert.equal(deal2Row.location_id, deal1Row.location_id);

  // Same name ~200m away (0.002 deg lat ~ 222m) creates a distinct location_id
  const customRes3 = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "jedzenie",
    p_title: "Rogale -15%",
    p_location_name: customStoreName,
    p_location_latitude: dedupLat + 0.002,
    p_location_longitude: dedupLng,
  });
  assert.ifError(customRes3.error);
  const deal3Id = customRes3.data;
  cleanup.trackDeal(deal3Id);

  const { data: deal3Row } = await service
    .from("deals")
    .select("location_id")
    .eq("id", deal3Id)
    .single();
  cleanup.trackLocation(deal3Row.location_id);
  assert.notEqual(deal3Row.location_id, deal1Row.location_id);
});

// 3. Input, CHECK, and FK constraint validation

test("submit_deal validates title, dates, prices, coordinates, field lengths, and foreign keys", async (t) => {
  const cleanup = createCleanup(t);
  const locationId = await createIsolatedLocation(cleanup);

  // Boundary lengths that must succeed: 3 chars and 120 chars
  for (const validTitle of ["ABC", "a".repeat(120)]) {
    const res = await primaryUser.client.rpc("submit_deal", {
      p_category_id: "inne",
      p_title: validTitle,
      p_location_id: locationId,
    });
    assert.ifError(res.error);
    cleanup.trackDeal(res.data);
  }

  const expected22023 = [
    {
      label: "null title",
      args: { p_category_id: "inne", p_title: null, p_location_id: locationId },
    },
    {
      label: "whitespace title",
      args: {
        p_category_id: "inne",
        p_title: "   ",
        p_location_id: locationId,
      },
    },
    {
      label: "short title (2 chars)",
      args: { p_category_id: "inne", p_title: "ab", p_location_id: locationId },
    },
    {
      label: "padded short title",
      args: {
        p_category_id: "inne",
        p_title: "  ab  ",
        p_location_id: locationId,
      },
    },
    {
      label: "long title (121 chars)",
      args: {
        p_category_id: "inne",
        p_title: "a".repeat(121),
        p_location_id: locationId,
      },
    },
    {
      label: "past valid_until",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_valid_until: new Date(Date.now() - 60_000).toISOString(),
        p_location_id: locationId,
      },
    },
    {
      label: "missing location name and id",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_latitude: -55,
        p_location_longitude: -35,
      },
    },
    {
      label: "1-char location name",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_name: "A",
        p_location_latitude: -55,
        p_location_longitude: -35,
      },
    },
    {
      label: "121-char location name",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_name: "A".repeat(121),
        p_location_latitude: -55,
        p_location_longitude: -35,
      },
    },
    {
      label: "missing coordinates without location_id",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_name: "Sklep Bez Koordynatów",
      },
    },
    {
      label: "latitude > 90",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_name: "Sklep",
        p_location_latitude: 90.1,
        p_location_longitude: 19,
      },
    },
    {
      label: "latitude < -90",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_name: "Sklep",
        p_location_latitude: -90.1,
        p_location_longitude: 19,
      },
    },
    {
      label: "longitude > 180",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_name: "Sklep",
        p_location_latitude: 50,
        p_location_longitude: 180.1,
      },
    },
    {
      label: "longitude < -180",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_name: "Sklep",
        p_location_latitude: 50,
        p_location_longitude: -180.1,
      },
    },
  ];

  for (const spec of expected22023) {
    const res = await primaryUser.client.rpc("submit_deal", spec.args);
    assert.equal(res.error?.code, "22023", `Expected 22023 for ${spec.label}`);
  }

  const expected23514 = [
    {
      label: "negative price",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_id: locationId,
        p_price: -0.01,
      },
    },
    {
      label: "old_price equal to price",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_id: locationId,
        p_price: 10,
        p_old_price: 10,
      },
    },
    {
      label: "old_price lower than price",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_id: locationId,
        p_price: 10,
        p_old_price: 5,
      },
    },
    {
      label: "old_price set while price is null",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_id: locationId,
        p_price: null,
        p_old_price: 20,
      },
    },
    {
      label: "description > 1000 chars",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_id: locationId,
        p_description: "d".repeat(1001),
      },
    },
    {
      label: "discount_label > 40 chars",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_id: locationId,
        p_discount_label: "x".repeat(41),
      },
    },
    {
      label: "coupon_code > 64 chars",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_id: locationId,
        p_coupon_code: "c".repeat(65),
      },
    },
    {
      label: "location_address > 200 chars",
      args: {
        p_category_id: "inne",
        p_title: "Valid Title",
        p_location_name: "Sklep Long Addr",
        p_location_address: "u".repeat(201),
        p_location_latitude: -55.5,
        p_location_longitude: -35.5,
      },
    },
  ];

  for (const spec of expected23514) {
    const res = await primaryUser.client.rpc("submit_deal", spec.args);
    assert.equal(res.error?.code, "23514", `Expected 23514 for ${spec.label}`);
  }

  const badCategory = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "nonexistent_cat",
    p_title: "Valid Title",
    p_location_id: locationId,
  });
  assert.equal(badCategory.error?.code, "23503");

  const badLocation = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "inne",
    p_title: "Valid Title",
    p_location_id: randomUUID(),
  });
  assert.equal(badLocation.error?.code, "23503");
});

// 4. Server-side profanity filtering & edit moderation guard

test("submit_deal and deal update trigger enforce Polish profanity rules and protect moderation_status", async (t) => {
  const cleanup = createCleanup(t);
  const locationId = await createIsolatedLocation(cleanup);

  const profanityCases = [
    {
      label: "p_title plain profanity",
      args: {
        p_category_id: "kawa",
        p_title: "Kawa kurwa tanio",
        p_location_id: locationId,
      },
    },
    {
      label: "p_title obfuscated leetspeak",
      args: {
        p_category_id: "kawa",
        p_title: "Kawa kurw4 tanio",
        p_location_id: locationId,
      },
    },
    {
      label: "p_description profanity",
      args: {
        p_category_id: "kawa",
        p_title: "Kawa przelewowa",
        p_description: "Ale chuj na promocji",
        p_location_id: locationId,
      },
    },
    {
      label: "p_discount_label profanity",
      args: {
        p_category_id: "kawa",
        p_title: "Kawa przelewowa",
        p_discount_label: "kurwa",
        p_location_id: locationId,
      },
    },
    {
      label: "p_coupon_code profanity",
      args: {
        p_category_id: "kawa",
        p_title: "Kawa przelewowa",
        p_coupon_code: "CHUJ-10",
        p_location_id: locationId,
      },
    },
    {
      label: "p_location_name profanity",
      args: {
        p_category_id: "kawa",
        p_title: "Kawa przelewowa",
        p_location_name: "Sklep kurwa",
        p_location_latitude: -55.1,
        p_location_longitude: -35.1,
      },
    },
    {
      label: "p_location_address profanity",
      args: {
        p_category_id: "kawa",
        p_title: "Kawa przelewowa",
        p_location_name: "Sklep Czysty",
        p_location_address: "ul. Chuj 5",
        p_location_latitude: -55.2,
        p_location_longitude: -35.2,
      },
    },
  ];

  for (const spec of profanityCases) {
    const res = await primaryUser.client.rpc("submit_deal", spec.args);
    cleanup.trackDeal(res.data);
    assert.equal(res.error?.code, "22023", `Expected 22023 for ${spec.label}`);
    assert.match(res.error.message, /prohibited words/i, spec.label);
  }

  // Benign Polish words must pass
  const benignRes = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "moda",
    p_title: "Sukienka w kuchni",
    p_description: "Ładna sukienka do kupienia obok kuchni",
    p_location_id: locationId,
  });
  assert.ifError(benignRes.error);
  const dealId = benignRes.data;
  cleanup.trackDeal(dealId);

  // Author cannot update deal with profanity
  const profaneUpdate = await primaryUser.client
    .from("deals")
    .update({ title: "Sukienka kurwa" })
    .eq("id", dealId);
  assert.equal(profaneUpdate.error?.code, "22023");
  assert.match(profaneUpdate.error.message, /prohibited words/i);

  // Author cannot directly tamper with moderation_status
  const modTamper = await primaryUser.client
    .from("deals")
    .update({ moderation_status: "rejected" })
    .eq("id", dealId);
  assert.equal(modTamper.error?.code, "42501");

  // Legitimate edit moves moderation_status back to 'needs_approval'
  const validEdit = await primaryUser.client
    .from("deals")
    .update({ title: "Sukienka letnia -20%" })
    .eq("id", dealId);
  assert.ifError(validEdit.error);

  const { data: updatedDeal } = await service
    .from("deals")
    .select("moderation_status")
    .eq("id", dealId)
    .single();
  assert.equal(updatedDeal.moderation_status, "needs_approval");
});

// 5. Deal image storage (`deal-images`) & verified `p_image_url`

test("deal-images bucket enforces MIME and folder RLS, and submit_deal verifies caller-owned images", async (t) => {
  const cleanup = createCleanup(t);
  const locationId = await createIsolatedLocation(cleanup);

  // JPEG, PNG, and WebP uploads in caller's own folder succeed and attach to submitted deals
  const imageSpecs = [
    { ext: "jpg", contentType: "image/jpeg", bytes: SAMPLE_JPEG },
    { ext: "png", contentType: "image/png", bytes: SAMPLE_PNG },
    { ext: "webp", contentType: "image/webp", bytes: SAMPLE_WEBP },
  ];

  for (const spec of imageSpecs) {
    const path = `${primaryUser.userId}/${Date.now()}_${randomUUID().slice(0, 8)}.${spec.ext}`;
    const uploadRes = await primaryUser.client.storage
      .from("deal-images")
      .upload(path, spec.bytes, { contentType: spec.contentType });
    assert.ifError(uploadRes.error);
    cleanup.trackStorage(path);

    const dealRes = await primaryUser.client.rpc("submit_deal", {
      p_category_id: "kawa",
      p_title: `Okazja ze zdjęciem ${spec.ext}`,
      p_location_id: locationId,
      p_image_url: path,
    });
    assert.ifError(dealRes.error);
    cleanup.trackDeal(dealRes.data);

    const { data: persisted } = await service
      .from("deals")
      .select("image_url")
      .eq("id", dealRes.data)
      .single();
    assert.equal(persisted.image_url, path);
  }

  // Disallowed MIME type rejected by bucket
  const badMimePath = `${primaryUser.userId}/note_${randomUUID().slice(0, 8)}.jpg`;
  const badMimeRes = await primaryUser.client.storage
    .from("deal-images")
    .upload(badMimePath, new TextEncoder().encode("plain text"), {
      contentType: "text/plain",
    });
  assert.ok(badMimeRes.error, "Expected bucket to reject text/plain MIME");

  // Upload an image owned by secondaryUser
  const otherPath = `${secondaryUser.userId}/${Date.now()}_other.jpg`;
  const otherUpload = await secondaryUser.client.storage
    .from("deal-images")
    .upload(otherPath, SAMPLE_JPEG, { contentType: "image/jpeg" });
  assert.ifError(otherUpload.error);
  cleanup.trackStorage(otherPath);

  // primaryUser cannot upload into secondaryUser's folder
  const foreignUpload = await primaryUser.client.storage
    .from("deal-images")
    .upload(`${secondaryUser.userId}/${Date.now()}_intrude.jpg`, SAMPLE_JPEG, {
      contentType: "image/jpeg",
    });
  assert.ok(foreignUpload.error, "Expected cross-user folder upload to fail");

  // primaryUser cannot list secondaryUser's folder
  const foreignList = await primaryUser.client.storage
    .from("deal-images")
    .list(secondaryUser.userId);
  assert.ifError(foreignList.error);
  assert.equal(foreignList.data.length, 0);

  // primaryUser cannot delete secondaryUser's image (RLS delete blocks it)
  await primaryUser.client.storage.from("deal-images").remove([otherPath]);
  const stillThere = await secondaryUser.client.storage
    .from("deal-images")
    .list(secondaryUser.userId);
  assert.ifError(stillThere.error);
  assert.ok(
    stillThere.data.some(
      (item) => `${secondaryUser.userId}/${item.name}` === otherPath,
    ),
    "Expected secondaryUser's file to remain untouched after primaryUser delete attempt",
  );

  // Uploader can delete their own image (orphan cleanup), after which submit_deal rejects it
  const ownDeletedPath = `${primaryUser.userId}/${Date.now()}_cleanup.jpg`;
  const ownUp = await primaryUser.client.storage
    .from("deal-images")
    .upload(ownDeletedPath, SAMPLE_JPEG, { contentType: "image/jpeg" });
  assert.ifError(ownUp.error);
  const ownDel = await primaryUser.client.storage
    .from("deal-images")
    .remove([ownDeletedPath]);
  assert.ifError(ownDel.error);

  const invalidImageUrls = [
    { label: "external URL", url: "https://example.com/photo.jpg" },
    { label: "unsupported .gif extension", url: `${primaryUser.userId}/a.gif` },
    { label: "nested subpath", url: `${primaryUser.userId}/sub/a.jpg` },
    { label: "path traversal", url: `../${primaryUser.userId}/a.jpg` },
    {
      label: "non-existent own file",
      url: `${primaryUser.userId}/missing_123.jpg`,
    },
    { label: "other user's real file", url: otherPath },
    { label: "deleted own file", url: ownDeletedPath },
  ];

  for (const spec of invalidImageUrls) {
    const res = await primaryUser.client.rpc("submit_deal", {
      p_category_id: "kawa",
      p_title: "Okazja z błędnym zdjęciem",
      p_location_id: locationId,
      p_image_url: spec.url,
    });
    assert.equal(res.error?.code, "22023", `Expected 22023 for ${spec.label}`);
    assert.match(res.error.message, /image_url must reference/i, spec.label);
  }
});

// 6. Rate limiting (10/hour) & banned user enforcement

test("submit_deal enforces 10 deals/hour per user without blocking others and clears after 1 hour", async (t) => {
  const cleanup = createCleanup(t);
  const rateUser = await createSignedInFixture({
    username: uniqueUsername("k83rl"),
  });
  cleanup.trackUser(rateUser.userId);
  const locationId = await createIsolatedLocation(cleanup);

  const createdIds = [];
  for (let i = 1; i <= 10; i += 1) {
    const res = await rateUser.client.rpc("submit_deal", {
      p_category_id: "kawa",
      p_title: `Okazja limitowa ${i}`,
      p_location_id: locationId,
    });
    assert.ifError(res.error);
    cleanup.trackDeal(res.data);
    createdIds.push(res.data);
  }

  // 11th submission within 1 hour fails with 54000
  const eleventh = await rateUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Okazja ponad limit 11",
    p_location_id: locationId,
  });
  assert.equal(eleventh.error?.code, "54000");
  assert.match(eleventh.error.message, /too many submissions/i);

  // Another user is unaffected by rateUser's limit
  const otherUserRes = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Okazja innego użytkownika",
    p_location_id: locationId,
  });
  assert.ifError(otherUserRes.error);
  cleanup.trackDeal(otherUserRes.data);

  // Backdating one deal by 61 minutes frees a slot
  const sixtyOneMinutesAgo = new Date(
    Date.now() - 61 * 60 * 1000,
  ).toISOString();
  const { error: backdateErr } = await service
    .from("deals")
    .update({ created_at: sixtyOneMinutesAgo })
    .eq("id", createdIds[0]);
  assert.ifError(backdateErr);

  const afterWindow = await rateUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Okazja po wygaśnięciu okna",
    p_location_id: locationId,
  });
  assert.ifError(afterWindow.error);
  cleanup.trackDeal(afterWindow.data);
});

test("banned user cannot submit, update, or delete deals, and unbanning restores submission", async (t) => {
  const cleanup = createCleanup(t);
  const user = await createSignedInFixture({
    username: uniqueUsername("k83ban"),
  });
  cleanup.trackUser(user.userId);
  const locationId = await createIsolatedLocation(cleanup);

  // Create one deal before ban
  const preBan = await user.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Okazja przed banem",
    p_location_id: locationId,
  });
  assert.ifError(preBan.error);
  const preBanDealId = preBan.data;
  cleanup.trackDeal(preBanDealId);

  // Ban user via service role
  const { error: banErr } = await service
    .from("profiles")
    .update({
      is_banned: true,
      ban_reason: "Spam",
      banned_at: new Date().toISOString(),
    })
    .eq("id", user.userId);
  assert.ifError(banErr);

  const bannedSubmit = await user.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Okazja po banie",
    p_location_id: locationId,
  });
  assert.equal(bannedSubmit.error?.code, "42501");
  assert.match(bannedSubmit.error.message, /account is banned/i);

  const bannedUpdate = await user.client
    .from("deals")
    .update({ title: "Edycja po banie" })
    .eq("id", preBanDealId);
  assert.equal(bannedUpdate.error?.code, "42501");
  assert.match(bannedUpdate.error.message, /account is banned/i);

  const bannedDelete = await user.client
    .from("deals")
    .delete()
    .eq("id", preBanDealId);
  assert.equal(bannedDelete.error?.code, "42501");
  assert.match(bannedDelete.error.message, /account is banned/i);

  // Unban user -> submission works again
  const { error: unbanErr } = await service
    .from("profiles")
    .update({ is_banned: false, ban_reason: null, banned_at: null })
    .eq("id", user.userId);
  assert.ifError(unbanErr);

  const postUnban = await user.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Okazja po odbanowaniu",
    p_location_id: locationId,
  });
  assert.ifError(postUnban.error);
  cleanup.trackDeal(postUnban.data);
});

// 7. locations_near RPC edge cases

test("locations_near orders by distance, filters by radius, clamps bounds, and handles out-of-range coords", async (t) => {
  const cleanup = createCleanup(t);
  const originLat = -60.0;
  const originLng = -40.0;

  // Create 3 isolated locations at ~0m, ~556m, and ~2224m from origin
  const nearId = await createIsolatedLocation(cleanup, {
    name: "Sklep Blisko",
    latitude: originLat,
    longitude: originLng,
  });
  const midId = await createIsolatedLocation(cleanup, {
    name: "Sklep Średnio",
    latitude: originLat + 0.005, // ~556m north
    longitude: originLng,
  });
  const farId = await createIsolatedLocation(cleanup, {
    name: "Sklep Daleko",
    latitude: originLat + 0.02, // ~2224m north
    longitude: originLng,
  });

  const anon = anonClient();

  // Radius 1000m includes near + mid (in distance order) and excludes far
  const anonNear = await anon.rpc("locations_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: 1000,
    p_limit: 10,
  });
  assert.ifError(anonNear.error);
  assert.deepEqual(
    anonNear.data.map((row) => row.id),
    [nearId, midId],
  );
  assert.ok(anonNear.data[0].distance_m < anonNear.data[1].distance_m);

  // Limit clamping: p_limit <= 0 clamps to 1
  const limitClamped = await primaryUser.client.rpc("locations_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: 5000,
    p_limit: 0,
  });
  assert.ifError(limitClamped.error);
  assert.equal(limitClamped.data.length, 1);
  assert.equal(limitClamped.data[0].id, nearId);

  // Radius clamping: p_radius_m <= 0 clamps to 1m (includes only origin point, excludes 556m midId)
  const radiusMin = await primaryUser.client.rpc("locations_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: -100,
    p_limit: 10,
  });
  assert.ifError(radiusMin.error);
  assert.deepEqual(
    radiusMin.data.map((row) => row.id),
    [nearId],
  );

  // Huge radius clamps to 50000m and includes all 3
  const radiusMax = await primaryUser.client.rpc("locations_near", {
    p_latitude: originLat,
    p_longitude: originLng,
    p_radius_m: 100_000,
    p_limit: 10,
  });
  assert.ifError(radiusMax.error);
  assert.deepEqual(
    radiusMax.data.map((row) => row.id),
    [nearId, midId, farId],
  );

  // Out-of-range coordinates return empty array without error
  const outOfRange = await anon.rpc("locations_near", {
    p_latitude: 95,
    p_longitude: 185,
  });
  assert.ifError(outOfRange.error);
  assert.deepEqual(outOfRange.data, []);
});

// 8. Duplicate active promotion blocking (KAN-89)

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

  // find_duplicate_deal finds the active deal within 10 m and returns empty outside 10 m.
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

  // Same store duplicate -> 23505 with existing deal title in details.
  const sameStoreDup = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Kawa mrożona za 8 zł",
    p_location_id: storeId,
  });
  assert.equal(sameStoreDup.error?.code, "23505");
  assert.equal(sameStoreDup.error?.details, "Kawa mrożona -30%");

  // Custom pin ~6 m away with different store name -> 23505 and NO orphan location row.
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

  // Same promotion ~25 m away with a distinct store name -> allowed.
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

  // Distinct flavors and numeric fat percentages must all succeed.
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

  // Expired deal does not block re-submission.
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

  // Rejected deal does not block re-submission.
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
  t.after(async () => {
    const { error } = await service.from("brands").delete().eq("id", brand.id);
    assert.ifError(error);
  });

  const branch1Lat = -58.3;
  const branch2Lat = -58.4;
  const lng = -38.3;

  const { data: branch1, error: b1Err } = await service
    .from("locations")
    .insert({
      name: `${brandName} #1`,
      location: `SRID=4326;POINT(${lng} ${branch1Lat})`,
      brand_id: brand.id,
    })
    .select("id")
    .single();
  assert.ifError(b1Err);
  cleanup.trackLocation(branch1.id);

  const { data: branch2, error: b2Err } = await service
    .from("locations")
    .insert({
      name: `${brandName} #2`,
      location: `SRID=4326;POINT(${lng} ${branch2Lat})`,
      brand_id: brand.id,
    })
    .select("id")
    .single();
  assert.ifError(b2Err);
  cleanup.trackLocation(branch2.id);

  const chainDealRes = await primaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Latte macchiato -25%",
    p_location_id: branch1.id,
    p_apply_to_all_stores: true,
  });
  assert.ifError(chainDealRes.error);
  cleanup.trackDeal(chainDealRes.data);

  // Submitting the same offer at branch #2 is blocked by the active chain-wide deal.
  const branch2Dup = await secondaryUser.client.rpc("submit_deal", {
    p_category_id: "kawa",
    p_title: "Promocja latte macchiato za 11 zł",
    p_location_id: branch2.id,
  });
  assert.equal(branch2Dup.error?.code, "23505");
  assert.equal(branch2Dup.error?.details, "Latte macchiato -25%");

  // Submitting a custom pin 5 m from branch #2 is also blocked.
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

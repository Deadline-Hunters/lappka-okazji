// KAN-91 (Step 2): Author username and verified checkmark exposed on deals_near,
// deals_in_bounds, and PostgREST deals queries without leaking private profile rows.
//
// Run against local Supabase: node --test supabase/tests/deal-author-verification.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { createClient } from "@supabase/supabase-js";

const isWindows = process.platform === "win32";
const status = execFileSync(
  isWindows ? "npx" : "supabase",
  isWindows
    ? ["supabase", "status", "--output", "env"]
    : ["status", "--output", "env"],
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
  "Deal author verification tests must run against local Supabase",
);

const authOptions = { persistSession: false, autoRefreshToken: false };
const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

async function createUser(t, prefix) {
  const email = `kan91-auth-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const username = `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 14)}`;

  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      first_name: "Jan",
      last_name: "Testowy",
      age: 26,
      terms_accepted: true,
      username,
    },
  });
  assert.ifError(error);
  const userId = data.user.id;
  t.after(async () => {
    await service.from("deals").delete().eq("created_by", userId);
    const { error: deleteError } = await service.auth.admin.deleteUser(userId);
    assert.ifError(deleteError);
  });

  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({
    email,
    password,
  });
  assert.ifError(signInError);
  return { client, userId, username };
}

async function createIsolatedLocation(t, lat, lng) {
  const { data, error } = await service
    .from("locations")
    .insert({
      name: `Sklep KAN-91A ${randomUUID().slice(0, 8)}`,
      address: "ul. Testowa 2",
      location: `SRID=4326;POINT(${lng} ${lat})`,
    })
    .select("id")
    .single();
  assert.ifError(error);
  t.after(async () => {
    await service.from("deals").delete().eq("location_id", data.id);
    await service.from("locations").delete().eq("id", data.id);
  });
  return data.id;
}

test("deals_near, deals_in_bounds and direct deals select expose author_username and author_is_verified to anon and authenticated", async (t) => {
  const author = await createUser(t, "ver");
  const viewer = await createUser(t, "vw");
  const anon = anonClient();
  const lat = -63.5;
  const lng = -43.5;
  const locationId = await createIsolatedLocation(t, lat, lng);

  const { data: userDeal, error: userDealErr } = await service
    .from("deals")
    .insert({
      created_by: author.userId,
      location_id: locationId,
      category_id: "kawa",
      title: "Okazja autora",
      moderation_status: "approved",
      confirmations: 100,
      denials: 0,
    })
    .select("id")
    .single();
  assert.ifError(userDealErr);

  const { data: systemDeal, error: systemDealErr } = await service
    .from("deals")
    .insert({
      created_by: null,
      location_id: locationId,
      category_id: "kawa",
      title: "Okazja systemowa",
      moderation_status: "approved",
    })
    .select("id")
    .single();
  assert.ifError(systemDealErr);

  // Initially author is unverified (+100 net).
  for (const client of [anon, viewer.client]) {
    const nearRes = await client.rpc("deals_near", {
      p_latitude: lat,
      p_longitude: lng,
      p_radius_m: 1000,
    });
    assert.ifError(nearRes.error);
    const authorRow = nearRes.data.find((row) => row.id === userDeal.id);
    const sysRow = nearRes.data.find((row) => row.id === systemDeal.id);
    assert.equal(authorRow.author_username, author.username);
    assert.equal(authorRow.author_is_verified, false);
    assert.equal(sysRow.author_username, null);
    assert.equal(sysRow.author_is_verified, false);

    const boundsRes = await client.rpc("deals_in_bounds", {
      p_min_lat: lat - 0.1,
      p_min_lng: lng - 0.1,
      p_max_lat: lat + 0.1,
      p_max_lng: lng + 0.1,
    });
    assert.ifError(boundsRes.error);
    const bAuthor = boundsRes.data.find((row) => row.id === userDeal.id);
    assert.equal(bAuthor.author_username, author.username);
    assert.equal(bAuthor.author_is_verified, false);

    const detailRes = await client
      .from("deals")
      .select("id, author_username, author_is_verified")
      .eq("id", userDeal.id)
      .single();
    assert.ifError(detailRes.error);
    assert.equal(detailRes.data.author_username, author.username);
    assert.equal(detailRes.data.author_is_verified, false);
  }

  // Crossing +1000 net votes immediately flips author_is_verified to true everywhere.
  const { error: boostErr } = await service
    .from("deals")
    .update({ confirmations: 1000 })
    .eq("id", userDeal.id);
  assert.ifError(boostErr);

  const nearAfter = await anon.rpc("deals_near", {
    p_latitude: lat,
    p_longitude: lng,
    p_radius_m: 1000,
  });
  assert.ifError(nearAfter.error);
  const authorAfter = nearAfter.data.find((row) => row.id === userDeal.id);
  assert.equal(authorAfter.author_is_verified, true);

  const detailAfter = await viewer.client
    .from("deals")
    .select("id, author_username, author_is_verified")
    .eq("id", userDeal.id)
    .single();
  assert.ifError(detailAfter.error);
  assert.equal(detailAfter.data.author_is_verified, true);

  // Confirm anon still has no direct SELECT access to profiles.
  const profileLeak = await anon.from("profiles").select("username");
  assert.equal(profileLeak.error?.code, "42501");
});

test("author_username and author_is_verified ignore forged deal payloads and enforce DB deal status", async (t) => {
  const hiddenAuthor = await createUser(t, "hid");
  const viewer = await createUser(t, "vw2");
  const anon = anonClient();
  const locationId = await createIsolatedLocation(t, -63.8, -43.8);

  const { data: rejectedDeal, error: rejErr } = await service
    .from("deals")
    .insert({
      created_by: hiddenAuthor.userId,
      location_id: locationId,
      category_id: "kawa",
      title: "Odrzucona okazja",
      moderation_status: "rejected",
      rejection_reason: "Test",
    })
    .select("id")
    .single();
  assert.ifError(rejErr);

  const { data: publicDeal, error: pubErr } = await service
    .from("deals")
    .insert({
      created_by: null,
      location_id: locationId,
      category_id: "kawa",
      title: "Publiczna systemowa okazja",
      moderation_status: "approved",
    })
    .select("id")
    .single();
  assert.ifError(pubErr);

  for (const client of [anon, viewer.client]) {
    const forgedFromRejected = await client.rpc("author_username", {
      p_deal: {
        id: rejectedDeal.id,
        created_by: hiddenAuthor.userId,
        moderation_status: "approved",
      },
    });
    assert.ifError(forgedFromRejected.error);
    assert.equal(forgedFromRejected.data, null);

    const forgedFromPublic = await client.rpc("author_username", {
      p_deal: {
        id: publicDeal.id,
        created_by: hiddenAuthor.userId,
        moderation_status: "approved",
      },
    });
    assert.ifError(forgedFromPublic.error);
    assert.equal(forgedFromPublic.data, null);

    const forgedVerified = await client.rpc("author_is_verified", {
      p_deal: {
        id: rejectedDeal.id,
        created_by: hiddenAuthor.userId,
        moderation_status: "approved",
      },
    });
    assert.ifError(forgedVerified.error);
    assert.equal(forgedVerified.data, false);
  }
});

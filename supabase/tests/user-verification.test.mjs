// KAN-91 (Step 1): Automatic user verification at +1000 net votes, admin override,
// moderation recalculation, live vote updates, and column protection.
//
// Run against local Supabase: node --test supabase/tests/user-verification.test.mjs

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
  "User verification tests must run against local Supabase",
);
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, "Missing local API keys");

const authOptions = { persistSession: false, autoRefreshToken: false };
const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

async function createSignedInUser(t, isAdmin = false) {
  const email = `kan91-ver-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const username = `k91_${randomUUID().replaceAll("-", "").slice(0, 18)}`;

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

  if (isAdmin) {
    const { error: adminError } = await service
      .from("profiles")
      .update({ is_admin: true })
      .eq("id", userId);
    assert.ifError(adminError);
  }

  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({
    email,
    password,
  });
  assert.ifError(signInError);
  return { client, userId, username };
}

async function createTestLocation(t) {
  const { data, error } = await service
    .from("locations")
    .insert({
      name: `Sklep KAN-91 ${randomUUID().slice(0, 8)}`,
      address: "ul. Testowa 1",
      location: "SRID=4326;POINT(19.938 50.062)",
    })
    .select("id")
    .single();
  assert.ifError(error);
  t.after(async () => {
    await service.from("locations").delete().eq("id", data.id);
  });
  return data.id;
}

test("user becomes verified automatically at net +1000 votes (1035 confirm - 35 deny) and unverified at +999", async (t) => {
  const user = await createSignedInUser(t);
  const locationId = await createTestLocation(t);

  const { data: threshold, error: thresholdErr } = await user.client.rpc(
    "verification_net_votes_threshold",
  );
  assert.ifError(thresholdErr);
  assert.equal(threshold, 1000);

  const { data: deal, error: dealErr } = await service
    .from("deals")
    .insert({
      created_by: user.userId,
      location_id: locationId,
      category_id: "kawa",
      title: "Okazja próg 1000",
      moderation_status: "approved",
      confirmations: 1035,
      denials: 36,
    })
    .select("id")
    .single();
  assert.ifError(dealErr);

  let profile = await user.client
    .from("profiles")
    .select("is_verified, net_votes")
    .eq("id", user.userId)
    .single();
  assert.ifError(profile.error);
  assert.equal(profile.data.net_votes, 999);
  assert.equal(profile.data.is_verified, false);

  const { error: updErr } = await service
    .from("deals")
    .update({ denials: 35 })
    .eq("id", deal.id);
  assert.ifError(updErr);

  profile = await user.client
    .from("profiles")
    .select("is_verified, net_votes")
    .eq("id", user.userId)
    .single();
  assert.ifError(profile.error);
  assert.equal(profile.data.net_votes, 1000);
  assert.equal(profile.data.is_verified, true);
});

test("live deal_votes updates and moderation changes recalculate net_votes and verification", async (t) => {
  const author = await createSignedInUser(t);
  const voter = await createSignedInUser(t);
  const locationId = await createTestLocation(t);

  const { data: deal, error: dealErr } = await service
    .from("deals")
    .insert({
      created_by: author.userId,
      location_id: locationId,
      category_id: "jedzenie",
      title: "Okazja na żywo",
      moderation_status: "approved",
      confirmations: 999,
      denials: 0,
    })
    .select("id")
    .single();
  assert.ifError(dealErr);

  let authorProfile = await service
    .from("profiles")
    .select("is_verified, net_votes")
    .eq("id", author.userId)
    .single();
  assert.equal(authorProfile.data.net_votes, 999);
  assert.equal(authorProfile.data.is_verified, false);

  // Confirm vote pushes author to +1000 -> auto-verified.
  const ins = await voter.client.from("deal_votes").insert({
    deal_id: deal.id,
    user_id: voter.userId,
    vote: "confirm",
  });
  assert.ifError(ins.error);

  authorProfile = await service
    .from("profiles")
    .select("is_verified, net_votes")
    .eq("id", author.userId)
    .single();
  assert.equal(authorProfile.data.net_votes, 1000);
  assert.equal(authorProfile.data.is_verified, true);

  // Flipping confirm -> deny drops author to +998 -> auto-unverified.
  const flip = await voter.client
    .from("deal_votes")
    .update({ vote: "deny" })
    .eq("deal_id", deal.id)
    .eq("user_id", voter.userId);
  assert.ifError(flip.error);

  authorProfile = await service
    .from("profiles")
    .select("is_verified, net_votes")
    .eq("id", author.userId)
    .single();
  assert.equal(authorProfile.data.net_votes, 998);
  assert.equal(authorProfile.data.is_verified, false);

  // Deleting deny vote puts author back to +999; in_moderation keeps counting.
  const del = await voter.client
    .from("deal_votes")
    .delete()
    .eq("deal_id", deal.id)
    .eq("user_id", voter.userId);
  assert.ifError(del.error);

  await service
    .from("deals")
    .update({ confirmations: 1000, moderation_status: "in_moderation" })
    .eq("id", deal.id);
  authorProfile = await service
    .from("profiles")
    .select("is_verified, net_votes")
    .eq("id", author.userId)
    .single();
  assert.equal(authorProfile.data.net_votes, 1000);
  assert.equal(authorProfile.data.is_verified, true);

  // Rejecting the deal removes its votes from the author's score.
  await service
    .from("deals")
    .update({ moderation_status: "rejected" })
    .eq("id", deal.id);
  authorProfile = await service
    .from("profiles")
    .select("is_verified, net_votes")
    .eq("id", author.userId)
    .single();
  assert.equal(authorProfile.data.net_votes, 0);
  assert.equal(authorProfile.data.is_verified, false);
});

test("admin manual verification overrides threshold and owners cannot edit protected columns", async (t) => {
  const admin = await createSignedInUser(t, true);
  const lowUser = await createSignedInUser(t);
  const highUser = await createSignedInUser(t);
  const locationId = await createTestLocation(t);

  // Owner cannot update net_votes or is_verified or verified_override.
  for (const patch of [
    { net_votes: 1500 },
    { is_verified: true },
    { verified_override: true },
  ]) {
    const { error } = await lowUser.client
      .from("profiles")
      .update(patch)
      .eq("id", lowUser.userId);
    assert.equal(error?.code, "42501");
  }

  // Admin manually verifies lowUser (<1000 net votes).
  const { error: verifyErr } = await admin.client.rpc(
    "admin_set_user_verified",
    {
      p_user_id: lowUser.userId,
      p_is_verified: true,
    },
  );
  assert.ifError(verifyErr);

  // Even after lowUser gets a deal with 5 net votes, manual override holds.
  await service.from("deals").insert({
    created_by: lowUser.userId,
    location_id: locationId,
    category_id: "kawa",
    title: "Mała okazja",
    moderation_status: "approved",
    confirmations: 5,
    denials: 0,
  });
  let lowProfile = await service
    .from("profiles")
    .select("is_verified, net_votes, verified_override")
    .eq("id", lowUser.userId)
    .single();
  assert.equal(lowProfile.data.net_votes, 5);
  assert.equal(lowProfile.data.is_verified, true);
  assert.equal(lowProfile.data.verified_override, true);

  // Revoking manual verification on <1000 resets override to null so they can earn it later.
  const { error: unverifyLowErr } = await admin.client.rpc(
    "admin_set_user_verified",
    {
      p_user_id: lowUser.userId,
      p_is_verified: false,
    },
  );
  assert.ifError(unverifyLowErr);
  lowProfile = await service
    .from("profiles")
    .select("is_verified, verified_override")
    .eq("id", lowUser.userId)
    .single();
  assert.equal(lowProfile.data.is_verified, false);
  assert.equal(lowProfile.data.verified_override, null);

  // High user reaches +1000 automatically.
  const { data: highDeal, error: highDealErr } = await service
    .from("deals")
    .insert({
      created_by: highUser.userId,
      location_id: locationId,
      category_id: "kawa",
      title: "Popularna okazja",
      moderation_status: "approved",
      confirmations: 1000,
      denials: 0,
    })
    .select("id")
    .single();
  assert.ifError(highDealErr);

  // Admin explicitly revokes verification despite +1000 net votes.
  const { error: revokeHighErr } = await admin.client.rpc(
    "admin_set_user_verified",
    {
      p_user_id: highUser.userId,
      p_is_verified: false,
    },
  );
  assert.ifError(revokeHighErr);

  // Subsequent votes do not clobber admin's explicit revocation.
  await service
    .from("deals")
    .update({ confirmations: 1010 })
    .eq("id", highDeal.id);
  const highProfile = await service
    .from("profiles")
    .select("is_verified, net_votes, verified_override")
    .eq("id", highUser.userId)
    .single();
  assert.equal(highProfile.data.net_votes, 1010);
  assert.equal(highProfile.data.is_verified, false);
  assert.equal(highProfile.data.verified_override, false);

  // admin_list_users exposes net_votes.
  const { data: listedUsers, error: listErr } = await admin.client.rpc(
    "admin_list_users",
    { p_query: highUser.username, p_filter: "all" },
  );
  assert.ifError(listErr);
  assert.equal(listedUsers.length, 1);
  assert.equal(listedUsers[0].net_votes, 1010);
});

// KAN-91 (Step 3): 10% coupon pool reservation for verified users, masked codes
// until claimed, atomic locking under concurrency, and tightened coupons RLS.
//
// Run against local Supabase: node --test supabase/tests/coupon-reservation.test.mjs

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
  "Coupon reservation tests must run against local Supabase",
);

const authOptions = { persistSession: false, autoRefreshToken: false };
const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

async function createUser(t, { isVerified = false } = {}) {
  const email = `kan91-cpn-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const username = `c91_${randomUUID().replaceAll("-", "").slice(0, 14)}`;

  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      first_name: "Anna",
      last_name: "Testowa",
      age: 24,
      terms_accepted: true,
      username,
    },
  });
  assert.ifError(error);
  const userId = data.user.id;
  t.after(async () => {
    const { error: deleteError } = await service.auth.admin.deleteUser(userId);
    assert.ifError(deleteError);
  });

  if (isVerified) {
    const { error: verifyErr } = await service
      .from("profiles")
      .update({ is_verified: true })
      .eq("id", userId);
    assert.ifError(verifyErr);
  }

  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({
    email,
    password,
  });
  assert.ifError(signInError);
  return { client, userId, username };
}

async function createTestCoupon(t, { totalQuantity, code = "SECRET-CODE" }) {
  const brandName = `PoolBrand_${randomUUID().slice(0, 8)}`;
  const { data: brand, error: brandErr } = await service
    .from("brands")
    .insert({ name: brandName, logo_url: "" })
    .select("id")
    .single();
  assert.ifError(brandErr);

  const { data: coupon, error: couponErr } = await service
    .from("coupons")
    .insert({
      brand_id: brand.id,
      category_id: "kawa",
      title: `Kupon pula ${totalQuantity}`,
      code,
      qr_code: `${code}-QR`,
      total_quantity: totalQuantity,
      claimed_count: 0,
    })
    .select("id")
    .single();
  assert.ifError(couponErr);

  t.after(async () => {
    await service.from("coupons").delete().eq("id", coupon.id);
    await service.from("brands").delete().eq("id", brand.id);
  });

  return coupon.id;
}

test("coupon_reserved_quantity matches ceil(10%) formula and 0 for total <= 1", async () => {
  const cases = [
    [1, 0],
    [2, 1],
    [10, 1],
    [11, 2],
    [100, 10],
  ];
  for (const [total, expected] of cases) {
    const { data, error } = await anonClient().rpc("coupon_reserved_quantity", {
      p_total: total,
    });
    assert.ifError(error);
    assert.equal(data, expected, `total=${total}`);
  }
});

test("first 90% are open to unverified users, last 10% are restricted to verified users, and codes stay masked until claimed", async (t) => {
  const couponId = await createTestCoupon(t, {
    totalQuantity: 10,
    code: "POOL10-SECRET",
  });
  const anon = anonClient();
  const regularUsers = [];
  for (let i = 0; i < 10; i += 1) {
    regularUsers.push(await createUser(t, { isVerified: false }));
  }
  const verifiedUser = await createUser(t, { isVerified: true });

  // Before claim, list_available_coupons masks code/qr_code even for verified users.
  const preList = await anon.rpc("list_available_coupons");
  assert.ifError(preList.error);
  const preRow = preList.data.find((row) => row.id === couponId);
  assert.ok(preRow);
  assert.equal(preRow.code, null);
  assert.equal(preRow.qr_code, null);
  assert.equal(preRow.has_code, true);
  assert.equal(preRow.has_qr_code, true);
  assert.equal(preRow.reserved_quantity, 1);

  // Direct table reads of secret columns are denied for everyone, even while
  // the general pool is still open.
  for (const [label, client] of [
    ["anon", anon],
    ["regular", regularUsers[0].client],
    ["verified", verifiedUser.client],
  ]) {
    const directSecrets = await client
      .from("coupons")
      .select("id, code, qr_code")
      .eq("id", couponId);
    assert.equal(
      directSecrets.error?.code,
      "42501",
      `${label} must not read coupon secrets directly`,
    );
  }

  // Anon cannot claim.
  const anonClaim = await anon.rpc("claim_coupon", { p_coupon_id: couponId });
  assert.equal(anonClaim.error?.code, "42501");

  // First 9 unverified users succeed (general 90% pool).
  for (let i = 0; i < 9; i += 1) {
    const res = await regularUsers[i].client
      .rpc("claim_coupon", { p_coupon_id: couponId })
      .single();
    assert.ifError(res.error);
    assert.equal(res.data.code, "POOL10-SECRET");
    assert.equal(res.data.claimed_count, i + 1);
  }

  // Re-claiming by an existing claimant is idempotent.
  const repeat = await regularUsers[0].client
    .rpc("claim_coupon", { p_coupon_id: couponId })
    .single();
  assert.ifError(repeat.error);
  assert.equal(repeat.data.claimed_count, 9);

  // Direct read of coupons row is now blocked for anon and unverified non-claimants.
  const anonLeak = await anon.from("coupons").select("id").eq("id", couponId);
  assert.ifError(anonLeak.error);
  assert.deepEqual(anonLeak.data, []);

  const regularLeak = await regularUsers[9].client
    .from("coupons")
    .select("id")
    .eq("id", couponId);
  assert.ifError(regularLeak.error);
  assert.deepEqual(regularLeak.data, []);

  // 10th unverified user is blocked from claiming the reserved last 10%.
  const blocked = await regularUsers[9].client.rpc("claim_coupon", {
    p_coupon_id: couponId,
  });
  assert.equal(blocked.error?.code, "42501");
  assert.match(blocked.error.message, /reserved for verified/i);

  // Verified user can read and claim the final reserved unit.
  const verifiedClaim = await verifiedUser.client
    .rpc("claim_coupon", { p_coupon_id: couponId })
    .single();
  assert.ifError(verifiedClaim.error);
  assert.equal(verifiedClaim.data.code, "POOL10-SECRET");
  assert.equal(verifiedClaim.data.claimed_count, 10);

  // After pool is sold out, another verified user receives sold out error
  // and cannot read the coupon code directly, while the claimant still can.
  const verified2 = await createUser(t, { isVerified: true });
  const soldOut = await verified2.client.rpc("claim_coupon", {
    p_coupon_id: couponId,
  });
  assert.equal(soldOut.error?.code, "22023");
  assert.match(soldOut.error.message, /sold out/i);

  const verifiedNonClaimantRead = await verified2.client
    .from("coupons")
    .select("id")
    .eq("id", couponId);
  assert.ifError(verifiedNonClaimantRead.error);
  assert.deepEqual(verifiedNonClaimantRead.data, []);

  const claimantSecrets = await verifiedUser.client
    .from("coupons")
    .select("id, code")
    .eq("id", couponId);
  assert.equal(claimantSecrets.error?.code, "42501");

  const claimantRead = await verifiedUser.client
    .from("coupons")
    .select("id")
    .eq("id", couponId);
  assert.ifError(claimantRead.error);
  assert.deepEqual(claimantRead.data, [{ id: couponId }]);

  const postList = await verifiedUser.client.rpc("list_available_coupons");
  assert.ifError(postList.error);
  const postRow = postList.data.find((row) => row.id === couponId);
  assert.ok(postRow);
  assert.equal(postRow.code, "POOL10-SECRET");
  assert.equal(postRow.qr_code, "POOL10-SECRET-QR");
});

test("concurrent claims at the 90% boundary allow only the remaining general-pool units", async (t) => {
  const couponId = await createTestCoupon(t, { totalQuantity: 10 });
  const racers = [];
  for (let i = 0; i < 12; i += 1) {
    racers.push(await createUser(t, { isVerified: false }));
  }

  const results = await Promise.all(
    racers.map((u) =>
      u.client.rpc("claim_coupon", { p_coupon_id: couponId }).single(),
    ),
  );
  const succeeded = results.filter((r) => !r.error);
  const reservedErrors = results.filter(
    (r) =>
      r.error?.code === "42501" &&
      /reserved for verified/i.test(r.error.message),
  );

  assert.equal(succeeded.length, 9);
  assert.equal(reservedErrors.length, 3);
});

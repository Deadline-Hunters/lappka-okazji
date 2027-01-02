// KAN-66 (Step 1): Admin privileges, deal moderation, brand/coupon RLS, and user ban enforcement.
//
// Run against local Supabase: node --test supabase/tests/admin-panel.test.mjs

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
  "Admin panel tests must run against local Supabase",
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
  const email = `kan66-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const username = `k66_${randomUUID().replaceAll("-", "").slice(0, 18)}`;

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

test("regular users cannot elevate privileges, call admin RPCs, or write brands/coupons", async (t) => {
  const { client, userId } = await createSignedInUser(t, false);

  for (const patch of [
    { is_admin: true },
    { is_banned: true },
    { ban_reason: "x" },
  ]) {
    const { error } = await client
      .from("profiles")
      .update(patch)
      .eq("id", userId);
    assert.equal(error?.code, "42501");
  }

  const { error: listError } = await client.rpc("admin_list_moderation_deals", {
    p_filter: "queue",
  });
  assert.equal(listError?.code, "42501");

  const { error: usersError } = await client.rpc("admin_list_users", {});
  assert.equal(usersError?.code, "42501");

  const { error: couponsError } = await client.rpc("admin_list_coupons");
  assert.equal(couponsError?.code, "42501");

  const { error: brandError } = await client
    .from("brands")
    .insert({ name: "Unauthorized Brand", logo_url: "" });
  assert.equal(brandError?.code, "42501");
});

test("admin can review reported deals and restore or reject them", async (t) => {
  const author = await createSignedInUser(t, false);
  const admin = await createSignedInUser(t, true);

  const { data: dealId, error: submitError } = await author.client.rpc(
    "submit_deal",
    {
      p_category_id: "kawa",
      p_title: "Testowa kawa do moderacji",
      p_price: 9.5,
      p_location_name: "Kawiarnia Testowa",
      p_location_address: "ul. Testowa 1",
      p_location_latitude: 50.062,
      p_location_longitude: 19.938,
    },
  );
  assert.ifError(submitError);
  t.after(async () => {
    await service.from("deals").delete().eq("id", dealId);
  });

  for (let i = 0; i < 3; i += 1) {
    const reporter = await createSignedInUser(t, false);
    const { error: reportError } = await reporter.client.rpc("report_deal", {
      p_deal_id: dealId,
      p_reason: `Powód ${i + 1}`,
    });
    assert.ifError(reportError);
  }

  const { data: queue, error: queueError } = await admin.client.rpc(
    "admin_list_moderation_deals",
    { p_filter: "needs_approval" },
  );
  assert.ifError(queueError);
  const item = queue.find((row) => row.id === dealId);
  assert.ok(item, "Reported deal should appear in needs_approval queue");
  assert.equal(item.reports_count, 3);
  assert.ok(item.report_reasons.includes("Powód 3"));

  const { data: approvedStatus, error: approveError } = await admin.client.rpc(
    "admin_moderate_deal",
    { p_deal_id: dealId, p_decision: "approve" },
  );
  assert.ifError(approveError);
  assert.equal(approvedStatus, "approved");

  const { data: remainingReports, error: reportsError } = await service
    .from("deal_reports")
    .select("deal_id")
    .eq("deal_id", dealId);
  assert.ifError(reportsError);
  assert.equal(remainingReports.length, 0);

  const { error: emptyRejectError } = await admin.client.rpc(
    "admin_moderate_deal",
    { p_deal_id: dealId, p_decision: "reject", p_reason: "   " },
  );
  assert.equal(emptyRejectError?.code, "22023");

  const { data: rejectedStatus, error: rejectError } = await admin.client.rpc(
    "admin_moderate_deal",
    { p_deal_id: dealId, p_decision: "reject", p_reason: "Duplikat oferty" },
  );
  assert.ifError(rejectError);
  assert.equal(rejectedStatus, "rejected");
});

test("admin can manage brands and coupons while coupon secrets stay behind RPCs", async (t) => {
  const admin = await createSignedInUser(t, true);
  const reader = anonClient();

  const brandName = `TestBrand_${randomUUID().slice(0, 8)}`;
  const { data: brand, error: brandErr } = await admin.client
    .from("brands")
    .insert({
      name: brandName,
      logo_url: "https://example.com/logo.png",
      logo_background: "#161B2E",
    })
    .select("id")
    .single();
  assert.ifError(brandErr);
  t.after(async () => {
    await service.from("brands").delete().eq("id", brand.id);
  });

  const couponTitle = `Kupon testowy ${randomUUID().slice(0, 6)}`;
  const { data: coupon, error: couponErr } = await admin.client
    .from("coupons")
    .insert({
      brand_id: brand.id,
      category_id: "kawa",
      title: couponTitle,
      price: 7.5,
      old_price: 15,
      discount_label: "-50%",
      code: "TEST50",
    })
    .select("id")
    .single();
  assert.ifError(couponErr);
  t.after(async () => {
    await service.from("coupons").delete().eq("id", coupon.id);
  });

  const { data: publicCoupon, error: readErr } = await reader
    .from("coupons")
    .select("id, title")
    .eq("id", coupon.id)
    .single();
  assert.ifError(readErr);
  assert.equal(publicCoupon.title, couponTitle);

  const { error: secretReadErr } = await reader
    .from("coupons")
    .select("id, code")
    .eq("id", coupon.id);
  assert.equal(secretReadErr?.code, "42501");

  const { data: adminCoupons, error: adminListErr } =
    await admin.client.rpc("admin_list_coupons");
  assert.ifError(adminListErr);
  const adminCoupon = adminCoupons.find((row) => row.id === coupon.id);
  assert.ok(adminCoupon);
  assert.equal(adminCoupon.code, "TEST50");
  assert.equal(adminCoupon.title, couponTitle);

  const { error: deleteCouponErr } = await admin.client
    .from("coupons")
    .delete()
    .eq("id", coupon.id);
  assert.ifError(deleteCouponErr);

  const { error: deleteBrandErr } = await admin.client
    .from("brands")
    .delete()
    .eq("id", brand.id);
  assert.ifError(deleteBrandErr);
});

test("admin can ban users and banned users are blocked from submitting, voting, and reporting", async (t) => {
  const admin = await createSignedInUser(t, true);
  const otherAdmin = await createSignedInUser(t, true);
  const target = await createSignedInUser(t, false);
  const helper = await createSignedInUser(t, false);

  const { data: dealId, error: helperDealErr } = await helper.client.rpc(
    "submit_deal",
    {
      p_category_id: "jedzenie",
      p_title: "Kanapka testowa",
      p_price: 12,
      p_location_name: "Bar Testowy",
      p_location_address: "ul. Długa 2",
      p_location_latitude: 50.064,
      p_location_longitude: 19.936,
    },
  );
  assert.ifError(helperDealErr);
  t.after(async () => {
    await service.from("deals").delete().eq("id", dealId);
  });

  const { error: selfBanErr } = await admin.client.rpc("admin_set_user_ban", {
    p_user_id: admin.userId,
    p_is_banned: true,
    p_reason: "Self",
  });
  assert.equal(selfBanErr?.code, "22023");

  const { error: adminBanErr } = await admin.client.rpc("admin_set_user_ban", {
    p_user_id: otherAdmin.userId,
    p_is_banned: true,
    p_reason: "Nope",
  });
  assert.equal(adminBanErr?.code, "42501");

  const { error: banErr } = await admin.client.rpc("admin_set_user_ban", {
    p_user_id: target.userId,
    p_is_banned: true,
    p_reason: "Spamowanie fałszywych okazji",
  });
  assert.ifError(banErr);

  const { data: ownProfile, error: profileErr } = await target.client
    .from("profiles")
    .select("is_banned, ban_reason")
    .eq("id", target.userId)
    .single();
  assert.ifError(profileErr);
  assert.equal(ownProfile.is_banned, true);
  assert.equal(ownProfile.ban_reason, "Spamowanie fałszywych okazji");

  const { error: bannedSubmitErr } = await target.client.rpc("submit_deal", {
    p_category_id: "jedzenie",
    p_title: "Zbanowana próba",
    p_price: 5,
    p_location_name: "Sklep",
    p_location_latitude: 50.06,
    p_location_longitude: 19.94,
  });
  assert.equal(bannedSubmitErr?.code, "42501");

  const { error: bannedReportErr } = await target.client.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: "Spam",
  });
  assert.equal(bannedReportErr?.code, "42501");

  const { error: bannedVoteErr } = await target.client
    .from("deal_votes")
    .insert({ deal_id: dealId, user_id: target.userId, vote: "confirm" });
  assert.equal(bannedVoteErr?.code, "42501");

  const { error: unbanErr } = await admin.client.rpc("admin_set_user_ban", {
    p_user_id: target.userId,
    p_is_banned: false,
  });
  assert.ifError(unbanErr);

  const { error: voteOkErr } = await target.client
    .from("deal_votes")
    .insert({ deal_id: dealId, user_id: target.userId, vote: "confirm" });
  assert.ifError(voteOkErr);
});

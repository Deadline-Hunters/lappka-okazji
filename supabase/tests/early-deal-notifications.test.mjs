// KAN-91 (Step 4): Remote favorite categories sync, push tokens, immediate map
// visibility, and 20-minute early notification delivery for verified users.
//
// Run against local Supabase: node --test supabase/tests/early-deal-notifications.test.mjs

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
  "Early notification tests must run against local Supabase",
);

const authOptions = { persistSession: false, autoRefreshToken: false };
const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

async function createUser(t, { isVerified = false, isBanned = false } = {}) {
  const email = `kan91-ntf-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const username = `n91_${randomUUID().replaceAll("-", "").slice(0, 14)}`;

  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      first_name: "Jan",
      last_name: "Testowy",
      age: 25,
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

  if (isVerified || isBanned) {
    const { error: updateErr } = await service
      .from("profiles")
      .update({
        is_verified: isVerified,
        is_banned: isBanned,
        ban_reason: isBanned ? "Test ban" : null,
        banned_at: isBanned ? new Date().toISOString() : null,
      })
      .eq("id", userId);
    assert.ifError(updateErr);
  }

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
      name: `Kawiarnia KAN-91N ${randomUUID().slice(0, 8)}`,
      address: "ul. Testowa 9",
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

test("verified users receive matching favorite notifications immediately while unverified users wait 20 minutes and deals are visible on the map right away", async (t) => {
  const author = await createUser(t);
  const verifiedSub = await createUser(t, { isVerified: true });
  const regularSub = await createUser(t, { isVerified: false });
  const otherCatSub = await createUser(t, { isVerified: true });
  const mutedSub = await createUser(t, { isVerified: true });
  const bannedSub = await createUser(t, { isVerified: true, isBanned: true });
  const anon = anonClient();

  const lat = -64.0;
  const lng = -44.0;
  const locationId = await createIsolatedLocation(t, lat, lng);

  // Set preferences (upsert deduplicates categories and rejects unknown ones).
  const badPref = await regularSub.client.rpc("upsert_my_preferences", {
    p_favorite_categories: ["nieistniejaca"],
    p_notifications_enabled: true,
  });
  assert.equal(badPref.error?.code, "23503");

  for (const [user, cats, enabled] of [
    [author, ["kawa"], true],
    [verifiedSub, ["kawa", "kawa"], true],
    [regularSub, ["kawa"], true],
    [otherCatSub, ["moda"], true],
    [mutedSub, ["kawa"], false],
    [bannedSub, ["kawa"], true],
  ]) {
    const res = await user.client.rpc("upsert_my_preferences", {
      p_favorite_categories: cats,
      p_notifications_enabled: enabled,
    });
    assert.ifError(res.error);
  }

  // Publish an approved deal in "kawa".
  const { data: deal, error: dealErr } = await service
    .from("deals")
    .insert({
      created_by: author.userId,
      location_id: locationId,
      category_id: "kawa",
      title: "Espresso 2 za 1",
      moderation_status: "approved",
    })
    .select("id")
    .single();
  assert.ifError(dealErr);

  // Deal is visible immediately on the map for anon, regular, and verified users.
  for (const client of [anon, regularSub.client, verifiedSub.client]) {
    const near = await client.rpc("deals_near", {
      p_latitude: lat,
      p_longitude: lng,
      p_radius_m: 1000,
    });
    assert.ifError(near.error);
    assert.ok(near.data.some((r) => r.id === deal.id));
  }

  // Inspect raw queue rows via service role.
  const { data: rows, error: rowsErr } = await service
    .from("deal_notifications")
    .select("id, user_id, is_early_access, deliver_at, created_at")
    .eq("deal_id", deal.id);
  assert.ifError(rowsErr);
  assert.equal(
    rows.length,
    2,
    "Only verifiedSub and regularSub should be queued",
  );

  const verifiedRow = rows.find((r) => r.user_id === verifiedSub.userId);
  const regularRow = rows.find((r) => r.user_id === regularSub.userId);
  assert.equal(verifiedRow.is_early_access, true);
  assert.equal(regularRow.is_early_access, false);

  const delayMs =
    new Date(regularRow.deliver_at).getTime() -
    new Date(verifiedRow.deliver_at).getTime();
  assert.ok(
    delayMs >= 19 * 60 * 1000 && delayMs <= 21 * 60 * 1000,
    `Expected ~20 min delay, got ${delayMs}ms`,
  );

  // Verified user sees notification immediately via both RPC and direct SELECT RLS.
  const verifiedDue = await verifiedSub.client.rpc(
    "list_due_deal_notifications",
  );
  assert.ifError(verifiedDue.error);
  assert.deepEqual(
    verifiedDue.data.map((r) => r.deal_id),
    [deal.id],
  );

  // Regular user cannot read or list notification before deliver_at.
  const regularDirect = await regularSub.client
    .from("deal_notifications")
    .select("id")
    .eq("deal_id", deal.id);
  assert.ifError(regularDirect.error);
  assert.deepEqual(regularDirect.data, []);

  const regularDue = await regularSub.client.rpc("list_due_deal_notifications");
  assert.ifError(regularDue.error);
  assert.deepEqual(regularDue.data, []);

  // Verified user acknowledges notification so it is not returned again.
  const ack = await verifiedSub.client.rpc("acknowledge_deal_notifications", {
    p_notification_ids: [verifiedRow.id],
  });
  assert.ifError(ack.error);
  assert.equal(ack.data, 1);

  const verifiedAfterAck = await verifiedSub.client.rpc(
    "list_due_deal_notifications",
  );
  assert.deepEqual(verifiedAfterAck.data, []);

  // Once 20 minutes elapse, regular user can see and claim their notification.
  await service
    .from("deal_notifications")
    .update({ deliver_at: new Date(Date.now() - 1000).toISOString() })
    .eq("id", regularRow.id);

  const regularDueAfter = await regularSub.client.rpc(
    "list_due_deal_notifications",
  );
  assert.ifError(regularDueAfter.error);
  assert.deepEqual(
    regularDueAfter.data.map((r) => r.deal_id),
    [deal.id],
  );

  // If the deal gets rejected before delivery, list_due_deal_notifications excludes it.
  await service
    .from("deals")
    .update({ moderation_status: "rejected" })
    .eq("id", deal.id);

  const regularAfterReject = await regularSub.client.rpc(
    "list_due_deal_notifications",
  );
  assert.deepEqual(regularAfterReject.data, []);
});

test("upgrading a user to verified fast-forwards pending notifications and push tokens hand off cleanly", async (t) => {
  const author = await createUser(t);
  const userA = await createUser(t, { isVerified: false });
  const userB = await createUser(t, { isVerified: false });
  const locationId = await createIsolatedLocation(t, -64.5, -44.5);

  await userA.client.rpc("upsert_my_preferences", {
    p_favorite_categories: ["jedzenie"],
    p_notifications_enabled: true,
  });

  const { data: deal, error: dealErr } = await service
    .from("deals")
    .insert({
      created_by: author.userId,
      location_id: locationId,
      category_id: "jedzenie",
      title: "Burger -50%",
      moderation_status: "approved",
    })
    .select("id")
    .single();
  assert.ifError(dealErr);

  // Before verification, userA cannot see the queued notification.
  const before = await userA.client.rpc("list_due_deal_notifications");
  assert.deepEqual(before.data, []);

  // Upgrading userA to verified fast-forwards their pending notification.
  await service
    .from("profiles")
    .update({ is_verified: true })
    .eq("id", userA.userId);

  const after = await userA.client.rpc("list_due_deal_notifications");
  assert.ifError(after.error);
  assert.equal(after.data.length, 1);
  assert.equal(after.data[0].is_early_access, true);

  // Push token registry hands off token cleanly between accounts on the same device.
  const sharedToken = `ExponentPushToken[${randomUUID()}]`;
  assert.ifError(
    (
      await userA.client.rpc("register_push_token", {
        p_token: sharedToken,
        p_platform: "android",
      })
    ).error,
  );
  assert.ifError(
    (
      await userB.client.rpc("register_push_token", {
        p_token: sharedToken,
        p_platform: "android",
      })
    ).error,
  );

  const userATokens = await userA.client
    .from("user_push_tokens")
    .select("token")
    .eq("token", sharedToken);
  assert.deepEqual(userATokens.data, []);

  const userBTokens = await userB.client
    .from("user_push_tokens")
    .select("token")
    .eq("token", sharedToken);
  assert.equal(userBTokens.data.length, 1);

  assert.ifError(
    (
      await userB.client.rpc("unregister_push_token", {
        p_token: sharedToken,
      })
    ).error,
  );

  // Non-service callers cannot claim_due_push_notifications.
  const forbidden = await userA.client.rpc("claim_due_push_notifications", {});
  assert.equal(forbidden.error?.code, "42501");
});

test("claim_due_push_notifications preserves rows for tokenless users and re-checks preferences and bans", async (t) => {
  const author = await createUser(t);
  const pushUser = await createUser(t, { isVerified: true });
  const expoGoUser = await createUser(t, { isVerified: true });
  const mutedLaterUser = await createUser(t, { isVerified: true });
  const bannedLaterUser = await createUser(t, { isVerified: true });
  const locationId = await createIsolatedLocation(t, -65.0, -45.0);

  for (const user of [pushUser, expoGoUser, mutedLaterUser, bannedLaterUser]) {
    assert.ifError(
      (
        await user.client.rpc("upsert_my_preferences", {
          p_favorite_categories: ["kawa"],
          p_notifications_enabled: true,
        })
      ).error,
    );
  }

  const pushToken = `ExponentPushToken[${randomUUID()}]`;
  for (const user of [pushUser, mutedLaterUser, bannedLaterUser]) {
    assert.ifError(
      (
        await user.client.rpc("register_push_token", {
          p_token:
            user === pushUser
              ? pushToken
              : `ExponentPushToken[${randomUUID()}]`,
          p_platform: "android",
        })
      ).error,
    );
  }

  const { data: deal, error: dealErr } = await service
    .from("deals")
    .insert({
      created_by: author.userId,
      location_id: locationId,
      category_id: "kawa",
      title: "Flat White -40%",
      moderation_status: "approved",
    })
    .select("id")
    .single();
  assert.ifError(dealErr);

  // Mute and ban two users before dispatch.
  assert.ifError(
    (
      await mutedLaterUser.client.rpc("upsert_my_preferences", {
        p_favorite_categories: ["kawa"],
        p_notifications_enabled: false,
      })
    ).error,
  );
  assert.ifError(
    (
      await service
        .from("profiles")
        .update({
          is_banned: true,
          ban_reason: "Late ban",
          banned_at: new Date().toISOString(),
        })
        .eq("id", bannedLaterUser.userId)
    ).error,
  );

  // mutedLaterUser and bannedLaterUser must not see the notification via list_due_deal_notifications.
  assert.deepEqual(
    (await mutedLaterUser.client.rpc("list_due_deal_notifications")).data,
    [],
  );
  assert.deepEqual(
    (await bannedLaterUser.client.rpc("list_due_deal_notifications")).data,
    [],
  );

  // Worker claim dispatches only to pushUser; expoGoUser stays undelivered.
  const { data: claimed, error: claimErr } = await service.rpc(
    "claim_due_push_notifications",
    { p_limit: 100 },
  );
  assert.ifError(claimErr);
  const dealClaimed = claimed.filter((row) => row.deal_id === deal.id);
  assert.deepEqual(
    dealClaimed.map((row) => row.user_id),
    [pushUser.userId],
  );
  assert.equal(dealClaimed[0].push_token, pushToken);

  const { data: rawRows, error: rawErr } = await service
    .from("deal_notifications")
    .select("user_id, delivered_at")
    .eq("deal_id", deal.id);
  assert.ifError(rawErr);
  assert.ok(
    rawRows.find((r) => r.user_id === pushUser.userId)?.delivered_at != null,
  );
  assert.equal(
    rawRows.find((r) => r.user_id === expoGoUser.userId)?.delivered_at,
    null,
  );
  assert.equal(
    rawRows.find((r) => r.user_id === mutedLaterUser.userId)?.delivered_at,
    null,
  );
  assert.equal(
    rawRows.find((r) => r.user_id === bannedLaterUser.userId)?.delivered_at,
    null,
  );

  // expoGoUser still receives their notification via list_due_deal_notifications().
  const expoGoDue = await expoGoUser.client.rpc("list_due_deal_notifications");
  assert.ifError(expoGoDue.error);
  assert.deepEqual(
    expoGoDue.data.map((row) => row.deal_id),
    [deal.id],
  );
});

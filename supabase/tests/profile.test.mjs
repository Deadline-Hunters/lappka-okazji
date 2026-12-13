// KAN-82: Advanced edge-case tests for user profile, stats, RLS, constraints,
// registration triggers, personal data masking/reveal rate limits, and
// submissions pagination stability.
//
// Run against local Supabase: node --test supabase/tests/profile.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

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
  "Profile integration tests must run against local Supabase",
);
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, "Missing local API keys");

const authOptions = { persistSession: false, autoRefreshToken: false };
const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

function uniqueUsername(prefix = "k82") {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
}

function defaultMetadata(overrides = {}) {
  return {
    first_name: "Jan",
    last_name: "Kowalski",
    age: 28,
    terms_accepted: true,
    username: uniqueUsername(),
    ...overrides,
  };
}

async function createUser(t, options = {}) {
  const email = options.email ?? `kan82-${randomUUID()}@example.com`;
  const password = options.password ?? `Test-${randomUUID()}!`;
  const metadata = defaultMetadata(options.metadata);

  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: metadata,
  });
  assert.ifError(error);
  const userId = data.user.id;
  if (t) {
    t.after(async () => {
      const { error: deleteError } =
        await service.auth.admin.deleteUser(userId);
      assert.ifError(deleteError);
    });
  }

  if (options.isAdmin) {
    const { error: adminError } = await service
      .from("profiles")
      .update({ is_admin: true })
      .eq("id", userId);
    assert.ifError(adminError);
  }

  return {
    email,
    password,
    userId,
    username: metadata.username,
    firstName: metadata.first_name,
    lastName: metadata.last_name,
  };
}

async function createSignedInFixture(options = {}) {
  const user = await createUser(null, options);
  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  assert.ifError(signInError);

  return {
    ...user,
    client,
  };
}

function assertTriggerRejection(t, { data, error }, label) {
  if (data?.user?.id) {
    const unexpectedUserId = data.user.id;
    t.after(async () => {
      const { error: deleteError } =
        await service.auth.admin.deleteUser(unexpectedUserId);
      assert.ifError(deleteError);
    });
  }
  assert.ok(error, `Expected handle_new_user rejection for ${label}`);
  assert.notEqual(
    error.status,
    429,
    `Unexpected rate-limit error for ${label}: ${error.message}`,
  );
  assert.equal(
    error.status,
    500,
    `Expected HTTP 500 database trigger error for ${label}, got ${error.status}: ${error.message}`,
  );
  assert.match(
    error.message,
    /Database error creating new user/i,
    `Expected database trigger error message for ${label}, got: ${error.message}`,
  );
  assert.equal(data.user, null, `Expected no user to be created for ${label}`);
}

const sharedFixtures = [];
let primaryUser;
let secondaryUser;
let adminUser;

before(async () => {
  primaryUser = await createSignedInFixture({
    email: `jan.kowalski+${randomUUID().slice(0, 6)}@mail.uj.edu.pl`,
    metadata: {
      first_name: "Jan",
      last_name: "Kowalski",
      username: uniqueUsername("k82a"),
    },
  });
  sharedFixtures.push(primaryUser);

  secondaryUser = await createSignedInFixture({
    email: `kan82-${randomUUID()}@example.com`,
    metadata: {
      first_name: "Anna",
      last_name: "Nowak",
      username: uniqueUsername("k82b"),
    },
  });
  sharedFixtures.push(secondaryUser);

  adminUser = await createSignedInFixture({
    email: `kan82-admin-${randomUUID()}@example.com`,
    isAdmin: true,
    metadata: {
      username: uniqueUsername("k82adm"),
    },
  });
  sharedFixtures.push(adminUser);
});

after(async () => {
  const deleteErrors = [];
  for (const fixture of sharedFixtures) {
    const { error } = await service.auth.admin.deleteUser(fixture.userId);
    if (error) {
      deleteErrors.push(error);
    }
  }
  if (deleteErrors.length > 0) {
    throw deleteErrors[0];
  }
});

async function createTestLocation(t, name = "Sklep Testowy KAN-82") {
  const { data, error } = await service
    .from("locations")
    .insert({
      name,
      address: "ul. Testowa 10",
      location: "SRID=4326;POINT(19.9373 50.0617)",
    })
    .select("id")
    .single();
  assert.ifError(error);
  const locationId = data.id;
  t.after(async () => {
    await service.from("deals").delete().eq("location_id", locationId);
    await service.from("locations").delete().eq("id", locationId);
  });
  return locationId;
}

async function insertDealAsService(t, fields) {
  const { data, error } = await service
    .from("deals")
    .insert(fields)
    .select("id")
    .single();
  assert.ifError(error);
  const dealId = data.id;
  t.after(async () => {
    await service.from("deals").delete().eq("id", dealId);
  });
  return dealId;
}

// 1. get_my_profile_stats() edge cases & access control

test("get_my_profile_stats returns zeroes for a new user and counts all own statuses while excluding others", async (t) => {
  const owner = primaryUser;
  const other = secondaryUser;
  const locationId = await createTestLocation(t);

  const initial = await owner.client.rpc("get_my_profile_stats").single();
  assert.ifError(initial.error);
  assert.deepEqual(initial.data, {
    submissions_count: 0,
    confirmations_count: 0,
    lappsy_balance: 0,
  });

  // Owner has deals in approved, in_moderation, needs_approval, rejected, and expired.
  await insertDealAsService(t, {
    created_by: owner.userId,
    location_id: locationId,
    category_id: "kawa",
    title: "Approved deal",
    moderation_status: "approved",
    confirmations: 2,
  });
  await insertDealAsService(t, {
    created_by: owner.userId,
    location_id: locationId,
    category_id: "kawa",
    title: "In moderation deal",
    moderation_status: "in_moderation",
    confirmations: 1,
  });
  await insertDealAsService(t, {
    created_by: owner.userId,
    location_id: locationId,
    category_id: "kawa",
    title: "Needs approval deal",
    moderation_status: "needs_approval",
    confirmations: 3,
  });
  await insertDealAsService(t, {
    created_by: owner.userId,
    location_id: locationId,
    category_id: "kawa",
    title: "Rejected expired deal",
    moderation_status: "rejected",
    valid_until: "2020-01-01T00:00:00.000Z",
    confirmations: 4,
  });

  // Another user's deal with confirmations must not affect owner's stats.
  await insertDealAsService(t, {
    created_by: other.userId,
    location_id: locationId,
    category_id: "kawa",
    title: "Other user deal",
    moderation_status: "approved",
    confirmations: 50,
  });

  const updated = await owner.client.rpc("get_my_profile_stats").single();
  assert.ifError(updated.error);
  assert.deepEqual(updated.data, {
    submissions_count: 4,
    confirmations_count: 10,
    lappsy_balance: 0,
  });
});

test("get_my_profile_stats tracks live vote inserts, vote flips, and vote deletions", async (t) => {
  const author = primaryUser;
  const voter = secondaryUser;
  const locationId = await createTestLocation(t);

  const dealId = await insertDealAsService(t, {
    created_by: author.userId,
    location_id: locationId,
    category_id: "jedzenie",
    title: "Burger testowy",
    moderation_status: "approved",
  });

  const confirmInsert = await voter.client.from("deal_votes").insert({
    deal_id: dealId,
    user_id: voter.userId,
    vote: "confirm",
  });
  assert.ifError(confirmInsert.error);

  let stats = await author.client.rpc("get_my_profile_stats").single();
  assert.ifError(stats.error);
  assert.equal(stats.data.confirmations_count, 1);

  const flipToDeny = await voter.client
    .from("deal_votes")
    .update({ vote: "deny" })
    .eq("deal_id", dealId)
    .eq("user_id", voter.userId);
  assert.ifError(flipToDeny.error);

  stats = await author.client.rpc("get_my_profile_stats").single();
  assert.ifError(stats.error);
  assert.equal(stats.data.confirmations_count, 0);

  const flipToConfirm = await voter.client
    .from("deal_votes")
    .update({ vote: "confirm" })
    .eq("deal_id", dealId)
    .eq("user_id", voter.userId);
  assert.ifError(flipToConfirm.error);

  stats = await author.client.rpc("get_my_profile_stats").single();
  assert.ifError(stats.error);
  assert.equal(stats.data.confirmations_count, 1);

  const deleteVote = await voter.client
    .from("deal_votes")
    .delete()
    .eq("deal_id", dealId)
    .eq("user_id", voter.userId);
  assert.ifError(deleteVote.error);

  stats = await author.client.rpc("get_my_profile_stats").single();
  assert.ifError(stats.error);
  assert.equal(stats.data.confirmations_count, 0);
});

test("anonymous clients cannot call get_my_profile_stats and banned users still see their ban state and stats", async (t) => {
  const anon = anonClient();
  const anonRes = await anon.rpc("get_my_profile_stats");
  assert.equal(anonRes.error?.code, "42501");

  const admin = adminUser;
  const target = secondaryUser;
  t.after(async () => {
    const { error: unbanErr } = await service
      .from("profiles")
      .update({ is_banned: false, ban_reason: null, banned_at: null })
      .eq("id", target.userId);
    assert.ifError(unbanErr);
  });

  const banRes = await admin.client.rpc("admin_set_user_ban", {
    p_user_id: target.userId,
    p_is_banned: true,
    p_reason: "Naruszenie regulaminu",
  });
  assert.ifError(banRes.error);

  const profileRes = await target.client
    .from("profiles")
    .select("id, is_banned, ban_reason, banned_at")
    .eq("id", target.userId)
    .single();
  assert.ifError(profileRes.error);
  assert.equal(profileRes.data.is_banned, true);
  assert.equal(profileRes.data.ban_reason, "Naruszenie regulaminu");
  assert.ok(profileRes.data.banned_at);

  const statsRes = await target.client.rpc("get_my_profile_stats").single();
  assert.ifError(statsRes.error);
  assert.deepEqual(statsRes.data, {
    submissions_count: 0,
    confirmations_count: 0,
    lappsy_balance: 0,
  });
});

// 2. Profile RLS, column protection & constraint boundaries

test("cross-user profile isolation prevents reading or updating another user's profile", async () => {
  const userA = primaryUser;
  const userB = secondaryUser;

  const readB = await userA.client
    .from("profiles")
    .select("id, username")
    .eq("id", userB.userId);
  assert.ifError(readB.error);
  assert.deepEqual(readB.data, []);

  const updateB = await userA.client
    .from("profiles")
    .update({ username: uniqueUsername("hijack") })
    .eq("id", userB.userId)
    .select("id");
  assert.ifError(updateB.error);
  assert.deepEqual(updateB.data, []);

  const checkB = await userB.client
    .from("profiles")
    .select("username")
    .eq("id", userB.userId)
    .single();
  assert.ifError(checkB.error);
  assert.equal(checkB.data.username, userB.username);
});

test("owner cannot tamper with protected profile columns", async () => {
  const user = primaryUser;

  for (const patch of [
    { lappsy_balance: 9999 },
    { is_verified: true },
    { terms_accepted: false },
    { age: 99 },
    { created_at: "2000-01-01T00:00:00.000Z" },
  ]) {
    const { error } = await user.client
      .from("profiles")
      .update(patch)
      .eq("id", user.userId);
    assert.equal(
      error?.code,
      "42501",
      `Expected 42501 when updating ${Object.keys(patch).join(",")}`,
    );
  }
});

test("username uniqueness is case-insensitive and constraint boundaries are enforced", async (t) => {
  const baseName = `CaseTest_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  await createUser(t, {
    metadata: { username: baseName },
  });
  const userB = secondaryUser;
  t.after(async () => {
    const { error: restoreErr } = await service
      .from("profiles")
      .update({
        username: userB.username,
        first_name: userB.firstName,
        last_name: userB.lastName,
      })
      .eq("id", userB.userId);
    assert.ifError(restoreErr);
  });

  // Case-swapped collision fails with 23505.
  const collision = await userB.client
    .from("profiles")
    .update({ username: baseName.toUpperCase() })
    .eq("id", userB.userId);
  assert.equal(collision.error?.code, "23505");

  // Boundary lengths (3 and 30 chars) succeed.
  for (const valid of [
    `a_${randomUUID().slice(0, 1)}`,
    `u_${"x".repeat(28)}`,
  ]) {
    assert.ok(valid.length === 3 || valid.length === 30);
    const { error } = await userB.client
      .from("profiles")
      .update({ username: valid })
      .eq("id", userB.userId);
    assert.ifError(error);
  }

  // Invalid usernames fail check constraint (23514).
  for (const invalid of [
    "ab",
    "u".repeat(31),
    "jan kowalski",
    "jan-kowalski",
    "żółć_1",
  ]) {
    const { error } = await userB.client
      .from("profiles")
      .update({ username: invalid })
      .eq("id", userB.userId);
    assert.equal(error?.code, "23514", `Expected 23514 for "${invalid}"`);
  }

  // first_name / last_name 60-char boundary passes, 61-char fails.
  const okName = "A".repeat(60);
  const tooLongName = "B".repeat(61);

  const okUpdate = await userB.client
    .from("profiles")
    .update({ first_name: okName, last_name: okName })
    .eq("id", userB.userId);
  assert.ifError(okUpdate.error);

  const badFirst = await userB.client
    .from("profiles")
    .update({ first_name: tooLongName })
    .eq("id", userB.userId);
  assert.equal(badFirst.error?.code, "23514");

  const badLast = await userB.client
    .from("profiles")
    .update({ last_name: tooLongName })
    .eq("id", userB.userId);
  assert.equal(badLast.error?.code, "23514");
});

// 3. Registration trigger (handle_new_user) boundary & validation edge cases

test("handle_new_user accepts boundary ages (1 and 120) and trims padded names", async (t) => {
  const youngest = await createUser(t, {
    metadata: {
      first_name: "  Jan  ",
      last_name: "  Nowak  ",
      age: 1,
      terms_accepted: true,
    },
  });
  const oldest = await createUser(t, {
    metadata: {
      first_name: "Maria",
      last_name: "Zielińska",
      age: 120,
      terms_accepted: true,
    },
  });

  const { data: youngestProfile, error: e1 } = await service
    .from("profiles")
    .select("first_name, last_name, age")
    .eq("id", youngest.userId)
    .single();
  assert.ifError(e1);
  assert.deepEqual(youngestProfile, {
    first_name: "Jan",
    last_name: "Nowak",
    age: 1,
  });

  const { data: oldestProfile, error: e2 } = await service
    .from("profiles")
    .select("age")
    .eq("id", oldest.userId)
    .single();
  assert.ifError(e2);
  assert.equal(oldestProfile.age, 120);
});

test("handle_new_user rejects invalid ages, whitespace-only names, and duplicate usernames", async (t) => {
  const existingUsername = `DupUser_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const existing = await createUser(t, {
    metadata: { username: existingUsername },
  });

  for (const invalidAge of [0, 121, -1, 25.5, "25"]) {
    const result = await service.auth.admin.createUser({
      email: `kan82-badage-${randomUUID()}@example.com`,
      password: `Test-${randomUUID()}!`,
      email_confirm: true,
      user_metadata: defaultMetadata({ age: invalidAge }),
    });
    assertTriggerRejection(t, result, `age=${String(invalidAge)}`);
  }

  for (const badNames of [
    { first_name: "   ", last_name: "Nowak" },
    { first_name: "Anna", last_name: "   " },
  ]) {
    const result = await service.auth.admin.createUser({
      email: `kan82-badname-${randomUUID()}@example.com`,
      password: `Test-${randomUUID()}!`,
      email_confirm: true,
      user_metadata: defaultMetadata(badNames),
    });
    assertTriggerRejection(t, result, "whitespace-only name");
  }

  // Case-insensitive duplicate username fails without modifying existing profile.
  const dupRes = await service.auth.admin.createUser({
    email: `kan82-dup-${randomUUID()}@example.com`,
    password: `Test-${randomUUID()}!`,
    email_confirm: true,
    user_metadata: defaultMetadata({
      first_name: "Intruz",
      username: existingUsername.toLowerCase(),
    }),
  });
  assertTriggerRejection(t, dupRes, "duplicate username");

  const { data: existingAfter, error: checkError } = await service
    .from("profiles")
    .select("first_name, username")
    .eq("id", existing.userId)
    .single();
  assert.ifError(checkError);
  assert.equal(existingAfter.first_name, "Jan");
  assert.equal(existingAfter.username, existingUsername);
});

// 4. Personal data masking & reveal advanced edge cases

test("personal data masking handles Unicode Polish initials, single-char names, whitespace, and subdomain emails", async (t) => {
  const user = primaryUser;
  t.after(async () => {
    const { error: restoreErr } = await service
      .from("profiles")
      .update({
        first_name: user.firstName,
        last_name: user.lastName,
      })
      .eq("id", user.userId);
    assert.ifError(restoreErr);
  });

  // Update first_name with leading/trailing spaces via owner update and verify mask trims.
  const { error: padErr } = await user.client
    .from("profiles")
    .update({ first_name: "  Łukasz  ", last_name: "Ź" })
    .eq("id", user.userId);
  assert.ifError(padErr);

  const masked = await user.client.rpc("get_my_personal_data_masked").single();
  assert.ifError(masked.error);
  assert.deepEqual(masked.data, {
    first_name: "Ł*****",
    last_name: "Ź*****",
    email: "j****@m****.pl",
  });

  // Whitespace-only name masks to null.
  const { error: wsErr } = await user.client
    .from("profiles")
    .update({ first_name: "   " })
    .eq("id", user.userId);
  assert.ifError(wsErr);

  const maskedAfterWs = await user.client
    .rpc("get_my_personal_data_masked")
    .single();
  assert.ifError(maskedAfterWs.error);
  assert.equal(maskedAfterWs.data.first_name, null);
});

test("reveal_my_personal_data serializes concurrent bursts, preserves failure window across success, expires after 15m, and isolates users", async (t) => {
  const userA = primaryUser;
  const userB = secondaryUser;
  t.after(async () => {
    const { error: cleanupErr } = await service
      .from("personal_data_reveal_attempts")
      .delete()
      .eq("user_id", userA.userId);
    assert.ifError(cleanupErr);
  });

  // Concurrent burst of 6 wrong passwords: advisory lock guarantees 4 invalid + 2 lockout.
  const burst = await Promise.all(
    Array.from({ length: 6 }, () =>
      userA.client
        .rpc("reveal_my_personal_data", { p_password: "wrong-password" })
        .single(),
    ),
  );
  for (const res of burst) {
    assert.ifError(res.error);
  }
  const statuses = burst.map((r) => r.data.status);
  assert.equal(statuses.filter((s) => s === "invalid_password").length, 4);
  assert.equal(statuses.filter((s) => s === "too_many_attempts").length, 2);

  // User A lockout does NOT affect User B.
  const userBReveal = await userB.client
    .rpc("reveal_my_personal_data", { p_password: userB.password })
    .single();
  assert.ifError(userBReveal.error);
  assert.equal(userBReveal.data.status, "ok");

  // Backdate User A's attempts by 16 minutes -> lockout window clears.
  const sixteenMinutesAgo = new Date(Date.now() - 16 * 60 * 1000).toISOString();
  const { error: backdateErr } = await service
    .from("personal_data_reveal_attempts")
    .update({ attempted_at: sixteenMinutesAgo })
    .eq("user_id", userA.userId);
  assert.ifError(backdateErr);

  // Verify successful reveal does NOT reset the failure counter within the 15-min window:
  // 4 wrong -> 1 correct ('ok') -> 5th wrong immediately triggers 'too_many_attempts'.
  for (let i = 0; i < 4; i += 1) {
    const r = await userA.client
      .rpc("reveal_my_personal_data", { p_password: "wrong-again" })
      .single();
    assert.ifError(r.error);
    assert.equal(r.data.status, "invalid_password");
  }

  const okBetweenFailures = await userA.client
    .rpc("reveal_my_personal_data", { p_password: userA.password })
    .single();
  assert.ifError(okBetweenFailures.error);
  assert.equal(okBetweenFailures.data.status, "ok");

  const fifthFailure = await userA.client
    .rpc("reveal_my_personal_data", { p_password: "wrong-fifth" })
    .single();
  assert.ifError(fifthFailure.error);
  assert.equal(fifthFailure.data.status, "too_many_attempts");
});

// 5. Own submissions visibility & deterministic tie-breaker pagination

test("author sees own deals in every moderation state while others cannot read hidden ones, and identical timestamps paginate deterministically", async (t) => {
  const author = primaryUser;
  const stranger = secondaryUser;
  const locationId = await createTestLocation(t);

  const sharedTimestamp = "2026-12-01T10:00:00.000Z";
  const specs = [
    { title: "Deal 1", status: "approved", validUntil: null },
    { title: "Deal 2", status: "pending", validUntil: null },
    { title: "Deal 3", status: "needs_approval", validUntil: null },
    { title: "Deal 4", status: "rejected", validUntil: null },
    {
      title: "Deal 5",
      status: "in_moderation",
      validUntil: "2020-01-01T00:00:00.000Z",
    },
  ];

  const createdIds = [];
  for (const spec of specs) {
    const id = await insertDealAsService(t, {
      created_by: author.userId,
      location_id: locationId,
      category_id: "kawa",
      title: spec.title,
      moderation_status: spec.status,
      valid_until: spec.validUntil,
      created_at: sharedTimestamp,
    });
    createdIds.push(id);
  }

  // Stranger cannot see pending, needs_approval, or rejected deals.
  const strangerVisible = await stranger.client
    .from("deals")
    .select("id, moderation_status")
    .in("id", createdIds);
  assert.ifError(strangerVisible.error);
  assert.deepEqual(
    strangerVisible.data.map((row) => row.moderation_status).sort(),
    ["approved", "in_moderation"],
  );

  // Author sees all 5 deals and paginates deterministically with (created_at desc, id desc)
  // and sentinel rows (`pageSize + 1`).
  const pageSize = 2;
  const page1 = await author.client
    .from("deals")
    .select("id")
    .eq("created_by", author.userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(0, pageSize);
  assert.ifError(page1.error);
  assert.equal(page1.data.length, 3); // 2 items + 1 sentinel

  const page2 = await author.client
    .from("deals")
    .select("id")
    .eq("created_by", author.userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(2, 2 + pageSize);
  assert.ifError(page2.error);
  assert.equal(page2.data.length, 3); // 2 items + 1 sentinel

  const page3 = await author.client
    .from("deals")
    .select("id")
    .eq("created_by", author.userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(4, 4 + pageSize);
  assert.ifError(page3.error);
  assert.equal(page3.data.length, 1); // last item, no sentinel

  const collected = [
    ...page1.data.slice(0, pageSize).map((r) => r.id),
    ...page2.data.slice(0, pageSize).map((r) => r.id),
    ...page3.data.slice(0, pageSize).map((r) => r.id),
  ];

  const expectedDesc = [...createdIds].sort((a, b) => b.localeCompare(a));
  assert.deepEqual(collected, expectedDesc);
});

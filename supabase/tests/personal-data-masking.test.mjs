// KAN-35: personal data (first name, last name, email) is masked by default and
// revealed only after the password is re-entered.
//
// Run against local Supabase: node --test supabase/tests/personal-data-masking.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { createClient } from "@supabase/supabase-js";

const cli = fileURLToPath(
  new URL("../../node_modules/.bin/supabase", import.meta.url),
);
// On Windows the npm shim is `supabase.cmd`, which needs a shell.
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
  "Masking tests must run against local Supabase",
);
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, "Missing local API keys");

const authOptions = { persistSession: false, autoRefreshToken: false };
const admin = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

/** Creates a confirmed user with a profile and returns a signed-in client. */
async function createSignedInUser(t, metadata) {
  const email = `kan35-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: metadata,
  });
  assert.ifError(error);
  const userId = data.user.id;
  t.after(async () => {
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    assert.ifError(deleteError);
  });

  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({
    email,
    password,
  });
  assert.ifError(signInError);
  return { client, email, password, userId };
}

const metadata = {
  first_name: "Zofia",
  last_name: "Wiśniewska",
  username: `kan35_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
  // Required by registration (KAN-65).
  age: 30,
  terms_accepted: true,
};

test("first and last name cannot be selected directly", async (t) => {
  const { client, userId } = await createSignedInUser(t, metadata);

  for (const column of ["first_name", "last_name", "*"]) {
    const { error } = await client
      .from("profiles")
      .select(column)
      .eq("id", userId);
    assert.ok(error, `Selecting ${column} should fail`);
    assert.equal(error.code, "42501");
  }

  const { data, error } = await client
    .from("profiles")
    .select("id, username, is_verified, lappsy_balance, created_at, updated_at")
    .eq("id", userId)
    .single();
  assert.ifError(error);
  assert.equal(data.username, metadata.username);
});

test("the owner can still update their name", async (t) => {
  const { client, password, userId } = await createSignedInUser(t, metadata);

  const { error } = await client
    .from("profiles")
    .update({ first_name: "Zuzanna" })
    .eq("id", userId);
  assert.ifError(error);

  const { data } = await client
    .rpc("reveal_my_personal_data", { p_password: password })
    .single();
  assert.equal(data.first_name, "Zuzanna");
});

test("masked data hides names and email", async (t) => {
  const { client, email } = await createSignedInUser(t, metadata);

  const { data, error } = await client
    .rpc("get_my_personal_data_masked")
    .single();
  assert.ifError(error);
  assert.equal(data.first_name, "Z*****");
  assert.equal(data.last_name, "W*****");
  assert.equal(data.email, "k****@e****.com");
  assert.notEqual(data.email, email);
});

test("masked data is null for empty fields", async (t) => {
  // Registration requires names, so clear them afterwards.
  const { client, userId } = await createSignedInUser(t, metadata);
  const { error: clearError } = await admin
    .from("profiles")
    .update({ first_name: null, last_name: null })
    .eq("id", userId);
  assert.ifError(clearError);

  const { data, error } = await client
    .rpc("get_my_personal_data_masked")
    .single();
  assert.ifError(error);
  assert.equal(data.first_name, null);
  assert.equal(data.last_name, null);
  assert.match(data.email, /^k\*{4}@e\*{4}\.com$/);
});

test("a wrong password reveals nothing", async (t) => {
  const { client } = await createSignedInUser(t, metadata);

  for (const password of ["wrong-password", ""]) {
    const { data, error } = await client
      .rpc("reveal_my_personal_data", { p_password: password })
      .single();
    assert.ifError(error);
    assert.deepEqual(data, {
      status: "invalid_password",
      first_name: null,
      last_name: null,
      email: null,
    });
  }
});

test("the correct password reveals the real data", async (t) => {
  const { client, email, password } = await createSignedInUser(t, metadata);

  const { data, error } = await client
    .rpc("reveal_my_personal_data", { p_password: password })
    .single();
  assert.ifError(error);
  assert.deepEqual(data, {
    status: "ok",
    first_name: metadata.first_name,
    last_name: metadata.last_name,
    email,
  });
});

test("users only see their own data", async (t) => {
  const first = await createSignedInUser(t, metadata);
  const second = await createSignedInUser(t, {
    first_name: "Piotr",
    last_name: "Zieliński",
    age: 30,
    terms_accepted: true,
  });

  const { data } = await second.client
    .rpc("reveal_my_personal_data", { p_password: second.password })
    .single();
  assert.equal(data.first_name, "Piotr");
  assert.equal(data.email, second.email);

  // The first user's password does not unlock the second user's data.
  const { data: crossed } = await second.client
    .rpc("reveal_my_personal_data", { p_password: first.password })
    .single();
  assert.equal(crossed.status, "invalid_password");
});

test("five wrong passwords block further attempts", async (t) => {
  const { client, password } = await createSignedInUser(t, metadata);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { data } = await client
      .rpc("reveal_my_personal_data", { p_password: "wrong-password" })
      .single();
    assert.equal(data.status, "invalid_password");
  }

  // The 5th wrong password already reports the lockout.
  const { data: fifth } = await client
    .rpc("reveal_my_personal_data", { p_password: "wrong-password" })
    .single();
  assert.equal(fifth.status, "too_many_attempts");

  // Even the correct password is refused while the limit is active.
  const { data, error } = await client
    .rpc("reveal_my_personal_data", { p_password: password })
    .single();
  assert.ifError(error);
  assert.deepEqual(data, {
    status: "too_many_attempts",
    first_name: null,
    last_name: null,
    email: null,
  });
});

test("anonymous clients cannot call the personal data functions", async () => {
  const client = anonClient();

  const masked = await client.rpc("get_my_personal_data_masked");
  assert.ok(masked.error, "anon must not read masked data");

  const reveal = await client.rpc("reveal_my_personal_data", {
    p_password: "password",
  });
  assert.ok(reveal.error, "anon must not reveal data");
});

test("reveal attempts and mask helpers are not exposed", async (t) => {
  const { client } = await createSignedInUser(t, metadata);

  const attempts = await client
    .from("personal_data_reveal_attempts")
    .select("*");
  assert.ok(attempts.error, "attempts table must not be readable");

  const helper = await client.rpc("mask_personal_name", { p_value: "Anna" });
  assert.ok(helper.error, "mask helpers must not be callable");
});

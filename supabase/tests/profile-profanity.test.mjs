// KAN-85: Reject profane profile names and usernames during sign-up and profile updates.
//
// Run against local Supabase: node --test supabase/tests/profile-profanity.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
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
  "Profile profanity tests must run against local Supabase",
);
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, "Missing local API keys");

const authOptions = { persistSession: false, autoRefreshToken: false };
const admin = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: authOptions,
});

function anonClient() {
  return createClient(apiUrl.href, config.ANON_KEY, { auth: authOptions });
}

async function createSignedInUser(t) {
  const email = `kan85-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const username = `clean_${randomUUID().replaceAll("-", "").slice(0, 16)}`;

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      first_name: "Kamil",
      last_name: "Kowalski",
      age: 26,
      terms_accepted: true,
      username,
    },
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
  return { client, userId, username };
}

for (const [label, overrides] of [
  ["plain first_name profanity", { first_name: "Kurwa" }],
  ["obfuscated first_name profanity", { first_name: "Kurw4" }],
  ["last_name profanity", { last_name: "Chuj" }],
  ["plain username profanity", { username: "kurwa" }],
  ["underscore-separated username profanity", { username: "jan_kurwa" }],
  ["dot-separated username profanity", { username: "jan.chuj" }],
  ["obfuscated username profanity", { username: "kamil_kurw4" }],
]) {
  test(`signUp rejects ${label}`, async (t) => {
    let createdUserId = null;
    t.after(async () => {
      if (createdUserId) {
        await admin.auth.admin.deleteUser(createdUserId);
      }
    });

    const client = anonClient();
    const { data, error } = await client.auth.signUp({
      email: `kan85-reject-${randomUUID()}@example.com`,
      password: `Test-${randomUUID()}!`,
      options: {
        data: {
          first_name: "Anna",
          last_name: "Nowak",
          age: 27,
          terms_accepted: true,
          ...overrides,
        },
      },
    });

    if (data.user) {
      createdUserId = data.user.id;
    }

    assert.ok(error, `Expected signUp to fail for ${label}`);
    assert.equal(data.user, null);
  });
}

test("signUp succeeds with clean profile details and username", async (t) => {
  const client = anonClient();
  const username = `anna_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  let createdUserId = null;
  t.after(async () => {
    if (createdUserId) {
      const { error: deleteError } =
        await admin.auth.admin.deleteUser(createdUserId);
      assert.ifError(deleteError);
    }
  });

  const { data, error } = await client.auth.signUp({
    email: `kan85-clean-${randomUUID()}@example.com`,
    password: `Test-${randomUUID()}!`,
    options: {
      data: {
        first_name: "Anna",
        last_name: "Wiśniewska",
        age: 25,
        terms_accepted: true,
        username,
      },
    },
  });

  assert.ifError(error);
  assert.ok(data.user, "Sign-up did not return a user");
  createdUserId = data.user.id;
});

test("authenticated profile update rejects profane username, first_name, and last_name", async (t) => {
  const { client, userId, username } = await createSignedInUser(t);

  for (const [field, value] of [
    ["username", "jan_kurwa"],
    ["first_name", "Kurw4"],
    ["last_name", "Chuj"],
  ]) {
    const { error } = await client
      .from("profiles")
      .update({ [field]: value })
      .eq("id", userId);

    assert.ok(error, `Expected profile update to fail for ${field}`);
    assert.equal(error.code, "22023");
    assert.match(error.message, /content contains prohibited words/i);
  }

  const { data: persisted, error: readError } = await admin
    .from("profiles")
    .select("first_name, last_name, username")
    .eq("id", userId)
    .single();
  assert.ifError(readError);
  assert.equal(persisted.first_name, "Kamil");
  assert.equal(persisted.last_name, "Kowalski");
  assert.equal(persisted.username, username);
});

test("authenticated profile update allows clean values and service role can update unrelated fields", async (t) => {
  const { client, userId } = await createSignedInUser(t);
  const nextUsername = `piotr_${randomUUID().replaceAll("-", "").slice(0, 16)}`;

  const { error: updateError } = await client
    .from("profiles")
    .update({
      first_name: "Piotr",
      last_name: "Zieliński",
      username: nextUsername,
    })
    .eq("id", userId);
  assert.ifError(updateError);

  const { error: serviceError } = await admin
    .from("profiles")
    .update({ is_verified: true })
    .eq("id", userId);
  assert.ifError(serviceError);

  const { data: persisted, error: readError } = await admin
    .from("profiles")
    .select("first_name, last_name, username, is_verified")
    .eq("id", userId)
    .single();
  assert.ifError(readError);
  assert.equal(persisted.first_name, "Piotr");
  assert.equal(persisted.last_name, "Zieliński");
  assert.equal(persisted.username, nextUsername);
  assert.equal(persisted.is_verified, true);
});

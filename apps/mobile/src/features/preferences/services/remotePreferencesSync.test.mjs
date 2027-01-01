import assert from "node:assert/strict";
import test from "node:test";

import {
  pushPreferencesToRemote,
  syncPreferencesOnLoad,
} from "./remotePreferencesSync.ts";

const VALID_CATEGORIES = new Set([
  "jedzenie",
  "kawa",
  "moda",
  "elektronika",
  "rozrywka",
  "uslugi",
  "inne",
]);

test("guest session stays local without touching remote", async () => {
  let called = false;
  const local = {
    favoriteCategories: ["kawa"],
    notificationsEnabled: true,
  };

  const result = await syncPreferencesOnLoad({
    userId: undefined,
    local,
    validCategories: VALID_CATEGORIES,
    remote: {
      fetch: async () => {
        called = true;
        return { data: null, error: null };
      },
      upsert: async () => {
        called = true;
        return { error: null };
      },
    },
  });

  assert.equal(called, false);
  assert.deepEqual(result, { preferences: local, shouldPersistLocal: false });
});

test("migrates local guest preferences to Supabase when signed-in account has no remote row", async () => {
  const migrated = [];
  const local = {
    favoriteCategories: ["kawa", "jedzenie"],
    notificationsEnabled: false,
  };

  const result = await syncPreferencesOnLoad({
    userId: "user-1",
    local,
    validCategories: VALID_CATEGORIES,
    remote: {
      fetch: async () => ({ data: null, error: null }),
      upsert: async (categories, notificationsEnabled) => {
        migrated.push({ categories, notificationsEnabled });
        return { error: null };
      },
    },
  });

  assert.deepEqual(migrated, [
    { categories: ["kawa", "jedzenie"], notificationsEnabled: false },
  ]);
  assert.deepEqual(result, { preferences: local, shouldPersistLocal: false });
});

test("prefers remote row when present and strips unknown/duplicate categories", async () => {
  const result = await syncPreferencesOnLoad({
    userId: "user-1",
    local: { favoriteCategories: ["moda"], notificationsEnabled: true },
    validCategories: VALID_CATEGORIES,
    remote: {
      fetch: async () => ({
        data: {
          favorite_categories: ["kawa", "kawa", "unknown_cat", "rozrywka"],
          notifications_enabled: false,
        },
        error: null,
      }),
      upsert: async () => ({ error: null }),
    },
  });

  assert.deepEqual(result, {
    preferences: {
      favoriteCategories: ["kawa", "rozrywka"],
      notificationsEnabled: false,
    },
    shouldPersistLocal: true,
  });
});

test("falls back to local preferences when remote load fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const local = { favoriteCategories: ["moda"], notificationsEnabled: true };

  const result = await syncPreferencesOnLoad({
    userId: "user-1",
    local,
    validCategories: VALID_CATEGORIES,
    remote: {
      fetch: async () => ({
        data: null,
        error: { message: "network down" },
      }),
      upsert: async () => ({ error: null }),
    },
  });

  assert.deepEqual(result, { preferences: local, shouldPersistLocal: false });
});

test("pushPreferencesToRemote skips guests and throws on remote error", async () => {
  let calls = 0;
  await pushPreferencesToRemote({
    userId: undefined,
    preferences: { favoriteCategories: ["kawa"], notificationsEnabled: true },
    remote: {
      fetch: async () => ({ data: null, error: null }),
      upsert: async () => {
        calls += 1;
        return { error: null };
      },
    },
  });
  assert.equal(calls, 0);

  await assert.rejects(
    pushPreferencesToRemote({
      userId: "user-1",
      preferences: { favoriteCategories: ["kawa"], notificationsEnabled: true },
      remote: {
        fetch: async () => ({ data: null, error: null }),
        upsert: async () => ({ error: { message: "boom" } }),
      },
    }),
    /boom/,
  );
});

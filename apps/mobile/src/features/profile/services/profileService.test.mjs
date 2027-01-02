import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const MOCK_KEY = Symbol.for("kan82.profileService.supabase");

globalThis[MOCK_KEY] = {
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
  },
  from: () => {
    throw new Error("Unexpected supabase.from() call");
  },
  rpc: () => {
    throw new Error("Unexpected supabase.rpc() call");
  },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase") {
      return { url: "mock:profile-supabase", shortCircuit: true };
    }
    if (specifier === "@/messages") {
      return {
        url: new URL("../../../messages/index.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (
      specifier.startsWith("./") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith("/messages/index.ts")
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    if (
      specifier === "./submissionStatus" &&
      context.parentURL?.endsWith("/profileService.ts")
    ) {
      return nextResolve("./submissionStatus.ts", context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:profile-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan82.profileService.supabase");
export const supabase = {
  auth: { getSession: (...args) => globalThis[key].auth.getSession(...args) },
  from: (...args) => globalThis[key].from(...args),
  rpc: (...args) => globalThis[key].rpc(...args),
};`,
      };
    }
    return nextLoad(url, context);
  },
});

const { profileService, SUBMISSIONS_PAGE_SIZE } =
  await import("./profileService.ts");

function setMockSupabase(overrides) {
  globalThis[MOCK_KEY] = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "user-1" } } },
        error: null,
      }),
    },
    from: () => {
      throw new Error("Unexpected supabase.from() call");
    },
    rpc: () => {
      throw new Error("Unexpected supabase.rpc() call");
    },
    ...overrides,
  };
}

function makeQueryChain(result, recorded = {}) {
  const chain = {
    select(columns) {
      recorded.select = columns;
      return chain;
    },
    eq(col, val) {
      recorded.eq ??= [];
      recorded.eq.push([col, val]);
      return chain;
    },
    order(col, opts) {
      recorded.orders ??= [];
      recorded.orders.push([col, opts]);
      return chain;
    },
    range(from, to) {
      recorded.range = [from, to];
      return chain;
    },
    overrideTypes() {
      return chain;
    },
    maybeSingle: async () => result,
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return chain;
}

function makeSubmissionRow(id, overrides = {}) {
  return {
    id,
    title: `Okazja ${id}`,
    category_id: "kawa",
    price: 9.5,
    old_price: 15,
    discount_label: null,
    created_at: "2026-12-10T10:00:00.000Z",
    valid_until: null,
    moderation_status: "approved",
    confirmations: 2,
    locations: { name: "Biedronka", address: "ul. Testowa 1" },
    ...overrides,
  };
}

test("getProfile rejects missing session or getSession error before touching DB", async () => {
  for (const sessionRes of [
    { data: { session: null }, error: null },
    { data: { session: { user: { id: "u1" } } }, error: new Error("expired") },
  ]) {
    let dbCalled = false;
    setMockSupabase({
      auth: { getSession: async () => sessionRes },
      from: () => {
        dbCalled = true;
        return makeQueryChain({ data: null, error: null });
      },
      rpc: () => {
        dbCalled = true;
        return makeQueryChain({ data: null, error: null });
      },
    });

    await assert.rejects(
      profileService.getProfile(),
      /Zaloguj się, aby zobaczyć swój profil\./,
    );
    assert.equal(dbCalled, false);
  }
});

test("getProfile rejects when profile row is missing", async () => {
  setMockSupabase({
    from: () => makeQueryChain({ data: null, error: null }),
    rpc: () =>
      makeQueryChain({
        data: {
          submissions_count: 0,
          confirmations_count: 0,
          lappsy_balance: 0,
        },
        error: null,
      }),
  });

  await assert.rejects(
    profileService.getProfile(),
    /Nie znaleziono profilu użytkownika\./,
  );
});

test("getProfile selects only non-sensitive columns (never first_name, last_name, or *)", async () => {
  const recorded = {};
  setMockSupabase({
    from: (table) => {
      recorded.table = table;
      return makeQueryChain(
        {
          data: {
            id: "user-1",
            username: "janek",
            is_admin: false,
            is_verified: true,
            net_votes: 1005,
            is_banned: false,
            ban_reason: null,
            created_at: "2026-12-01T12:00:00.000Z",
          },
          error: null,
        },
        recorded,
      );
    },
    rpc: () =>
      makeQueryChain({
        data: {
          submissions_count: 3,
          confirmations_count: 7,
          lappsy_balance: 0,
        },
        error: null,
      }),
  });

  const profile = await profileService.getProfile();
  assert.equal(recorded.table, "profiles");
  assert.ok(recorded.select);
  assert.equal(recorded.select.includes("*"), false);
  assert.equal(recorded.select.includes("first_name"), false);
  assert.equal(recorded.select.includes("last_name"), false);
  assert.deepEqual(recorded.eq, [["id", "user-1"]]);
  assert.equal(profile.stats.lappsyBalance, 0);
  assert.equal(profile.user.netVotes, 1005);
});

test("getProfile normalizes null username to empty string and null stats row to zeroes", async () => {
  setMockSupabase({
    from: () =>
      makeQueryChain({
        data: {
          id: "user-1",
          username: null,
          is_admin: false,
          is_verified: false,
          is_banned: false,
          ban_reason: null,
          created_at: "2026-12-01T12:00:00.000Z",
        },
        error: null,
      }),
    rpc: () => makeQueryChain({ data: null, error: null }),
  });

  const profile = await profileService.getProfile();
  assert.equal(profile.user.username, "");
  assert.deepEqual(profile.stats, {
    submissionsCount: 0,
    confirmationsCount: 0,
    lappsyBalance: null,
  });
});

test("getProfile throws generic Polish error without leaking raw DB errors", async (t) => {
  t.mock.method(console, "error", () => {});

  // Case 1: profiles query fails
  setMockSupabase({
    from: () =>
      makeQueryChain({
        data: null,
        error: { message: "secret relation error" },
      }),
    rpc: () => makeQueryChain({ data: null, error: null }),
  });
  await assert.rejects(
    profileService.getProfile(),
    (err) =>
      err.message === "Nie udało się pobrać profilu. Sprawdź połączenie." &&
      !err.message.includes("secret relation error"),
  );

  // Case 2: stats RPC fails
  setMockSupabase({
    from: () =>
      makeQueryChain({
        data: {
          id: "user-1",
          username: "janek",
          is_admin: false,
          is_verified: false,
          is_banned: false,
          ban_reason: null,
          created_at: "2026-12-01T12:00:00.000Z",
        },
        error: null,
      }),
    rpc: () =>
      makeQueryChain({
        data: null,
        error: { message: "secret rpc failure" },
      }),
  });
  await assert.rejects(
    profileService.getProfile(),
    (err) =>
      err.message === "Nie udało się pobrać profilu. Sprawdź połączenie." &&
      !err.message.includes("secret rpc failure"),
  );
});

test("getSubmissionsPage rejects unauthenticated callers without querying deals", async () => {
  let queried = false;
  setMockSupabase({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
    },
    from: () => {
      queried = true;
      return makeQueryChain({ data: [], error: null });
    },
  });

  await assert.rejects(
    profileService.getSubmissionsPage(0),
    /Zaloguj się, aby zobaczyć swój profil\./,
  );
  assert.equal(queried, false);
});

test("getSubmissionsPage handles sentinel row pagination boundaries and deterministic ordering", async () => {
  const exactRows = Array.from({ length: SUBMISSIONS_PAGE_SIZE }, (_, i) =>
    makeSubmissionRow(`deal-${i}`),
  );
  const recordedExact = {};
  setMockSupabase({
    from: (table) => {
      recordedExact.table = table;
      return makeQueryChain({ data: exactRows, error: null }, recordedExact);
    },
  });

  const exactPage = await profileService.getSubmissionsPage(20);
  assert.equal(recordedExact.table, "deals");
  assert.deepEqual(recordedExact.eq, [["created_by", "user-1"]]);
  assert.deepEqual(recordedExact.orders, [
    ["created_at", { ascending: false }],
    ["id", { ascending: false }],
  ]);
  assert.deepEqual(recordedExact.range, [20, 20 + SUBMISSIONS_PAGE_SIZE]);
  assert.equal(exactPage.hasMore, false);
  assert.equal(exactPage.items.length, SUBMISSIONS_PAGE_SIZE);

  // Page + 1 sentinel row -> hasMore: true and sentinel trimmed
  const withSentinel = [
    ...exactRows,
    makeSubmissionRow("sentinel-row-should-be-trimmed"),
  ];
  setMockSupabase({
    from: () => makeQueryChain({ data: withSentinel, error: null }),
  });

  const morePage = await profileService.getSubmissionsPage(0);
  assert.equal(morePage.hasMore, true);
  assert.equal(morePage.items.length, SUBMISSIONS_PAGE_SIZE);
  assert.equal(
    morePage.items.some((item) => item.id === "sentinel-row-should-be-trimmed"),
    false,
  );
});

test("getSubmissionsPage maps null locations, 0 vs null prices, and submission statuses using current clock", async (t) => {
  const fixedNow = new Date("2026-12-10T12:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: fixedNow });

  const rows = [
    makeSubmissionRow("free-expired-at-boundary", {
      price: 0,
      old_price: 10,
      locations: null,
      moderation_status: "approved",
      valid_until: fixedNow.toISOString(),
    }),
    makeSubmissionRow("discount-in-moderation", {
      price: null,
      old_price: null,
      discount_label: "-30%",
      locations: { name: "Lidl", address: null },
      moderation_status: "in_moderation",
      valid_until: "2026-12-11T12:00:00.000Z",
    }),
    makeSubmissionRow("needs-approval", {
      moderation_status: "needs_approval",
      valid_until: null,
    }),
    makeSubmissionRow("rejected-past", {
      moderation_status: "rejected",
      valid_until: "2026-12-01T00:00:00.000Z",
    }),
  ];

  setMockSupabase({
    from: () => makeQueryChain({ data: rows, error: null }),
  });

  const page = await profileService.getSubmissionsPage(0);
  assert.equal(page.hasMore, false);
  assert.equal(page.items[0].price, 0);
  assert.equal(page.items[0].storeName, "Nieznany sklep");
  assert.equal(page.items[0].address, null);
  assert.equal(page.items[0].status, "expired");

  assert.equal(page.items[1].price, null);
  assert.equal(page.items[1].storeName, "Lidl");
  assert.equal(page.items[1].address, null);
  assert.equal(page.items[1].discountLabel, "-30%");
  assert.equal(page.items[1].status, "active");

  assert.equal(page.items[2].status, "in_review");
  assert.equal(page.items[3].status, "rejected");
});

test("getSubmissionsPage throws generic Polish error without leaking raw DB message", async (t) => {
  t.mock.method(console, "error", () => {});

  setMockSupabase({
    from: () =>
      makeQueryChain({
        data: null,
        error: { message: "raw postgres timeout" },
      }),
  });

  await assert.rejects(
    profileService.getSubmissionsPage(0),
    (err) =>
      err.message === "Nie udało się pobrać profilu. Sprawdź połączenie." &&
      !err.message.includes("raw postgres timeout"),
  );
});

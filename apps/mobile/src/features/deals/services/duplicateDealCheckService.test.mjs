import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const MOCK_KEY = Symbol.for("kan89.duplicateDealCheckService.mocks");
const srcUrl = new URL("../../../", import.meta.url);

globalThis[MOCK_KEY] = {
  supabase: {
    rpc: () => {
      throw new Error("Unexpected supabase.rpc() call");
    },
  },
  getLiveDealsState: () => ({ deals: [], isLoading: false, error: null }),
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase") {
      return { url: "mock:dup-check-supabase", shortCircuit: true };
    }
    if (
      specifier === "./dealsCache" &&
      context.parentURL?.includes("/features/deals/services/")
    ) {
      return { url: "mock:dup-check-deals-cache", shortCircuit: true };
    }

    const fromTs = context.parentURL?.endsWith(".ts");
    if (specifier.startsWith("@/") || (fromTs && specifier.startsWith("."))) {
      const base = specifier.startsWith("@/")
        ? new URL(specifier.slice(2), srcUrl)
        : new URL(specifier, context.parentURL);
      for (const candidate of [`${base.href}.ts`, `${base.href}/index.ts`]) {
        if (existsSync(fileURLToPath(candidate))) {
          return { url: candidate, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:dup-check-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan89.duplicateDealCheckService.mocks");
export const supabase = {
  rpc: (...args) => globalThis[key].supabase.rpc(...args),
};`,
      };
    }
    if (url === "mock:dup-check-deals-cache") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan89.duplicateDealCheckService.mocks");
export const getLiveDealsState = (...args) => globalThis[key].getLiveDealsState(...args);`,
      };
    }
    return nextLoad(url, context);
  },
});

const { assertNoRemoteDuplicateBeforeUpload, checkDuplicateDeal } =
  await import("./duplicateDealCheckService.ts");
const { mapSubmissionErrorMessage } = await import("./dealSubmissionErrors.ts");
const { dealsMessages } = await import("../../../messages/index.ts");

function makeFormData(overrides = {}) {
  return {
    title: "Kawa przelewowa",
    category: "kawa",
    imageUri: "file:///photo.jpg",
    offerMode: "price",
    price: 9.5,
    discountPercentage: undefined,
    location: { latitude: 50.07, longitude: 19.95 },
    selectedStoreId: null,
    storeName: "Kawiarnia Rynek",
    storeAddress: "Rynek 1",
    selectedStoreBrandId: null,
    selectedStoreBrandName: null,
    applyToAllChainStores: false,
    expirationType: "none",
    customDays: "3",
    description: "Świeżo parzona",
    ...overrides,
  };
}

function setupMocks(overrides = {}) {
  const calls = [];
  globalThis[MOCK_KEY] = {
    supabase: {
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        if (overrides.rpc) return overrides.rpc(fn, args);
        return { data: [], error: null };
      },
    },
    getLiveDealsState: () => ({
      deals: overrides.liveDeals ?? [],
      isLoading: false,
      error: null,
    }),
  };
  return { calls };
}

test("checkDuplicateDeal returns local and remote matches and null when clear", async () => {
  const existingDeal = {
    id: "existing-1",
    title: "Kawa przelewowa",
    storeName: "Kawiarnia Rynek",
    address: "Rynek 1",
    category: "kawa",
    location: { latitude: 50.07, longitude: 19.95 },
    validUntil: null,
    createdAt: "2026-12-29T08:00:00.000Z",
    confirmations: 1,
    denials: 0,
  };

  const localState = setupMocks({ liveDeals: [existingDeal] });
  assert.deepEqual(await checkDuplicateDeal(makeFormData()), {
    title: "Kawa przelewowa",
    storeName: "Kawiarnia Rynek",
  });
  assert.deepEqual(localState.calls, []);

  setupMocks({
    rpc: () => ({
      data: [
        {
          id: "remote-1",
          title: "Kawa z ekspresu",
          location_name: "Bistro",
          distance_m: 2,
        },
      ],
      error: null,
    }),
  });
  assert.deepEqual(await checkDuplicateDeal(makeFormData()), {
    title: "Kawa z ekspresu",
    storeName: "Bistro",
  });

  setupMocks();
  assert.equal(await checkDuplicateDeal(makeFormData()), null);
});

test("assertNoRemoteDuplicateBeforeUpload rejects on match and ignores transient errors", async () => {
  setupMocks({
    rpc: () => ({
      data: [
        {
          id: "remote-1",
          title: "Kawa przelewowa 2 za 1",
          location_name: "Kawiarnia Rynek",
          distance_m: 4,
        },
      ],
      error: null,
    }),
  });

  await assert.rejects(
    assertNoRemoteDuplicateBeforeUpload({
      title: "Kawa przelewowa",
      latitude: 50.07,
      longitude: 19.95,
    }),
    (err) =>
      err.message ===
      dealsMessages.errors.duplicateDealWithTitle("Kawa przelewowa 2 za 1"),
  );

  setupMocks({
    rpc: () => ({ data: null, error: { message: "network timeout" } }),
  });

  await assert.doesNotReject(() =>
    assertNoRemoteDuplicateBeforeUpload({
      title: "Kawa przelewowa",
      latitude: 50.07,
      longitude: 19.95,
    }),
  );
});

test("mapSubmissionErrorMessage formats duplicate 23505 errors with and without details", () => {
  assert.equal(
    mapSubmissionErrorMessage(
      "23505",
      "duplicate active deal nearby",
      "Kawa mrożona -30%",
    ),
    dealsMessages.errors.duplicateDealWithTitle("Kawa mrożona -30%"),
  );
  assert.equal(
    mapSubmissionErrorMessage("P0001", "duplicate active deal nearby"),
    dealsMessages.errors.duplicateDeal,
  );
});

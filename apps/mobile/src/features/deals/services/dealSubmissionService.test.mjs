import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const MOCK_KEY = Symbol.for("kan83.dealSubmissionService.mocks");

globalThis[MOCK_KEY] = {
  supabase: {
    rpc: () => {
      throw new Error("Unexpected supabase.rpc() call");
    },
  },
  queryClient: { marker: "query-client" },
  queryInvalidations: {
    dealSubmitted: async () => {},
  },
  uploadDealImage: async () => {
    throw new Error("Unexpected uploadDealImage() call");
  },
  deleteDealImage: async () => {
    throw new Error("Unexpected deleteDealImage() call");
  },
  getLiveDealsState: () => ({ deals: [], isLoading: false, error: null }),
  recordSubmittedDeal: () => {
    throw new Error("Unexpected recordSubmittedDeal() call");
  },
  fetchApprovedDeals: async () => {
    throw new Error("Unexpected fetchApprovedDeals() call");
  },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase") {
      return { url: "mock:deal-submission-supabase", shortCircuit: true };
    }
    if (specifier === "@/lib/query-client") {
      return { url: "mock:deal-submission-query-client", shortCircuit: true };
    }
    if (specifier === "@/lib/query-cache") {
      return { url: "mock:deal-submission-query-cache", shortCircuit: true };
    }
    if (specifier === "@/lib/geo") {
      return {
        url: new URL("../../../lib/geo.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (specifier === "@/lib/profanity") {
      return {
        url: new URL("../../../lib/profanity.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (specifier === "@/lib/search") {
      return {
        url: new URL("../../../lib/search.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (specifier === "@/lib/polish-stopwords") {
      return {
        url: new URL("../../../lib/polish-stopwords.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (
      specifier === "./dealTitleSimilarity" &&
      context.parentURL?.endsWith("/duplicateDeal.ts")
    ) {
      return nextResolve("./dealTitleSimilarity.ts", context);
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
    if (context.parentURL?.endsWith("/dealSubmissionService.ts")) {
      if (specifier === "./dealImageService") {
        return {
          url: "mock:deal-submission-image-service",
          shortCircuit: true,
        };
      }
      if (specifier === "./dealsCache") {
        return { url: "mock:deal-submission-deals-cache", shortCircuit: true };
      }
      if (specifier === "./dealsService") {
        return {
          url: "mock:deal-submission-deals-service",
          shortCircuit: true,
        };
      }
      if (specifier === "../validation/dealFormValidation") {
        return nextResolve("../validation/dealFormValidation.ts", context);
      }
      if (specifier === "./dealSubmissionFlow") {
        return nextResolve("./dealSubmissionFlow.ts", context);
      }
      if (specifier === "../duplicateDeal") {
        return nextResolve("../duplicateDeal.ts", context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:deal-submission-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.dealSubmissionService.mocks");
export const supabase = {
  rpc: (...args) => globalThis[key].supabase.rpc(...args),
};`,
      };
    }
    if (url === "mock:deal-submission-query-client") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.dealSubmissionService.mocks");
export const queryClient = globalThis[key].queryClient;`,
      };
    }
    if (url === "mock:deal-submission-query-cache") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.dealSubmissionService.mocks");
export const queryInvalidations = {
  dealSubmitted: (...args) => globalThis[key].queryInvalidations.dealSubmitted(...args),
};`,
      };
    }
    if (url === "mock:deal-submission-image-service") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.dealSubmissionService.mocks");
export const uploadDealImage = (...args) => globalThis[key].uploadDealImage(...args);
export const deleteDealImage = (...args) => globalThis[key].deleteDealImage(...args);`,
      };
    }
    if (url === "mock:deal-submission-deals-cache") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.dealSubmissionService.mocks");
export const getLiveDealsState = (...args) => globalThis[key].getLiveDealsState(...args);
export const recordSubmittedDeal = (...args) => globalThis[key].recordSubmittedDeal(...args);`,
      };
    }
    if (url === "mock:deal-submission-deals-service") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.dealSubmissionService.mocks");
export const fetchApprovedDeals = (...args) => globalThis[key].fetchApprovedDeals(...args);`,
      };
    }
    return nextLoad(url, context);
  },
});

const { checkDuplicateDeal, submitDeal } =
  await import("./dealSubmissionService.ts");
const { DEFAULT_CENTER } = await import("../../../lib/geo.ts");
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
    expirationType: "none",
    customDays: "3",
    description: "Świeżo parzona",
    ...overrides,
  };
}

function setupMocks(overrides = {}) {
  const calls = [];
  const state = {
    calls,
    rpcCalls: [],
    uploadedWith: [],
    deletedPaths: [],
    recordedDeals: [],
    invalidatedArgs: [],
    fetchedArgs: [],
  };

  globalThis[MOCK_KEY] = {
    supabase: {
      rpc: async (fn, args) => {
        if (fn === "find_duplicate_deal") {
          calls.push("dup-check");
          if (overrides.findDuplicateRpc) {
            return overrides.findDuplicateRpc(fn, args);
          }
          return { data: [], error: null };
        }
        calls.push("rpc");
        state.rpcCalls.push({ fn, args });
        if (overrides.rpc) return overrides.rpc(fn, args);
        return { data: "deal-uuid-1", error: null };
      },
    },
    queryClient: globalThis[MOCK_KEY].queryClient,
    queryInvalidations: {
      dealSubmitted: async (client, userId) => {
        calls.push("invalidate");
        state.invalidatedArgs.push({ client, userId });
      },
    },
    uploadDealImage: async (uri, userId) => {
      calls.push("upload");
      state.uploadedWith.push({ uri, userId });
      if (overrides.uploadDealImage) {
        return overrides.uploadDealImage(uri, userId);
      }
      return {
        path: `${userId}/123_abc.jpg`,
        publicUrl: `https://cdn.local/${userId}/123_abc.jpg`,
      };
    },
    deleteDealImage: async (path) => {
      calls.push("delete");
      state.deletedPaths.push(path);
    },
    getLiveDealsState: () => ({
      deals: overrides.liveDeals ?? [],
      isLoading: false,
      error: null,
    }),
    recordSubmittedDeal: (deal) => {
      calls.push("record");
      state.recordedDeals.push(deal);
    },
    fetchApprovedDeals: async (coords, options) => {
      calls.push("fetch");
      state.fetchedArgs.push({ coords, options });
      return [];
    },
  };

  return state;
}

test("submitDeal rejects immediately when category is null without uploading or calling RPC", async () => {
  const state = setupMocks();

  await assert.rejects(
    submitDeal(makeFormData({ category: null }), "user-1"),
    (err) => err.message === dealsMessages.errors.invalidSubmissionData,
  );
  assert.deepEqual(state.calls, []);
});

test("submitDeal price mode trims fields, preserves price 0 (Gratis), uploads image, and updates caches", async (t) => {
  const fixedNow = new Date("2026-12-10T10:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: fixedNow });

  const state = setupMocks();
  const result = await submitDeal(
    makeFormData({
      title: "  Darmowa kawa  ",
      description: "   ",
      storeName: "  Piekarnia  ",
      storeAddress: "   ",
      selectedStoreId: "",
      offerMode: "price",
      price: 0,
      discountPercentage: 40, // stale field ignored in price mode
      expirationType: "today",
    }),
    "user-42",
  );

  const expectedValidUntil = new Date(fixedNow);
  expectedValidUntil.setHours(23, 59, 59, 999);
  const expectedValidUntilIso = expectedValidUntil.toISOString();

  assert.deepEqual(result, {
    dealId: "deal-uuid-1",
    imageUrl: "https://cdn.local/user-42/123_abc.jpg",
  });
  assert.deepEqual(state.uploadedWith, [
    { uri: "file:///photo.jpg", userId: "user-42" },
  ]);
  assert.equal(state.rpcCalls.length, 1);
  assert.equal(state.rpcCalls[0].fn, "submit_deal");
  assert.deepEqual(state.rpcCalls[0].args, {
    p_category_id: "kawa",
    p_title: "Darmowa kawa",
    p_valid_until: expectedValidUntilIso,
    p_price: 0,
    p_discount_label: undefined,
    p_location_id: undefined,
    p_location_name: "Piekarnia",
    p_location_address: undefined,
    p_location_latitude: 50.07,
    p_location_longitude: 19.95,
    p_description: undefined,
    p_apply_to_all_stores: undefined,
    p_image_url: "user-42/123_abc.jpg",
  });

  assert.equal(state.recordedDeals.length, 1);
  assert.deepEqual(state.recordedDeals[0], {
    id: "deal-uuid-1",
    title: "Darmowa kawa",
    description: undefined,
    storeName: "Piekarnia",
    address: "",
    locationId: undefined,
    brandId: undefined,
    brandName: undefined,
    category: "kawa",
    location: { latitude: 50.07, longitude: 19.95 },
    price: 0,
    badgeText: undefined,
    imageUrl: "https://cdn.local/user-42/123_abc.jpg",
    validUntil: expectedValidUntilIso,
    createdAt: fixedNow.toISOString(),
    confirmations: 0,
    denials: 0,
  });

  assert.equal(state.invalidatedArgs.length, 1);
  assert.equal(
    state.invalidatedArgs[0].client,
    globalThis[MOCK_KEY].queryClient,
  );
  assert.equal(state.invalidatedArgs[0].userId, "user-42");
  assert.deepEqual(state.fetchedArgs, [
    { coords: { latitude: 50.07, longitude: 19.95 }, options: { force: true } },
  ]);
  assert.deepEqual(state.deletedPaths, []);
});

test("submitDeal discount mode omits price, formats percentage badge, and handles optional discountPercentage", async () => {
  const state1 = setupMocks();
  const res1 = await submitDeal(
    makeFormData({
      imageUri: null,
      offerMode: "discount",
      price: 99, // stale field ignored in discount mode
      discountPercentage: 30,
      expirationType: "none",
    }),
    "user-2",
  );

  assert.deepEqual(res1, { dealId: "deal-uuid-1", imageUrl: undefined });
  assert.deepEqual(state1.uploadedWith, []);
  assert.equal(state1.rpcCalls[0].args.p_price, undefined);
  assert.equal(state1.rpcCalls[0].args.p_discount_label, "-30%");
  assert.equal(state1.rpcCalls[0].args.p_valid_until, undefined);
  assert.equal(state1.rpcCalls[0].args.p_image_url, undefined);
  assert.equal(state1.recordedDeals[0].price, undefined);
  assert.equal(state1.recordedDeals[0].badgeText, "-30%");
  assert.equal(state1.recordedDeals[0].validUntil, null);

  const state2 = setupMocks();
  await submitDeal(
    makeFormData({
      imageUri: null,
      offerMode: "discount",
      discountPercentage: undefined,
      price: undefined,
      expirationType: "none",
    }),
    "user-2",
  );
  assert.equal(state2.rpcCalls[0].args.p_discount_label, undefined);
  assert.equal(state2.recordedDeals[0].badgeText, undefined);
});

test("submitDeal handles optional price, custom expiration days, selectedStoreId, and null location fallback", async (t) => {
  const fixedNow = new Date("2026-12-10T10:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: fixedNow });

  const state = setupMocks();
  await submitDeal(
    makeFormData({
      imageUri: null,
      offerMode: "price",
      price: undefined,
      location: null,
      selectedStoreId: "store-uuid-9",
      expirationType: "custom",
      customDays: "5",
    }),
    "user-3",
  );

  const expectedExp = new Date(fixedNow);
  expectedExp.setDate(expectedExp.getDate() + 5);
  expectedExp.setHours(23, 59, 59, 999);

  assert.equal(state.rpcCalls[0].args.p_price, undefined);
  assert.equal(state.rpcCalls[0].args.p_location_id, "store-uuid-9");
  assert.equal(state.rpcCalls[0].args.p_location_latitude, undefined);
  assert.equal(state.rpcCalls[0].args.p_location_longitude, undefined);
  assert.equal(state.rpcCalls[0].args.p_valid_until, expectedExp.toISOString());

  assert.deepEqual(state.recordedDeals[0].location, DEFAULT_CENTER);
  assert.deepEqual(state.fetchedArgs, [
    { coords: DEFAULT_CENTER, options: { force: true } },
  ]);
});

test("submitDeal maps every RPC error to Polish messages and cleans up uploaded image without updating caches", async () => {
  const errorCases = [
    {
      label: "account is banned message",
      rpcError: { code: "42501", message: "ACCOUNT IS BANNED" },
      expectedMessage: dealsMessages.errors.accountBanned,
    },
    {
      label: "prohibited words message",
      rpcError: { code: "22023", message: "content contains prohibited words" },
      expectedMessage: dealsMessages.errors.profanity,
    },
    {
      label: "invalid image_url reference message",
      rpcError: {
        code: "22023",
        message: "image_url must reference an uploaded object in deal-images",
      },
      expectedMessage: dealsMessages.errors.invalidImage,
    },
    {
      label: "rate limit by SQLSTATE 54000",
      rpcError: { code: "54000", message: "limit" },
      expectedMessage: dealsMessages.errors.tooManySubmissions,
    },
    {
      label: "rate limit by message",
      rpcError: { code: "P0001", message: "too many submissions, try again" },
      expectedMessage: dealsMessages.errors.tooManySubmissions,
    },
    {
      label: "auth required by SQLSTATE 28000",
      rpcError: { code: "28000", message: "auth" },
      expectedMessage: dealsMessages.errors.authRequiredForPublish,
    },
    {
      label: "auth required by message",
      rpcError: { code: "P0001", message: "Authentication Required" },
      expectedMessage: dealsMessages.errors.authRequiredForPublish,
    },
    {
      label: "invalid submission data by 22023",
      rpcError: { code: "22023", message: "bad coordinates" },
      expectedMessage: dealsMessages.errors.invalidSubmissionData,
    },
    {
      label: "invalid submission data by 23514",
      rpcError: { code: "23514", message: "deals_price_check" },
      expectedMessage: dealsMessages.errors.invalidSubmissionData,
    },
    {
      label: "unknown RPC error hides raw DB details",
      rpcError: { code: "XX000", message: "internal secret postgres details" },
      expectedMessage: dealsMessages.errors.publishFailed,
    },
    {
      label: "duplicate active deal by 23505 with details",
      rpcError: {
        code: "23505",
        message: "duplicate active deal nearby",
        details: "Kawa mrożona -30%",
      },
      expectedMessage:
        dealsMessages.errors.duplicateDealWithTitle("Kawa mrożona -30%"),
    },
    {
      label: "duplicate active deal by message without details",
      rpcError: {
        code: "P0001",
        message: "duplicate active deal nearby",
      },
      expectedMessage: dealsMessages.errors.duplicateDeal,
    },
  ];

  for (const spec of errorCases) {
    const state = setupMocks({
      rpc: () => ({ data: null, error: spec.rpcError }),
    });

    await assert.rejects(
      submitDeal(makeFormData(), "user-err"),
      (err) =>
        err.message === spec.expectedMessage &&
        !err.message.includes("secret postgres details"),
      spec.label,
    );

    assert.deepEqual(
      state.deletedPaths,
      ["user-err/123_abc.jpg"],
      `Expected orphan cleanup for ${spec.label}`,
    );
    assert.deepEqual(state.recordedDeals, [], spec.label);
    assert.deepEqual(state.invalidatedArgs, [], spec.label);
    assert.deepEqual(state.fetchedArgs, [], spec.label);
  }
});

test("submitDeal blocks duplicates from liveDeals and pre-upload RPC without uploading images", async () => {
  const existingDeal = {
    id: "existing-1",
    title: "Kawa przelewowa -20%",
    storeName: "Kawiarnia Rynek",
    address: "Rynek 1",
    category: "kawa",
    location: { latitude: 50.07, longitude: 19.95 },
    validUntil: null,
    createdAt: "2026-12-29T08:00:00.000Z",
    confirmations: 3,
    denials: 0,
  };

  const localState = setupMocks({ liveDeals: [existingDeal] });
  await assert.rejects(
    submitDeal(makeFormData(), "user-dup"),
    (err) =>
      err.message ===
      dealsMessages.errors.duplicateDealWithTitle("Kawa przelewowa -20%"),
  );
  assert.deepEqual(localState.calls, []);
  assert.deepEqual(localState.uploadedWith, []);

  const remoteState = setupMocks({
    findDuplicateRpc: () => ({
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
    submitDeal(makeFormData(), "user-dup"),
    (err) =>
      err.message ===
      dealsMessages.errors.duplicateDealWithTitle("Kawa przelewowa 2 za 1"),
  );
  assert.deepEqual(remoteState.calls, ["dup-check"]);
  assert.deepEqual(remoteState.uploadedWith, []);
  assert.deepEqual(remoteState.rpcCalls, []);
});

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
    findDuplicateRpc: () => ({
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

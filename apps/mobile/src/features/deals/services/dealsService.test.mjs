import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

globalThis.__DEV__ = false;

const SUPABASE_MOCK_KEY = Symbol.for("kan84.dealsService.supabase");
const IMAGE_MOCK_KEY = Symbol.for("kan84.dealsService.imageUrl");

globalThis[SUPABASE_MOCK_KEY] = {
  rpc: () => {
    throw new Error("Unexpected supabase.rpc() call");
  },
  from: () => {
    throw new Error("Unexpected supabase.from() call");
  },
};

globalThis[IMAGE_MOCK_KEY] = (path) =>
  path ? `https://cdn.local/${path}` : undefined;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "react") {
      return { url: "mock:deals-service-react", shortCircuit: true };
    }
    if (specifier === "@/lib/supabase") {
      return { url: "mock:deals-service-supabase", shortCircuit: true };
    }
    if (specifier === "@/lib/geo") {
      return {
        url: new URL("../../../lib/geo.ts", import.meta.url).href,
        shortCircuit: true,
      };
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
    if (context.parentURL?.endsWith("/dealsService.ts")) {
      if (specifier === "./dealImageService") {
        return { url: "mock:deals-service-image", shortCircuit: true };
      }
      if (specifier === "../types") {
        return nextResolve("../types.ts", context);
      }
      if (specifier === "./dealsCache") {
        return nextResolve("./dealsCache.ts", context);
      }
      if (specifier === "./postgisPoint") {
        return nextResolve("./postgisPoint.ts", context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:deals-service-react") {
      return {
        format: "module",
        shortCircuit: true,
        source: `export const useCallback = (fn) => fn;
export const useEffect = () => {};
export const useState = (init) => [typeof init === "function" ? init() : init, () => {}];
export const useSyncExternalStore = (_sub, snap) => snap();`,
      };
    }
    if (url === "mock:deals-service-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan84.dealsService.supabase");
export const supabase = {
  rpc: (...args) => globalThis[key].rpc(...args),
  from: (...args) => globalThis[key].from(...args),
};`,
      };
    }
    if (url === "mock:deals-service-image") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan84.dealsService.imageUrl");
export const resolveDealImageUrl = (path) => globalThis[key](path);`,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  DEALS_FETCH_RADIUS_METERS,
  fetchApprovedDeals,
  fetchDealById,
  mapDealsNearRow,
} = await import("./dealsService.ts");
const { clearLiveDealsCache, getLiveDealsState } =
  await import("./dealsCache.ts");
const { DEFAULT_CENTER } = await import("../../../lib/geo.ts");
const { dealsMessages } = await import("../../../messages/index.ts");

function makeDealsNearRow(overrides = {}) {
  return {
    id: "550e8400-e29b-41d4-a716-446655440000",
    is_mine: false,
    title: "Kawa przelewowa",
    description: "Opis okazji",
    price: 9.5,
    old_price: 15,
    discount_label: "-37%",
    coupon_code: "KAWA10",
    image_url: "user-1/pic.jpg",
    valid_until: "2026-12-20T23:59:59.000Z",
    confirmations: 4,
    denials: 1,
    created_at: "2026-12-10T10:00:00.000Z",
    location_id: "loc-1",
    location_name: "Kawiarnia Rynek",
    address: "Rynek Główny 1",
    latitude: 50.0617,
    longitude: 19.9373,
    category_id: "kawa",
    category_label: "Kawa",
    emoji: "☕",
    distance_m: 120,
    author_username: "Kamil_PK",
    author_is_verified: true,
    ...overrides,
  };
}

function setSupabaseMock(overrides) {
  globalThis[SUPABASE_MOCK_KEY] = {
    rpc: () => {
      throw new Error("Unexpected supabase.rpc() call");
    },
    from: () => {
      throw new Error("Unexpected supabase.from() call");
    },
    ...overrides,
  };
}

function makeRpcQuery(result, recorded = {}) {
  return {
    abortSignal(signal) {
      recorded.signal = signal;
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
}

const STORE_LOCATION_ID = "6f9619ff-8b86-4d11-b42d-00c04fc964ff";

function makeByIdChain(result, recorded = {}) {
  const chain = {
    select(cols) {
      recorded.select = cols;
      return chain;
    },
    eq(col, val) {
      recorded.eq = [col, val];
      return chain;
    },
    abortSignal(signal) {
      recorded.signal = signal;
      return chain;
    },
    maybeSingle() {
      return chain;
    },
    overrideTypes() {
      return chain;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return chain;
}

test("mapDealsNearRow maps price 0 vs null, nullable fields, image URL, and guards unknown or prototype category_id", () => {
  globalThis[IMAGE_MOCK_KEY] = (path) =>
    path ? `https://cdn.local/${path}` : undefined;

  const freeDeal = mapDealsNearRow(
    makeDealsNearRow({
      price: 0,
      old_price: null,
      description: null,
      discount_label: null,
      coupon_code: null,
      address: null,
      valid_until: null,
      image_url: null,
    }),
  );

  assert.equal(freeDeal.price, 0);
  assert.equal(freeDeal.oldPrice, undefined);
  assert.equal(freeDeal.description, undefined);
  assert.equal(freeDeal.badgeText, undefined);
  assert.equal(freeDeal.couponCode, undefined);
  assert.equal(freeDeal.address, "");
  assert.equal(freeDeal.validUntil, null);
  assert.equal(freeDeal.imageUrl, undefined);

  const nullPriceDeal = mapDealsNearRow(
    makeDealsNearRow({
      price: null,
      image_url: "u1/photo.png",
      author_username: null,
      author_is_verified: false,
    }),
  );
  assert.equal(nullPriceDeal.price, undefined);
  assert.equal(nullPriceDeal.imageUrl, "https://cdn.local/u1/photo.png");
  assert.equal(nullPriceDeal.authorUsername, undefined);
  assert.equal(nullPriceDeal.authorIsVerified, false);
  assert.equal(freeDeal.authorUsername, "Kamil_PK");
  assert.equal(freeDeal.authorIsVerified, true);

  for (const weirdCategory of ["unknown", "__proto__", "toString"]) {
    assert.equal(
      mapDealsNearRow(makeDealsNearRow({ category_id: weirdCategory }))
        .category,
      "inne",
    );
  }
});

test("fetchApprovedDeals forwards RPC parameters, handles null data, skips jitter refetches, and maps errors", async (t) => {
  clearLiveDealsCache();
  const rpcCalls = [];

  setSupabaseMock({
    rpc: (fn, args) => {
      const recorded = { fn, args };
      rpcCalls.push(recorded);
      return makeRpcQuery(
        {
          data: [makeDealsNearRow()],
          error: null,
        },
        recorded,
      );
    },
  });

  const first = await fetchApprovedDeals();
  assert.equal(first.length, 1);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, "deals_near");
  assert.deepEqual(rpcCalls[0].args, {
    p_latitude: DEFAULT_CENTER.latitude,
    p_longitude: DEFAULT_CENTER.longitude,
    p_radius_m: DEALS_FETCH_RADIUS_METERS,
    p_include_expired: false,
    p_limit: 500,
  });
  assert.ok(rpcCalls[0].signal instanceof AbortSignal);

  // Small jitter (< 300 m) hits cache without calling RPC again
  const nearby = {
    latitude: DEFAULT_CENTER.latitude + 0.0002,
    longitude: DEFAULT_CENTER.longitude,
  };
  await fetchApprovedDeals(nearby);
  assert.equal(rpcCalls.length, 1);

  // Force refresh or moving >= 300 m triggers a new RPC call
  setSupabaseMock({
    rpc: (fn, args) => {
      rpcCalls.push({ fn, args });
      return makeRpcQuery({ data: null, error: null });
    },
  });
  const forced = await fetchApprovedDeals(nearby, { force: true });
  assert.deepEqual(forced, []);
  assert.equal(rpcCalls.length, 2);

  // Moving >= 300 m triggers a refetch and error sets Polish message without raw DB leakage
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args));
  setSupabaseMock({
    rpc: (fn, args) => {
      rpcCalls.push({ fn, args });
      return makeRpcQuery({
        data: null,
        error: { message: "secret postgis internal failure" },
      });
    },
  });

  const far = { latitude: DEFAULT_CENTER.latitude + 0.01, longitude: 19.9373 };
  await fetchApprovedDeals(far);
  assert.equal(rpcCalls.length, 3);
  assert.equal(logged.length, 1);
  const state = getLiveDealsState();
  assert.equal(state.error, dealsMessages.errors.loadNearbyFailed);
  assert.equal(state.error.includes("secret postgis"), false);
});

test("fetchDealById skips DB for invalid UUIDs and queries & maps valid UUIDs", async () => {
  let fromCalled = false;
  setSupabaseMock({
    from: () => {
      fromCalled = true;
      return makeByIdChain({ data: null, error: null });
    },
  });

  for (const invalidId of [
    "",
    "123",
    "not-a-uuid",
    "550e8400-e29b-41d4-a716-44665544000g",
  ]) {
    assert.equal(await fetchDealById(invalidId), null);
  }
  assert.equal(fromCalled, false);

  const upperUuid = "550E8400-E29B-41D4-A716-446655440000";
  const recorded = {};
  const controller = new AbortController();
  globalThis[IMAGE_MOCK_KEY] = (path) =>
    path ? `https://cdn.local/${path}` : undefined;

  setSupabaseMock({
    from: (table) => {
      recorded.table = table;
      return makeByIdChain(
        {
          data: {
            id: upperUuid,
            title: "Kawa 0 zł",
            description: null,
            category_id: "unknown_cat",
            price: 0,
            old_price: null,
            discount_label: null,
            coupon_code: null,
            image_url: "user-1/hero.webp",
            valid_until: null,
            created_at: "2026-12-10T10:00:00.000Z",
            confirmations: 2,
            denials: 0,
            location_id: STORE_LOCATION_ID,
            brand_id: null,
            author_username: "ania_nowak",
            author_is_verified: true,
            locations: {
              name: "Sklep Centrum",
              address: null,
              location: { type: "Point", coordinates: [19.94, 50.06] },
            },
            brands: null,
          },
          error: null,
        },
        recorded,
      );
    },
  });

  const deal = await fetchDealById(upperUuid, { signal: controller.signal });
  assert.equal(recorded.table, "deals");
  assert.deepEqual(recorded.eq, ["id", upperUuid]);
  assert.equal(recorded.signal, controller.signal);
  assert.deepEqual(deal, {
    id: upperUuid,
    title: "Kawa 0 zł",
    description: undefined,
    storeName: "Sklep Centrum",
    address: "",
    locationId: STORE_LOCATION_ID,
    brandId: undefined,
    brandName: undefined,
    category: "inne",
    location: { latitude: 50.06, longitude: 19.94 },
    price: 0,
    oldPrice: undefined,
    badgeText: undefined,
    couponCode: undefined,
    imageUrl: "https://cdn.local/user-1/hero.webp",
    validUntil: null,
    createdAt: "2026-12-10T10:00:00.000Z",
    confirmations: 2,
    denials: 0,
    authorUsername: "ania_nowak",
    authorIsVerified: true,
  });
});

test("fetchDealById handles missing row, missing location, invalid PostGIS point, aborted signal, and DB errors", async (t) => {
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args));

  const validUuid = "550e8400-e29b-41d4-a716-446655440001";

  setSupabaseMock({
    from: () => makeByIdChain({ data: null, error: null }),
  });
  assert.equal(await fetchDealById(validUuid), null);

  setSupabaseMock({
    from: () =>
      makeByIdChain({
        data: {
          id: validUuid,
          title: "Brak lokacji",
          description: null,
          category_id: "kawa",
          price: null,
          old_price: null,
          discount_label: null,
          coupon_code: null,
          image_url: null,
          valid_until: null,
          created_at: "2026-12-10T10:00:00.000Z",
          confirmations: 0,
          denials: 0,
          location_id: null,
          brand_id: null,
          locations: null,
          brands: null,
        },
        error: null,
      }),
  });
  assert.equal(await fetchDealById(validUuid), null);
  assert.equal(logged.length, 1);

  setSupabaseMock({
    from: () =>
      makeByIdChain({
        data: {
          id: validUuid,
          title: "Zła geometria",
          description: null,
          category_id: "kawa",
          price: null,
          old_price: null,
          discount_label: null,
          coupon_code: null,
          image_url: null,
          valid_until: null,
          created_at: "2026-12-10T10:00:00.000Z",
          confirmations: 0,
          denials: 0,
          location_id: STORE_LOCATION_ID,
          brand_id: null,
          locations: {
            name: "Sklep",
            address: null,
            location: "INVALID_POINT",
          },
          brands: null,
        },
        error: null,
      }),
  });
  assert.equal(await fetchDealById(validUuid), null);
  assert.equal(logged.length, 2);

  // Real DB error logs and throws generic Polish message
  setSupabaseMock({
    from: () =>
      makeByIdChain({
        data: null,
        error: { message: "secret relation deals failed" },
      }),
  });
  await assert.rejects(
    fetchDealById(validUuid),
    (err) =>
      err.message === dealsMessages.errors.loadDetailsFailed &&
      !err.message.includes("secret relation"),
  );
  assert.equal(logged.length, 3);

  // Aborted request throws generic Polish message without logging error
  const abortedController = new AbortController();
  abortedController.abort();
  await assert.rejects(
    fetchDealById(validUuid, { signal: abortedController.signal }),
    (err) => err.message === dealsMessages.errors.loadDetailsFailed,
  );
  assert.equal(logged.length, 3);
});

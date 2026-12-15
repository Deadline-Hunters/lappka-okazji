import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const MOCK_KEY = Symbol.for("kan83.storeLocationsService.supabase");

globalThis[MOCK_KEY] = {
  rpc: () => {
    throw new Error("Unexpected supabase.rpc() call");
  },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase") {
      return { url: "mock:store-locations-supabase", shortCircuit: true };
    }
    if (specifier === "@/lib/geo") {
      return {
        url: new URL("../../../lib/geo.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:store-locations-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.storeLocationsService.supabase");
export const supabase = {
  rpc: (...args) => globalThis[key].rpc(...args),
};`,
      };
    }
    return nextLoad(url, context);
  },
});

const { getNearbyStores } = await import("./storeLocationsService.ts");
const { DEFAULT_CENTER } = await import("../../../lib/geo.ts");

test("getNearbyStores forwards default center and radius to locations_near RPC", async () => {
  let recordedCall = null;
  globalThis[MOCK_KEY] = {
    rpc: async (fn, args) => {
      recordedCall = { fn, args };
      return { data: [], error: null };
    },
  };

  const result = await getNearbyStores();
  assert.deepEqual(result, []);
  assert.deepEqual(recordedCall, {
    fn: "locations_near",
    args: {
      p_latitude: DEFAULT_CENTER.latitude,
      p_longitude: DEFAULT_CENTER.longitude,
      p_radius_m: 5000,
      p_limit: 50,
    },
  });
});

test("getNearbyStores forwards custom center/radius and maps addresses and rounded distances", async () => {
  let recordedCall = null;
  globalThis[MOCK_KEY] = {
    rpc: async (fn, args) => {
      recordedCall = { fn, args };
      return {
        data: [
          {
            id: "loc-1",
            name: "Biedronka",
            address: null,
            latitude: 50.05,
            longitude: 19.94,
            distance_m: 0.4,
            brand_id: null,
            brand_name: null,
          },
          {
            id: "loc-2",
            name: "Lidl",
            address: "ul. Długa 5",
            latitude: 50.06,
            longitude: 19.95,
            distance_m: 124.6,
            brand_id: "brand-lidl",
            brand_name: "Lidl",
          },
        ],
        error: null,
      };
    },
  };

  const result = await getNearbyStores(
    { latitude: 50.05, longitude: 19.94 },
    2500,
  );
  assert.deepEqual(recordedCall, {
    fn: "locations_near",
    args: {
      p_latitude: 50.05,
      p_longitude: 19.94,
      p_radius_m: 2500,
      p_limit: 50,
    },
  });
  assert.deepEqual(result, [
    {
      id: "loc-1",
      name: "Biedronka",
      address: undefined,
      latitude: 50.05,
      longitude: 19.94,
      distanceMeters: 0,
      brandId: undefined,
      brandName: undefined,
    },
    {
      id: "loc-2",
      name: "Lidl",
      address: "ul. Długa 5",
      latitude: 50.06,
      longitude: 19.95,
      distanceMeters: 125,
      brandId: "brand-lidl",
      brandName: "Lidl",
    },
  ]);
});

test("getNearbyStores propagates RPC errors", async () => {
  const rpcError = new Error("locations_near failed");
  globalThis[MOCK_KEY] = {
    rpc: async () => ({ data: null, error: rpcError }),
  };

  await assert.rejects(getNearbyStores(), (err) => err === rpcError);
});

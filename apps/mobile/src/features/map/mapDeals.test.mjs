import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

// mapDeals.ts imports through the `@/` alias and without file extensions, so
// point both at the .ts sources for `node --test`.
const srcUrl = new URL("../../", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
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
});

const { dealToMarker, filtersHidingDeal, findFocusTarget } =
  await import("./mapDeals.ts");

function deal(overrides = {}) {
  return {
    id: "deal-1",
    title: "Kawa przelewowa",
    storeName: "Kawiarnia Rynek",
    address: "Rynek Główny 1",
    category: "kawa",
    location: { latitude: 50.0617, longitude: 19.9373 },
    price: 8,
    oldPrice: 10,
    validUntil: null,
    createdAt: "2020-01-01T00:00:00.000Z",
    confirmations: 0,
    denials: 0,
    ...overrides,
  };
}

test("each branch of a chain deal gets its own pin id", () => {
  const ids = [
    deal({ locationId: "store-a" }),
    deal({ locationId: "store-b" }),
    deal(),
  ].map((item) => dealToMarker(item).id);

  assert.deepEqual(ids, ["deal-1:store-a", "deal-1:store-b", "deal-1:own"]);
});

test("pin label shows Gratis, the discount or the badge", () => {
  assert.equal(dealToMarker(deal({ price: 0 })).label, "Gratis");
  assert.equal(dealToMarker(deal()).label, "-20%");
  assert.equal(
    dealToMarker(deal({ price: null, oldPrice: null, badgeText: "2+1" })).label,
    "2+1",
  );
});

test("focus prefers the requested branch, then any loaded instance of the deal", () => {
  const storeA = deal({ locationId: "store-a" });
  const storeB = deal({ locationId: "store-b" });
  const liveOnly = deal({ id: "deal-2", locationId: "store-c" });

  assert.equal(
    findFocusTarget("deal-1", [storeA, storeB], [], "store-b"),
    storeB,
  );
  assert.equal(findFocusTarget("deal-1", [storeA], [], "store-x"), storeA);
  assert.equal(findFocusTarget("deal-2", [storeA], [liveOnly]), liveOnly);
  assert.equal(findFocusTarget("missing", [storeA], [liveOnly]), null);
});

test("reports which filters would hide the focused deal", () => {
  const coffee = deal();

  assert.deepEqual(
    filtersHidingDeal(coffee, { query: "", category: "all", favorites: [] }),
    { category: false, query: false },
  );
  assert.deepEqual(
    filtersHidingDeal(coffee, {
      query: "pizza",
      category: "jedzenie",
      favorites: [],
    }),
    { category: true, query: true },
  );
});

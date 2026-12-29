import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

// pinGrouping.ts imports through the `@/` alias and without file extensions, so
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

const {
  PIN_GROUP_RADIUS_METERS,
  dealGroupToMarker,
  findGroupForDealKey,
  groupDealsForMap,
} = await import("./pinGrouping.ts");

const BASE_LAT = 50.0617;
const BASE_LNG = 19.9373;
const NOW = Date.parse("2026-12-29T10:00:00.000Z");

// ~1.11 m per 0.00001 degree of latitude.
function offsetMetersNorth(meters) {
  return {
    latitude: BASE_LAT + meters / 111_195,
    longitude: BASE_LNG,
  };
}

function deal(overrides = {}) {
  return {
    id: "deal-1",
    title: "Kawa przelewowa",
    storeName: "Kawiarnia Rynek",
    address: "Rynek Główny 1",
    category: "kawa",
    location: { latitude: BASE_LAT, longitude: BASE_LNG },
    price: 8,
    oldPrice: 12,
    validUntil: null,
    createdAt: "2026-12-29T07:00:00.000Z",
    confirmations: 0,
    denials: 0,
    ...overrides,
  };
}

test("groups 4 separate submissions of the same promotion within 15 m into one pin", () => {
  const deals = [
    deal({ id: "d1", location: offsetMetersNorth(0), confirmations: 1 }),
    deal({
      id: "d2",
      location: offsetMetersNorth(4),
      confirmations: 5,
      badgeText: "-33%",
    }),
    deal({
      id: "d3",
      location: offsetMetersNorth(8),
      confirmations: 2,
      createdAt: "2026-12-29T09:45:00.000Z",
    }),
    deal({ id: "d4", location: offsetMetersNorth(12), confirmations: 3 }),
  ];

  const groups = groupDealsForMap(deals);
  assert.equal(PIN_GROUP_RADIUS_METERS, 15);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].deals.length, 4);
  assert.equal(groups[0].id, "d2:own");

  const expectedLat =
    Math.round(
      (deals.reduce((sum, item) => sum + item.location.latitude, 0) / 4) * 1e6,
    ) / 1e6;
  assert.deepEqual(groups[0].location, {
    latitude: expectedLat,
    longitude: BASE_LNG,
  });

  const marker = dealGroupToMarker(groups[0], NOW);
  assert.equal(marker.id, "d2:own");
  assert.equal(marker.count, 4);
  assert.equal(marker.fresh, true);
  assert.equal(marker.label, "-33%");
});

test("groups nearby branches of the same chain deal and keeps distant branches separate", () => {
  const branchA = deal({
    id: "chain-1",
    locationId: "store-a",
    location: offsetMetersNorth(0),
  });
  const branchB = deal({
    id: "chain-1",
    locationId: "store-b",
    location: offsetMetersNorth(10),
  });
  const branchFar = deal({
    id: "chain-1",
    locationId: "store-c",
    location: offsetMetersNorth(80),
  });

  const groups = groupDealsForMap([branchA, branchB, branchFar]);
  assert.equal(groups.length, 2);

  const sizes = groups.map((group) => group.deals.length).sort();
  assert.deepEqual(sizes, [1, 2]);
});

test("matches normalized Polish titles when category and price/discount match", () => {
  const first = deal({
    id: "d1",
    title: "Kawa mrożona -30%!",
    price: undefined,
    oldPrice: undefined,
    badgeText: "-30%",
    location: offsetMetersNorth(0),
  });
  const second = deal({
    id: "d2",
    title: "  kawa   mrozona 30% ",
    price: undefined,
    oldPrice: undefined,
    badgeText: "-30%",
    location: offsetMetersNorth(5),
  });

  const groups = groupDealsForMap([first, second]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].deals.length, 2);
});

test("does not group different promotions within 15 m", () => {
  const base = deal({ id: "base", location: offsetMetersNorth(0) });
  const differentCategory = deal({
    id: "cat",
    category: "jedzenie",
    location: offsetMetersNorth(1),
  });
  const differentTitle = deal({
    id: "title",
    title: "Kanapka z szynką",
    location: offsetMetersNorth(2),
  });
  const differentPrice = deal({
    id: "price",
    price: 12,
    oldPrice: undefined,
    location: offsetMetersNorth(3),
  });
  const badge20 = deal({
    id: "badge-20",
    title: "Zniżka na napoje",
    price: undefined,
    oldPrice: undefined,
    badgeText: "-20%",
    location: offsetMetersNorth(4),
  });
  const badge50 = deal({
    id: "badge-50",
    title: "Zniżka na napoje",
    price: undefined,
    oldPrice: undefined,
    badgeText: "-50%",
    location: offsetMetersNorth(5),
  });
  const freeOffer = deal({
    id: "free",
    title: "Degustacja kawy",
    price: 0,
    oldPrice: undefined,
    location: offsetMetersNorth(6),
  });
  const unpricedOffer = deal({
    id: "unpriced",
    title: "Degustacja kawy",
    price: undefined,
    oldPrice: undefined,
    location: offsetMetersNorth(7),
  });

  const groups = groupDealsForMap([
    base,
    differentCategory,
    differentTitle,
    differentPrice,
    badge20,
    badge50,
    freeOffer,
    unpricedOffer,
  ]);
  assert.equal(groups.length, 8);
});

test("treats price 0 and Gratis badge with matching category and title as the same offer", () => {
  const numericFree = deal({
    id: "d1",
    title: "Kawa za darmo",
    price: 0,
    oldPrice: undefined,
    location: offsetMetersNorth(0),
  });
  const badgeFree = deal({
    id: "d2",
    title: "kawa za darmo",
    price: undefined,
    oldPrice: undefined,
    badgeText: "Gratis",
    location: offsetMetersNorth(3),
  });

  const groups = groupDealsForMap([numericFree, badgeFree]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].deals.length, 2);
});

test("grouping is invariant to input order and sorts by score, confirmations, then recency", () => {
  const d1 = deal({
    id: "d1",
    confirmations: 2,
    denials: 0,
    createdAt: "2026-12-29T06:00:00.000Z",
    location: offsetMetersNorth(0),
  });
  const d2 = deal({
    id: "d2",
    confirmations: 5,
    denials: 1,
    createdAt: "2026-12-29T05:00:00.000Z",
    location: offsetMetersNorth(2),
  });
  const d3 = deal({
    id: "d3",
    confirmations: 6,
    denials: 2,
    createdAt: "2026-12-29T04:00:00.000Z",
    location: offsetMetersNorth(4),
  });
  const d4 = deal({
    id: "d4",
    confirmations: 2,
    denials: 0,
    createdAt: "2026-12-29T08:00:00.000Z",
    location: offsetMetersNorth(6),
  });

  const forward = groupDealsForMap([d1, d2, d3, d4]);
  const shuffled = groupDealsForMap([d4, d2, d1, d3]);

  assert.equal(forward.length, 1);
  assert.equal(shuffled.length, 1);
  assert.equal(forward[0].id, shuffled[0].id);
  assert.deepEqual(forward[0].location, shuffled[0].location);
  assert.deepEqual(
    forward[0].deals.map((item) => item.id),
    ["d3", "d2", "d4", "d1"],
  );
  assert.deepEqual(
    shuffled[0].deals.map((item) => item.id),
    ["d3", "d2", "d4", "d1"],
  );
});

test("findGroupForDealKey returns the containing group, deal and index", () => {
  const deals = [
    deal({ id: "d1", confirmations: 10, location: offsetMetersNorth(0) }),
    deal({ id: "d2", confirmations: 5, location: offsetMetersNorth(3) }),
    deal({ id: "d3", confirmations: 1, location: offsetMetersNorth(6) }),
  ];

  const groups = groupDealsForMap(deals);
  const firstMatch = findGroupForDealKey(groups, "d1:own");
  assert.equal(firstMatch?.group, groups[0]);
  assert.equal(firstMatch?.deal.id, "d1");
  assert.equal(firstMatch?.index, 0);

  const thirdMatch = findGroupForDealKey(groups, "d3:own");
  assert.equal(thirdMatch?.group, groups[0]);
  assert.equal(thirdMatch?.deal.id, "d3");
  assert.equal(thirdMatch?.index, 2);

  assert.equal(findGroupForDealKey(groups, "missing:own"), null);
  assert.equal(findGroupForDealKey(groups, null), null);
});

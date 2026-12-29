import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

// pinCluster.ts imports through the `@/` alias and without file extensions, so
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
  CLUSTER_MAX_ZOOM,
  CLUSTER_RADIUS_PX,
  clusterPinGroups,
  findMapItemForGroupId,
  getClusterExpansionZoom,
  mapPinItemToMarker,
  projectToWorldPx,
} = await import("./pinCluster.ts");
const { groupDealsForMap } = await import("./pinGrouping.ts");

function makeGroup(id, latitude, longitude) {
  return {
    id: `${id}:own`,
    location: { latitude, longitude },
    deals: [
      {
        id,
        title: `Okazja ${id}`,
        storeName: `Sklep ${id}`,
        address: "Rynek 1",
        category: "kawa",
        location: { latitude, longitude },
        price: 10,
        oldPrice: 15,
        validUntil: null,
        createdAt: "2026-12-29T08:00:00.000Z",
        confirmations: 1,
        denials: 0,
      },
    ],
  };
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

test("does not cluster pins at or above CLUSTER_MAX_ZOOM", () => {
  const groups = [
    makeGroup("a", 50.0617, 19.9373),
    makeGroup("b", 50.0618, 19.9374),
    makeGroup("c", 50.0619, 19.9375),
  ];

  const items = clusterPinGroups(groups, CLUSTER_MAX_ZOOM);
  assert.equal(items.length, 3);
  assert.ok(items.every((item) => item.kind === "pin"));
});

test("merges nearby pins when zoomed out into a center-of-gravity cluster marker", () => {
  const a = makeGroup("a", 50.061, 19.936);
  const b = makeGroup("b", 50.062, 19.938);
  const c = makeGroup("c", 50.063, 19.94);

  const items = clusterPinGroups([a, b, c], 12);
  assert.equal(items.length, 1);

  const cluster = items[0];
  assert.equal(cluster.kind, "cluster");
  assert.equal(cluster.count, 3);
  assert.equal(cluster.id, "cluster:a:own");
  assert.deepEqual(cluster.location, {
    latitude: round6((50.061 + 50.062 + 50.063) / 3),
    longitude: round6((19.936 + 19.938 + 19.94) / 3),
  });

  const marker = mapPinItemToMarker(cluster);
  assert.equal(marker.cluster, true);
  assert.equal(marker.count, 3);
  assert.equal(marker.id, cluster.id);
  assert.deepEqual(
    { latitude: marker.latitude, longitude: marker.longitude },
    cluster.location,
  );
});

test("keeps isolated distant pins as regular pins alongside clusters", () => {
  const closeA = makeGroup("a", 50.0617, 19.9373);
  const closeB = makeGroup("b", 50.0619, 19.9375);
  const farAway = makeGroup("far", 50.15, 20.1);

  const items = clusterPinGroups([closeA, closeB, farAway], 12);
  assert.equal(items.length, 2);

  const clusters = items.filter((item) => item.kind === "cluster");
  const pins = items.filter((item) => item.kind === "pin");
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].count, 2);
  assert.equal(pins.length, 1);
  assert.equal(pins[0].id, "far:own");
  assert.equal(mapPinItemToMarker(pins[0]).cluster, undefined);
});

test("emitted items at zoom < CLUSTER_MAX_ZOOM are all farther apart than CLUSTER_RADIUS_PX", () => {
  const groups = [
    makeGroup("g1", 50.06, 19.93),
    makeGroup("g2", 50.062, 19.932),
    makeGroup("g3", 50.064, 19.934),
    makeGroup("g4", 50.066, 19.936),
    makeGroup("g5", 50.068, 19.938),
    makeGroup("g6", 50.07, 19.94),
    makeGroup("g7", 50.061, 19.945),
    makeGroup("g8", 50.063, 19.946),
  ];

  const zoom = 13;
  const items = clusterPinGroups(groups, zoom);
  for (let i = 0; i < items.length; i += 1) {
    const pi = projectToWorldPx(items[i].location, zoom);
    for (let j = i + 1; j < items.length; j += 1) {
      const pj = projectToWorldPx(items[j].location, zoom);
      const dist = Math.hypot(pi.x - pj.x, pi.y - pj.y);
      assert.ok(
        dist > CLUSTER_RADIUS_PX,
        `expected ${items[i].id} and ${items[j].id} to be > ${CLUSTER_RADIUS_PX}px apart, got ${dist}`,
      );
    }
  }
});

test("clustering is invariant to input order", () => {
  const a = makeGroup("a", 50.06, 19.935);
  const b = makeGroup("b", 50.061, 19.936);
  const c = makeGroup("c", 50.062, 19.937);
  const d = makeGroup("d", 50.12, 20.02);

  const forward = clusterPinGroups([a, b, c, d], 12);
  const shuffled = clusterPinGroups([d, b, a, c], 12);

  assert.deepEqual(
    forward.map(({ id, kind, location }) => ({ id, kind, location })),
    shuffled.map(({ id, kind, location }) => ({ id, kind, location })),
  );
});

test("getClusterExpansionZoom finds a higher zoom where the cluster splits", () => {
  const a = makeGroup("a", 50.061, 19.936);
  const b = makeGroup("b", 50.065, 19.944);
  const currentZoom = 11;

  assert.equal(clusterPinGroups([a, b], currentZoom).length, 1);

  const expansionZoom = getClusterExpansionZoom([a, b], currentZoom);
  assert.ok(expansionZoom > currentZoom);
  assert.ok(expansionZoom <= CLUSTER_MAX_ZOOM);
  assert.ok(clusterPinGroups([a, b], expansionZoom).length >= 2);
});

test("findMapItemForGroupId locates both unclustered pins and parent clusters", () => {
  const closeA = makeGroup("a", 50.0617, 19.9373);
  const closeB = makeGroup("b", 50.0618, 19.9374);
  const farAway = makeGroup("far", 50.15, 20.1);

  const items = clusterPinGroups([closeA, closeB, farAway], 12);
  const clusterItem = findMapItemForGroupId(items, "b:own");
  const pinItem = findMapItemForGroupId(items, "far:own");

  assert.equal(clusterItem?.kind, "cluster");
  assert.equal(pinItem?.kind, "pin");
  assert.equal(findMapItemForGroupId(items, "missing:own"), null);
  assert.equal(findMapItemForGroupId(items, null), null);
});

test("handles empty input and non-finite zoom gracefully", () => {
  assert.deepEqual(clusterPinGroups([], 12), []);

  const groups = [
    makeGroup("a", 50.0617, 19.9373),
    makeGroup("b", 50.0618, 19.9374),
  ];

  const nanItems = clusterPinGroups(groups, Number.NaN);
  assert.equal(nanItems.length, 2);
  assert.ok(nanItems.every((item) => item.kind === "pin"));

  assert.equal(
    getClusterExpansionZoom(groups, CLUSTER_MAX_ZOOM),
    CLUSTER_MAX_ZOOM,
  );
  assert.equal(getClusterExpansionZoom(groups, Number.NaN), CLUSTER_MAX_ZOOM);
});

test("projectToWorldPx doubles per zoom level and clamps extreme latitudes", () => {
  const location = { latitude: 50.0617, longitude: 19.9373 };
  const p12 = projectToWorldPx(location, 12);
  const p13 = projectToWorldPx(location, 13);

  assert.ok(Math.abs(p13.x - p12.x * 2) < 1e-6);
  assert.ok(Math.abs(p13.y - p12.y * 2) < 1e-6);

  const northPole = projectToWorldPx({ latitude: 90, longitude: 0 }, 10);
  const clampedNorth = projectToWorldPx(
    { latitude: 85.051129, longitude: 0 },
    10,
  );
  const southPole = projectToWorldPx({ latitude: -90, longitude: 0 }, 10);
  const clampedSouth = projectToWorldPx(
    { latitude: -85.051129, longitude: 0 },
    10,
  );

  assert.ok(Number.isFinite(northPole.y) && Number.isFinite(southPole.y));
  assert.deepEqual(northPole, clampedNorth);
  assert.deepEqual(southPole, clampedSouth);
});

test("Pass 2 merges clusters whose shifted centers of gravity fall within CLUSTER_RADIUS_PX", () => {
  const zoom = 14;
  const degPerPx = 360 / (512 * 2 ** zoom);
  const baseLat = 50.0617;
  const baseLng = 19.9373;
  const lngAtPx = (px) => baseLng + px * degPerPx;

  // Pass 1 processes a (0 px), b (80 px -> separate cluster), c & d (39 px -> join a, shifting centroid to 26 px).
  // Pass 2 merges cluster [a, c, d] (26 px) with [b] (80 px) because 80 - 26 = 54 px <= 64 px.
  const groups = [
    makeGroup("a", baseLat, lngAtPx(0)),
    makeGroup("b", baseLat, lngAtPx(80)),
    makeGroup("c", baseLat, lngAtPx(39)),
    makeGroup("d", baseLat, lngAtPx(39)),
  ];

  const items = clusterPinGroups(groups, zoom);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "cluster");
  assert.equal(items[0].count, 4);
  assert.equal(
    items[0].location.longitude,
    round6((lngAtPx(0) + lngAtPx(80) + lngAtPx(39) + lngAtPx(39)) / 4),
  );
});

test("splits progressively across zoom levels like InPost clusters", () => {
  const groups = [
    makeGroup("p1a", 50.06, 19.93),
    makeGroup("p1b", 50.06108, 19.93),
    makeGroup("p2a", 50.06, 19.947),
    makeGroup("p2b", 50.06108, 19.947),
    makeGroup("solo", 50.06, 19.986),
  ];

  const overview = clusterPinGroups(groups, 9);
  assert.equal(overview.length, 1);
  assert.equal(overview[0].kind, "cluster");
  assert.equal(overview[0].count, 5);

  const firstSplitZoom = getClusterExpansionZoom(groups, 9);
  const intermediate = clusterPinGroups(groups, firstSplitZoom);
  assert.ok(intermediate.length > 1 && intermediate.length < 5);

  const zoomedIn = clusterPinGroups(groups, CLUSTER_MAX_ZOOM);
  assert.equal(zoomedIn.length, 5);
  assert.ok(zoomedIn.every((item) => item.kind === "pin"));
});

test("co-located distinct groups cap expansion zoom at CLUSTER_MAX_ZOOM", () => {
  const a = makeGroup("a", 50.0617, 19.9373);
  const b = makeGroup("b", 50.0617, 19.9373);

  const clustered = clusterPinGroups([a, b], 14);
  assert.equal(clustered.length, 1);
  assert.equal(clustered[0].kind, "cluster");
  assert.equal(clustered[0].count, 2);

  assert.equal(getClusterExpansionZoom([a, b], 14), CLUSTER_MAX_ZOOM);

  const expanded = clusterPinGroups([a, b], CLUSTER_MAX_ZOOM);
  assert.equal(expanded.length, 2);
  assert.ok(expanded.every((item) => item.kind === "pin"));
});

test("integrates 15 m same-promotion grouping with zoom-out clustering without double counting", () => {
  const baseLat = 50.0617;
  const baseLng = 19.9373;
  const north = (meters) => ({
    latitude: baseLat + meters / 111_195,
    longitude: baseLng,
  });
  const makeDeal = (overrides) => ({
    id: "d1",
    title: "Kawa przelewowa",
    storeName: "Kawiarnia",
    address: "Rynek 1",
    category: "kawa",
    location: north(0),
    price: 8,
    oldPrice: 12,
    validUntil: null,
    createdAt: "2026-12-29T08:00:00.000Z",
    confirmations: 1,
    denials: 0,
    ...overrides,
  });

  const deals = [
    makeDeal({ id: "coffee-1", location: north(0), confirmations: 5 }),
    makeDeal({ id: "coffee-2", location: north(3), confirmations: 2 }),
    makeDeal({ id: "coffee-3", location: north(6), confirmations: 1 }),
    makeDeal({ id: "coffee-4", location: north(9), confirmations: 1 }),
    makeDeal({
      id: "pizza-1",
      title: "Pizza Margherita",
      category: "jedzenie",
      price: 20,
      oldPrice: 30,
      location: north(80),
    }),
  ];

  const groups = groupDealsForMap(deals);
  assert.equal(groups.length, 2);

  const coffeeGroup = groups.find((group) => group.id === "coffee-1:own");
  const pizzaGroup = groups.find((group) => group.id === "pizza-1:own");

  const zoomedOut = clusterPinGroups(groups, 14);
  assert.equal(zoomedOut.length, 1);
  assert.equal(zoomedOut[0].kind, "cluster");
  assert.equal(zoomedOut[0].count, 2);
  assert.deepEqual(zoomedOut[0].location, {
    latitude: round6(
      (coffeeGroup.location.latitude + pizzaGroup.location.latitude) / 2,
    ),
    longitude: baseLng,
  });
  assert.equal(mapPinItemToMarker(zoomedOut[0]).cluster, true);

  const zoomedIn = clusterPinGroups(groups, CLUSTER_MAX_ZOOM);
  assert.equal(zoomedIn.length, 2);
  const coffeeMarker = mapPinItemToMarker(
    zoomedIn.find((item) => item.id === "coffee-1:own"),
  );
  const pizzaMarker = mapPinItemToMarker(
    zoomedIn.find((item) => item.id === "pizza-1:own"),
  );
  assert.equal(coffeeMarker.cluster, undefined);
  assert.equal(coffeeMarker.count, 4);
  assert.equal(pizzaMarker.cluster, undefined);
  assert.equal(pizzaMarker.count, undefined);
});

test("handles empty input and non-finite zoom gracefully", () => {
  assert.deepEqual(clusterPinGroups([], 12), []);

  const groups = [
    makeGroup("a", 50.0617, 19.9373),
    makeGroup("b", 50.0618, 19.9374),
  ];

  const nanItems = clusterPinGroups(groups, Number.NaN);
  assert.equal(nanItems.length, 2);
  assert.ok(nanItems.every((item) => item.kind === "pin"));

  assert.equal(
    getClusterExpansionZoom(groups, CLUSTER_MAX_ZOOM),
    CLUSTER_MAX_ZOOM,
  );
  assert.equal(getClusterExpansionZoom(groups, Number.NaN), CLUSTER_MAX_ZOOM);
});

test("projectToWorldPx doubles per zoom level and clamps extreme latitudes", () => {
  const location = { latitude: 50.0617, longitude: 19.9373 };
  const p12 = projectToWorldPx(location, 12);
  const p13 = projectToWorldPx(location, 13);

  assert.ok(Math.abs(p13.x - p12.x * 2) < 1e-6);
  assert.ok(Math.abs(p13.y - p12.y * 2) < 1e-6);

  const northPole = projectToWorldPx({ latitude: 90, longitude: 0 }, 10);
  const clampedNorth = projectToWorldPx(
    { latitude: 85.051129, longitude: 0 },
    10,
  );
  const southPole = projectToWorldPx({ latitude: -90, longitude: 0 }, 10);
  const clampedSouth = projectToWorldPx(
    { latitude: -85.051129, longitude: 0 },
    10,
  );

  assert.ok(Number.isFinite(northPole.y) && Number.isFinite(southPole.y));
  assert.deepEqual(northPole, clampedNorth);
  assert.deepEqual(southPole, clampedSouth);
});

test("Pass 2 merges clusters whose shifted centers of gravity fall within CLUSTER_RADIUS_PX", () => {
  const zoom = 14;
  const degPerPx = 360 / (512 * 2 ** zoom);
  const baseLat = 50.0617;
  const baseLng = 19.9373;
  const lngAtPx = (px) => baseLng + px * degPerPx;

  // Pass 1 processes a (0 px), b (80 px -> separate cluster), c & d (39 px -> join a, shifting centroid to 26 px).
  // Pass 2 merges cluster [a, c, d] (26 px) with [b] (80 px) because 80 - 26 = 54 px <= 64 px.
  const groups = [
    makeGroup("a", baseLat, lngAtPx(0)),
    makeGroup("b", baseLat, lngAtPx(80)),
    makeGroup("c", baseLat, lngAtPx(39)),
    makeGroup("d", baseLat, lngAtPx(39)),
  ];

  const items = clusterPinGroups(groups, zoom);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "cluster");
  assert.equal(items[0].count, 4);
  assert.equal(
    items[0].location.longitude,
    round6((lngAtPx(0) + lngAtPx(80) + lngAtPx(39) + lngAtPx(39)) / 4),
  );
});

test("splits progressively across zoom levels like InPost clusters", () => {
  const groups = [
    makeGroup("p1a", 50.06, 19.93),
    makeGroup("p1b", 50.06108, 19.93),
    makeGroup("p2a", 50.06, 19.947),
    makeGroup("p2b", 50.06108, 19.947),
    makeGroup("solo", 50.06, 19.986),
  ];

  const overview = clusterPinGroups(groups, 9);
  assert.equal(overview.length, 1);
  assert.equal(overview[0].kind, "cluster");
  assert.equal(overview[0].count, 5);

  const firstSplitZoom = getClusterExpansionZoom(groups, 9);
  const intermediate = clusterPinGroups(groups, firstSplitZoom);
  assert.ok(intermediate.length > 1 && intermediate.length < 5);

  const zoomedIn = clusterPinGroups(groups, CLUSTER_MAX_ZOOM);
  assert.equal(zoomedIn.length, 5);
  assert.ok(zoomedIn.every((item) => item.kind === "pin"));
});

test("co-located distinct groups cap expansion zoom at CLUSTER_MAX_ZOOM", () => {
  const a = makeGroup("a", 50.0617, 19.9373);
  const b = makeGroup("b", 50.0617, 19.9373);

  const clustered = clusterPinGroups([a, b], 14);
  assert.equal(clustered.length, 1);
  assert.equal(clustered[0].kind, "cluster");
  assert.equal(clustered[0].count, 2);

  assert.equal(getClusterExpansionZoom([a, b], 14), CLUSTER_MAX_ZOOM);

  const expanded = clusterPinGroups([a, b], CLUSTER_MAX_ZOOM);
  assert.equal(expanded.length, 2);
  assert.ok(expanded.every((item) => item.kind === "pin"));
});

test("integrates 15 m same-promotion grouping with zoom-out clustering without double counting", () => {
  const baseLat = 50.0617;
  const baseLng = 19.9373;
  const north = (meters) => ({
    latitude: baseLat + meters / 111_195,
    longitude: baseLng,
  });
  const makeDeal = (overrides) => ({
    id: "d1",
    title: "Kawa przelewowa",
    storeName: "Kawiarnia",
    address: "Rynek 1",
    category: "kawa",
    location: north(0),
    price: 8,
    oldPrice: 12,
    validUntil: null,
    createdAt: "2026-12-29T08:00:00.000Z",
    confirmations: 1,
    denials: 0,
    ...overrides,
  });

  const deals = [
    makeDeal({ id: "coffee-1", location: north(0), confirmations: 5 }),
    makeDeal({ id: "coffee-2", location: north(3), confirmations: 2 }),
    makeDeal({ id: "coffee-3", location: north(6), confirmations: 1 }),
    makeDeal({ id: "coffee-4", location: north(9), confirmations: 1 }),
    makeDeal({
      id: "pizza-1",
      title: "Pizza Margherita",
      category: "jedzenie",
      price: 20,
      oldPrice: 30,
      location: north(80),
    }),
  ];

  const groups = groupDealsForMap(deals);
  assert.equal(groups.length, 2);

  const coffeeGroup = groups.find((group) => group.id === "coffee-1:own");
  const pizzaGroup = groups.find((group) => group.id === "pizza-1:own");

  const zoomedOut = clusterPinGroups(groups, 14);
  assert.equal(zoomedOut.length, 1);
  assert.equal(zoomedOut[0].kind, "cluster");
  assert.equal(zoomedOut[0].count, 2);
  assert.deepEqual(zoomedOut[0].location, {
    latitude: round6(
      (coffeeGroup.location.latitude + pizzaGroup.location.latitude) / 2,
    ),
    longitude: baseLng,
  });
  assert.equal(mapPinItemToMarker(zoomedOut[0]).cluster, true);

  const zoomedIn = clusterPinGroups(groups, CLUSTER_MAX_ZOOM);
  assert.equal(zoomedIn.length, 2);
  const coffeeMarker = mapPinItemToMarker(
    zoomedIn.find((item) => item.id === "coffee-1:own"),
  );
  const pizzaMarker = mapPinItemToMarker(
    zoomedIn.find((item) => item.id === "pizza-1:own"),
  );
  assert.equal(coffeeMarker.cluster, undefined);
  assert.equal(coffeeMarker.count, 4);
  assert.equal(pizzaMarker.cluster, undefined);
  assert.equal(pizzaMarker.count, undefined);
});

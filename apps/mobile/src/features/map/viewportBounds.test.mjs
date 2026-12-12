import assert from "node:assert/strict";
import test from "node:test";

import {
  boundsCenter,
  containsBounds,
  containsPoint,
  isValidBounds,
  mergeDealsInArea,
  needsFetch,
  padBounds,
  roundBounds,
} from "./viewportBounds.ts";

const view = { south: 50.0, west: 19.9, north: 50.1, east: 20.0 };

test("padBounds grows every side by the factor", () => {
  const padded = padBounds(view, 0.5);
  assert.ok(Math.abs(padded.south - 49.95) < 1e-9);
  assert.ok(Math.abs(padded.north - 50.15) < 1e-9);
  assert.ok(Math.abs(padded.west - 19.85) < 1e-9);
  assert.ok(Math.abs(padded.east - 20.05) < 1e-9);
});

test("padBounds clamps to valid coordinates", () => {
  const padded = padBounds({ south: -89, west: -179, north: 89, east: 179 }, 1);
  assert.deepEqual(padded, { south: -90, west: -180, north: 90, east: 180 });
});

test("containsBounds and containsPoint", () => {
  const outer = padBounds(view, 0.5);
  assert.equal(containsBounds(outer, view), true);
  assert.equal(containsBounds(view, outer), false);
  assert.equal(
    containsPoint(view, { latitude: 50.05, longitude: 19.95 }),
    true,
  );
  assert.equal(
    containsPoint(view, { latitude: 50.2, longitude: 19.95 }),
    false,
  );
});

test("boundsCenter is the middle of the box", () => {
  const center = boundsCenter(view);
  assert.ok(Math.abs(center.latitude - 50.05) < 1e-9);
  assert.ok(Math.abs(center.longitude - 19.95) < 1e-9);
});

test("isValidBounds rejects empty, inverted and NaN boxes", () => {
  assert.equal(isValidBounds(view), true);
  assert.equal(isValidBounds({ ...view, north: view.south }), false);
  assert.equal(isValidBounds({ ...view, east: 19.0 }), false);
  assert.equal(isValidBounds({ ...view, south: Number.NaN }), false);
});

test("needsFetch: first view always fetches", () => {
  assert.equal(needsFetch(null, view), true);
});

test("needsFetch: small pan inside a complete area is skipped", () => {
  const loaded = { area: padBounds(view, 0.5), view, hasMore: false };
  const panned = {
    south: view.south + 0.02,
    west: view.west + 0.02,
    north: view.north + 0.02,
    east: view.east + 0.02,
  };
  assert.equal(needsFetch(loaded, panned), false);
});

test("needsFetch: leaving the loaded area fetches", () => {
  const loaded = { area: padBounds(view, 0.5), view, hasMore: false };
  const far = { south: 51, west: 21, north: 51.1, east: 21.1 };
  assert.equal(needsFetch(loaded, far), true);
});

test("needsFetch: truncated area refetches on zoom but not for the same view", () => {
  const loaded = { area: padBounds(view, 0.5), view, hasMore: true };
  assert.equal(needsFetch(loaded, { ...view }), false);
  const zoomedIn = { south: 50.04, west: 19.94, north: 50.06, east: 19.96 };
  assert.equal(needsFetch(loaded, zoomedIn), true);
});

test("needsFetch: float noise on a truncated area doesn't refetch once rounded", () => {
  const loaded = { area: padBounds(view, 0.5), view, hasMore: true };
  const noisy = {
    south: 50.0 + 1e-12,
    west: 19.9 - 1e-12,
    north: 50.1,
    east: 20.0,
  };
  assert.equal(needsFetch(loaded, roundBounds(noisy)), false);
});

const point = { latitude: 50.05, longitude: 19.95 };

function makeDeal(id, locationId, title = `Deal ${id}`) {
  return { id, locationId, title, location: point };
}

test("mergeDealsInArea keeps one copy of the same deal per branch", () => {
  const branchA = makeDeal("chain", "branch-a", "A");
  const branchB = makeDeal("chain", "branch-b", "B");

  const merged = mergeDealsInArea([branchA], view, [branchB]);
  assert.deepEqual(merged, [branchA, branchB]);
});

test("mergeDealsInArea treats missing locationId as its own key", () => {
  const custom = makeDeal("custom", undefined, "Custom");
  const located = makeDeal("custom", "branch-a", "Located");

  const merged = mergeDealsInArea([custom], view, [located]);
  assert.deepEqual(merged, [custom, located]);
});

test("mergeDealsInArea lets a loaded branch win over the same branch", () => {
  const loaded = makeDeal("chain", "branch-a", "Loaded");
  const extra = makeDeal("chain", "branch-a", "Live");

  const merged = mergeDealsInArea([loaded], view, [extra]);
  assert.deepEqual(merged, [loaded]);
});

test("mergeDealsInArea drops extra deals outside the loaded area", () => {
  const inside = {
    ...makeDeal("inside", "branch-a"),
    location: point,
  };
  const outside = {
    ...makeDeal("outside", "branch-b"),
    location: { latitude: 51, longitude: 21 },
  };

  const merged = mergeDealsInArea([], view, [inside, outside]);
  assert.deepEqual(merged, [inside]);
});

test("mergeDealsInArea accepts a custom display key", () => {
  const first = makeDeal("chain", "branch-a", "First");
  const second = makeDeal("chain", "branch-b", "Second");

  const merged = mergeDealsInArea([first], view, [second], (deal) => deal.id);
  assert.deepEqual(merged, [first]);
});

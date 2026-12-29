import assert from "node:assert/strict";
import test from "node:test";

import { diffMarkers, markerKey } from "./markerDiff.ts";

function marker(id, overrides = {}) {
  return {
    id,
    latitude: 50.06,
    longitude: 19.94,
    emoji: "☕",
    color: "#8A6A3B",
    label: "-20%",
    fresh: false,
    ...overrides,
  };
}

function drawn(...markers) {
  return new Map(markers.map((item) => [item.id, markerKey(item)]));
}

test("unchanged pins stay, changed pins are redrawn, gone pins are removed", () => {
  const current = drawn(marker("same"), marker("changed"), marker("gone"));

  const { remove, add } = diffMarkers(current, [
    marker("same"),
    marker("changed", { label: "Gratis" }),
    marker("new"),
  ]);

  assert.deepEqual(remove, ["changed", "gone"]);
  assert.deepEqual(
    add.map((item) => item.id),
    ["changed", "new"],
  );
});

test("a repeated pin id is drawn only once", () => {
  const { add } = diffMarkers(new Map(), [
    marker("deal-1:own", { label: "first" }),
    marker("deal-1:own", { label: "second" }),
  ]);

  assert.deepEqual(
    add.map((item) => item.label),
    ["first"],
  );
});

test("changing count redraws the pin while count 1 matches undefined", () => {
  assert.equal(
    markerKey(marker("same")),
    markerKey(marker("same", { count: 1 })),
  );

  const current = drawn(marker("single"), marker("group", { count: 2 }));
  const { remove, add } = diffMarkers(current, [
    marker("single", { count: 2 }),
    marker("group", { count: 3 }),
  ]);

  assert.deepEqual(remove, ["single", "group"]);
  assert.deepEqual(
    add.map((item) => item.id),
    ["single", "group"],
  );
});

test("toggling cluster flag changes markerKey and recreates the marker", () => {
  assert.notEqual(
    markerKey(marker("item", { count: 3 })),
    markerKey(marker("item", { count: 3, cluster: true })),
  );

  const current = drawn(marker("item", { count: 3 }));
  const { remove, add } = diffMarkers(current, [
    marker("item", { count: 3, cluster: true }),
  ]);

  assert.deepEqual(remove, ["item"]);
  assert.deepEqual(
    add.map((item) => item.id),
    ["item"],
  );
});

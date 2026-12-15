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

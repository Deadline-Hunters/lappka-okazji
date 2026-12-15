import assert from "node:assert/strict";
import test from "node:test";

import {
  boundsTarget,
  cameraCommand,
  fitResultsDecision,
  resultsTarget,
} from "./camera.ts";

const RYNEK = { latitude: 50.0617, longitude: 19.9373 };
const KAZIMIERZ = { latitude: 50.0516, longitude: 19.9449 };

test("one result flies to the point, several fit a box in [lng, lat] order", () => {
  const single = resultsTarget(null, [RYNEK], 16);
  assert.equal(single.id, 1);
  assert.deepEqual(cameraCommand(single), {
    kind: "fly",
    center: [19.9373, 50.0617],
    zoom: 16,
  });

  const many = resultsTarget(single, [RYNEK, KAZIMIERZ], 16);
  assert.equal(many.id, 2);
  assert.deepEqual(cameraCommand(many), {
    kind: "fit",
    bounds: [
      [19.9373, 50.0516],
      [19.9449, 50.0617],
    ],
  });
});

test("no results leave the camera where it was", () => {
  const previous = resultsTarget(null, [RYNEK], 16);
  assert.equal(boundsTarget(previous, []), previous);
  assert.equal(resultsTarget(previous, [], 16), previous);
});

test("results are fitted once per search, not on every viewport load", () => {
  assert.equal(fitResultsDecision(false, "kawa|all", null, 3), "reset");
  assert.equal(fitResultsDecision(true, "kawa|all", null, 0), "skip");
  assert.equal(fitResultsDecision(true, "kawa|all", null, 3), "move");
  assert.equal(fitResultsDecision(true, "kawa|all", "kawa|all", 5), "skip");
});

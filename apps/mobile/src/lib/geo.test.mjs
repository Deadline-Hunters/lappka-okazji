import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_CENTER, distanceInMeters, formatDistance } from "./geo.ts";

test("distanceInMeters computes 0 for identical points, is symmetric, and matches haversine scale", () => {
  assert.equal(distanceInMeters(DEFAULT_CENTER, DEFAULT_CENTER), 0);

  const nearby = { latitude: 50.0647, longitude: 19.9449 };
  const ab = distanceInMeters(DEFAULT_CENTER, nearby);
  const ba = distanceInMeters(nearby, DEFAULT_CENTER);
  assert.equal(ab, ba);
  assert.ok(ab > 600 && ab < 700, `Expected ~637 m, got ${ab}`);

  // 1 degree of latitude along a meridian ~ 111,195 m
  const oneDegreeLat = distanceInMeters(
    { latitude: 50, longitude: 19 },
    { latitude: 51, longitude: 19 },
  );
  assert.ok(
    Math.abs(oneDegreeLat - 111_195) < 50,
    `Expected ~111195 m, got ${oneDegreeLat}`,
  );
});

test("formatDistance rounds sub-kilometer distances to nearest 10 m and formats km with Polish comma", () => {
  assert.equal(formatDistance(0), "0 m");
  assert.equal(formatDistance(4), "0 m");
  assert.equal(formatDistance(5), "10 m");
  assert.equal(formatDistance(124), "120 m");
  assert.equal(formatDistance(126), "130 m");
  assert.equal(formatDistance(994), "990 m");
  assert.equal(formatDistance(999), "1000 m");

  assert.equal(formatDistance(1000), "1,0 km");
  assert.equal(formatDistance(1250), "1,3 km");
  assert.equal(formatDistance(20000), "20,0 km");
});

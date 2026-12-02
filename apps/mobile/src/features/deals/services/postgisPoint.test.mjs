import assert from "node:assert/strict";
import test from "node:test";

import { parsePostgisPoint } from "./postgisPoint.ts";

function buildPointWkbHex({
  longitude,
  latitude,
  littleEndian = true,
  srid = null,
  geomTypeOverride = null,
  prefix = "",
}) {
  const hasSrid = srid !== null;
  const byteLength = hasSrid ? 25 : 21;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  view.setUint8(0, littleEndian ? 1 : 0);
  const geomType = geomTypeOverride ?? (hasSrid ? 0x20000001 : 0x00000001);
  view.setUint32(1, geomType, littleEndian);

  let offset = 5;
  if (hasSrid) {
    view.setUint32(5, srid, littleEndian);
    offset = 9;
  }

  view.setFloat64(offset, longitude, littleEndian);
  view.setFloat64(offset + 8, latitude, littleEndian);

  const hex = Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${prefix}${hex}`;
}

test("parses little-endian EWKB Point with SRID 4326", () => {
  const ewkb = buildPointWkbHex({
    longitude: 19.9373,
    latitude: 50.0617,
    littleEndian: true,
    srid: 4326,
  });

  const parsed = parsePostgisPoint(ewkb);
  assert.ok(parsed);
  assert.ok(Math.abs(parsed.latitude - 50.0617) < 1e-12);
  assert.ok(Math.abs(parsed.longitude - 19.9373) < 1e-12);
});

test("parses big-endian EWKB Point with SRID 4326 and \\x prefix", () => {
  const ewkb = buildPointWkbHex({
    longitude: 19.9373,
    latitude: 50.0617,
    littleEndian: false,
    srid: 4326,
    prefix: "\\x",
  });

  const parsed = parsePostgisPoint(ewkb);
  assert.ok(parsed);
  assert.ok(Math.abs(parsed.latitude - 50.0617) < 1e-12);
  assert.ok(Math.abs(parsed.longitude - 19.9373) < 1e-12);
});

test("parses WKB Point without SRID", () => {
  const wkb = buildPointWkbHex({
    longitude: 19.9373,
    latitude: 50.0617,
    littleEndian: true,
    srid: null,
  });

  const parsed = parsePostgisPoint(wkb);
  assert.ok(parsed);
  assert.ok(Math.abs(parsed.latitude - 50.0617) < 1e-12);
  assert.ok(Math.abs(parsed.longitude - 19.9373) < 1e-12);
});

test("parses GeoJSON Point object", () => {
  const parsed = parsePostgisPoint({
    type: "Point",
    coordinates: [19.9373, 50.0617],
  });

  assert.deepEqual(parsed, { latitude: 50.0617, longitude: 19.9373 });
});

test("parses WKT Point string with optional SRID", () => {
  assert.deepEqual(parsePostgisPoint("SRID=4326;POINT(19.9373 50.0617)"), {
    latitude: 50.0617,
    longitude: 19.9373,
  });
  assert.deepEqual(parsePostgisPoint("POINT(19.9373 50.0617)"), {
    latitude: 50.0617,
    longitude: 19.9373,
  });
});

test("returns null for invalid, non-point, or out-of-range inputs", () => {
  assert.equal(parsePostgisPoint(null), null);
  assert.equal(parsePostgisPoint(undefined), null);
  assert.equal(parsePostgisPoint(""), null);
  assert.equal(parsePostgisPoint("not-hex"), null);
  assert.equal(parsePostgisPoint("0101000020E6100000"), null);
  assert.equal(
    parsePostgisPoint(
      buildPointWkbHex({
        longitude: 19.9373,
        latitude: 50.0617,
        srid: null,
        geomTypeOverride: 2, // LineString
      }),
    ),
    null,
  );
  assert.equal(
    parsePostgisPoint(
      buildPointWkbHex({
        longitude: 19.9373,
        latitude: 95,
        srid: 4326,
      }),
    ),
    null,
  );
  assert.equal(parsePostgisPoint({ type: "Polygon", coordinates: [] }), null);
  assert.equal(
    parsePostgisPoint({ type: "Point", coordinates: [190, 50] }),
    null,
  );
  assert.equal(parsePostgisPoint("SRID=4326;POINT(19.9373 91)"), null);
});

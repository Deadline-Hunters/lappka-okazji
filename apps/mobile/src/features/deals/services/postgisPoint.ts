import type { LatLng } from "@/lib/geo";

const WKB_POINT_TYPE = 1;
const EWKB_SRID_FLAG = 0x20000000;
const HEX_PATTERN = /^[0-9a-f]+$/i;
const WKT_POINT_PATTERN =
  /^(?:SRID=\d+;)?POINT\s*\(\s*([-+]?\d+(?:\.\d+)?)\s+([-+]?\d+(?:\.\d+)?)\s*\)$/i;

function isValidLatLng(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function toLatLng(latitude: number, longitude: number): LatLng | null {
  return isValidLatLng(latitude, longitude) ? { latitude, longitude } : null;
}

function parseWkbPointHex(raw: string): LatLng | null {
  const hex =
    raw.startsWith("\\x") || raw.startsWith("\\X") ? raw.slice(2) : raw;
  if (hex.length < 42 || hex.length % 2 !== 0 || !HEX_PATTERN.test(hex)) {
    return null;
  }

  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  const endianByte = bytes[0];
  if (endianByte !== 0x00 && endianByte !== 0x01) {
    return null;
  }
  const littleEndian = endianByte === 0x01;

  const view = new DataView(bytes.buffer);
  const geomType = view.getUint32(1, littleEndian);
  const baseType = geomType & 0x0000ffff;
  if ((geomType & 0xff) !== WKB_POINT_TYPE && baseType !== WKB_POINT_TYPE) {
    return null;
  }

  const hasSrid = (geomType & EWKB_SRID_FLAG) !== 0;
  const offset = hasSrid ? 9 : 5;
  if (bytes.length < offset + 16) {
    return null;
  }

  const longitude = view.getFloat64(offset, littleEndian);
  const latitude = view.getFloat64(offset + 8, littleEndian);
  return toLatLng(latitude, longitude);
}

function parseGeoJsonPoint(value: unknown): LatLng | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const record = value as { type?: unknown; coordinates?: unknown };
  if (record.type !== "Point" || !Array.isArray(record.coordinates)) {
    return null;
  }

  const [longitude, latitude] = record.coordinates;
  if (typeof latitude !== "number" || typeof longitude !== "number") {
    return null;
  }

  return toLatLng(latitude, longitude);
}

/**
 * Parses a PostGIS `Point` returned by PostgREST/Supabase (EWKB hex, GeoJSON, or WKT).
 */
export function parsePostgisPoint(value: unknown): LatLng | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    const wktMatch = WKT_POINT_PATTERN.exec(trimmed);
    if (wktMatch) {
      return toLatLng(Number(wktMatch[2]), Number(wktMatch[1]));
    }
    return parseWkbPointHex(trimmed);
  }

  return parseGeoJsonPoint(value);
}

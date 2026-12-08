// Camera targets for DealsMap. The map is driven by a `CameraTarget` prop and
// moves whenever its `id` changes, so every target gets the next id.
// Type-only imports, so this file runs under `node --test`.
import type { LatLng } from "../../lib/geo";

import type { CameraTarget } from "./types";

function nextId(previous: CameraTarget | null) {
  return (previous?.id ?? 0) + 1;
}

/** Flies to one point, optionally at a given zoom. */
export function pointTarget(
  previous: CameraTarget | null,
  location: LatLng,
  zoom?: number,
): CameraTarget {
  return {
    latitude: location.latitude,
    longitude: location.longitude,
    zoom,
    id: nextId(previous),
  };
}

/** Fits a view around all points. Returns `previous` unchanged for no points. */
export function boundsTarget(
  previous: CameraTarget | null,
  points: LatLng[],
): CameraTarget | null {
  if (points.length === 0) {
    return previous;
  }
  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  const southWest = {
    latitude: Math.min(...latitudes),
    longitude: Math.min(...longitudes),
  };
  const northEast = {
    latitude: Math.max(...latitudes),
    longitude: Math.max(...longitudes),
  };
  return {
    latitude: (southWest.latitude + northEast.latitude) / 2,
    longitude: (southWest.longitude + northEast.longitude) / 2,
    bounds: { southWest, northEast },
    id: nextId(previous),
  };
}

/** What DealsMap does with a target: fit a [lng, lat] box or fly to a point. */
export type CameraCommand =
  | { kind: "fit"; bounds: [[number, number], [number, number]] }
  | { kind: "fly"; center: [number, number]; zoom?: number };

/** Turns a target into MapLibre coordinates ([lng, lat], south-west first). */
export function cameraCommand(camera: CameraTarget): CameraCommand {
  if (camera.bounds) {
    const { southWest, northEast } = camera.bounds;
    return {
      kind: "fit",
      bounds: [
        [southWest.longitude, southWest.latitude],
        [northEast.longitude, northEast.latitude],
      ],
    };
  }
  return {
    kind: "fly",
    center: [camera.longitude, camera.latitude],
    zoom: camera.zoom,
  };
}

/**
 * Whether to bring the results into view now. `reset`: fitting is off, so the
 * last fitted key is forgotten. `skip`: no results, or this search and
 * category were already fitted (a viewport load must not pull the camera back
 * while the user pans). `move`: fit after the typing delay.
 */
export function fitResultsDecision(
  enabled: boolean,
  key: string,
  lastFittedKey: string | null,
  resultCount: number,
): "reset" | "skip" | "move" {
  if (!enabled) return "reset";
  if (resultCount === 0 || lastFittedKey === key) return "skip";
  return "move";
}

/**
 * Where to move the camera to show search or filter results: one result gets
 * a close-up, several get a view that fits them all, none leave it alone.
 */
export function resultsTarget(
  previous: CameraTarget | null,
  points: LatLng[],
  singleZoom: number,
): CameraTarget | null {
  if (points.length === 1) {
    return pointTarget(previous, points[0], singleZoom);
  }
  return boundsTarget(previous, points);
}

// Bounding box helpers for loading deals in the visible map area (KAN-61).
// No `@/` imports, so this file runs under `node --test`.

export type MapBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Grows the box by `factor` of its size on every side, so small pans stay
 * inside the area that is already loaded. Clamped to valid coordinates.
 */
export function padBounds(bounds: MapBounds, factor: number): MapBounds {
  const latPad = (bounds.north - bounds.south) * factor;
  const lngPad = (bounds.east - bounds.west) * factor;
  return {
    south: clamp(bounds.south - latPad, -90, 90),
    west: clamp(bounds.west - lngPad, -180, 180),
    north: clamp(bounds.north + latPad, -90, 90),
    east: clamp(bounds.east + lngPad, -180, 180),
  };
}

/** True when `inner` lies completely inside `outer`. */
export function containsBounds(outer: MapBounds, inner: MapBounds): boolean {
  return (
    inner.south >= outer.south &&
    inner.west >= outer.west &&
    inner.north <= outer.north &&
    inner.east <= outer.east
  );
}

/** True when the point lies inside the box (edges included). */
export function containsPoint(
  bounds: MapBounds,
  point: { latitude: number; longitude: number },
): boolean {
  return (
    point.latitude >= bounds.south &&
    point.latitude <= bounds.north &&
    point.longitude >= bounds.west &&
    point.longitude <= bounds.east
  );
}

export function boundsCenter(bounds: MapBounds) {
  return {
    latitude: (bounds.south + bounds.north) / 2,
    longitude: (bounds.west + bounds.east) / 2,
  };
}

/** Rejects empty, inverted or non-finite boxes (e.g. before the map has a size). */
export function isValidBounds(bounds: MapBounds): boolean {
  return (
    [bounds.south, bounds.west, bounds.north, bounds.east].every(
      Number.isFinite,
    ) &&
    bounds.south < bounds.north &&
    bounds.west < bounds.east
  );
}

export type LoadedArea = {
  // The padded area that was requested.
  area: MapBounds;
  // The view that triggered the request.
  view: MapBounds;
  // The area had more deals than the limit.
  hasMore: boolean;
};

/**
 * Decides whether a new view needs a request.
 *
 * - Nothing loaded yet: fetch.
 * - The view fits inside the loaded area and that area was complete: skip.
 * - The loaded area was truncated: fetch for any new view (zooming in can show
 *   deals that were cut off), but not for the same view again.
 */
export function needsFetch(
  loaded: LoadedArea | null,
  view: MapBounds,
): boolean {
  if (!loaded) {
    return true;
  }
  if (!loaded.hasMore) {
    return !containsBounds(loaded.area, view);
  }
  const same =
    loaded.view.south === view.south &&
    loaded.view.west === view.west &&
    loaded.view.north === view.north &&
    loaded.view.east === view.east;
  return !same;
}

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

/**
 * Adds the `extra` deals (e.g. from the shared live store, just published)
 * that fall inside the loaded `area` and aren't loaded yet. Loaded deals win
 * on duplicate display keys. Without an area only the loaded deals are returned.
 */
function dealDisplayKey(deal: { id: string; locationId?: string }): string {
  return `${deal.id}:${deal.locationId ?? "own"}`;
}

export function mergeDealsInArea<
  T extends {
    id: string;
    locationId?: string;
    location: { latitude: number; longitude: number };
  },
>(
  loaded: readonly T[],
  area: MapBounds | null,
  extra: readonly T[],
  keyOf: (deal: T) => string = dealDisplayKey,
): T[] {
  const byKey = new Map(loaded.map((deal) => [keyOf(deal), deal]));
  if (area) {
    for (const deal of extra) {
      const key = keyOf(deal);
      if (!byKey.has(key) && containsPoint(area, deal.location)) {
        byKey.set(key, deal);
      }
    }
  }
  return Array.from(byKey.values());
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

/**
 * Rounds to 6 decimals (about 10 cm), so float noise from map events doesn't
 * make the same view look new and the views can be compared exactly.
 */
export function roundBounds(bounds: MapBounds): MapBounds {
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    south: round(bounds.south),
    west: round(bounds.west),
    north: round(bounds.north),
    east: round(bounds.east),
  };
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
  // Views are rounded with roundBounds, so exact comparison is safe.
  const same =
    loaded.view.south === view.south &&
    loaded.view.west === view.west &&
    loaded.view.north === view.north &&
    loaded.view.east === view.east;
  return !same;
}

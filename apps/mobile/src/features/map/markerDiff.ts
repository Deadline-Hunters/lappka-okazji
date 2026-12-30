// Which map pins to redraw when the marker list changes. Pins are matched by
// id, so loading a new area doesn't make unchanged pins blink.
// Type-only imports, so this file runs under `node --test`.
import type { MapMarker } from "./types";

/** Changing any of these redraws the pin; otherwise the existing marker is kept. */
export function markerKey(marker: MapMarker) {
  return [
    marker.latitude,
    marker.longitude,
    marker.emoji,
    marker.color,
    marker.label ?? "",
    marker.fresh ? 1 : 0,
    marker.count && marker.count > 1 ? marker.count : 1,
    marker.cluster ? 1 : 0,
  ].join("|");
}

/**
 * Compares the pins on the map (`current`: id -> markerKey) with the next
 * marker list. `remove`: pins that are gone or changed. `add`: markers to draw,
 * including the changed ones. A repeated id is drawn once (the first one).
 */
export function diffMarkers(
  current: ReadonlyMap<string, string>,
  next: readonly MapMarker[],
): { remove: string[]; add: MapMarker[] } {
  const nextById = new Map(next.map((marker) => [marker.id, marker]));
  const remove: string[] = [];
  for (const [id, key] of current) {
    const marker = nextById.get(id);
    if (!marker || markerKey(marker) !== key) {
      remove.push(id);
    }
  }

  const removed = new Set(remove);
  const seen = new Set<string>();
  const add: MapMarker[] = [];
  for (const marker of next) {
    if (seen.has(marker.id)) continue;
    seen.add(marker.id);
    if (!current.has(marker.id) || removed.has(marker.id)) {
      add.push(marker);
    }
  }
  return { remove, add };
}

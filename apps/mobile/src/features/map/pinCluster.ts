import type { LatLng } from "@/lib/geo";
import { colors } from "@/theme";

import { dealGroupToMarker, type DealPinGroup } from "./pinGrouping";
import type { MapMarker } from "./types";

export const INITIAL_MAP_ZOOM = 15;
export const CLUSTER_MAX_ZOOM = 16;
export const CLUSTER_RADIUS_PX = 64;

const TILE_SIZE = 512; // MapLibre GL JS world size at zoom 0
const MAX_MERCATOR_LAT = 85.051129;

export type MapPinItem =
  | {
      kind: "pin";
      id: string;
      location: LatLng;
      group: DealPinGroup;
    }
  | {
      kind: "cluster";
      id: string;
      location: LatLng;
      count: number;
      groups: readonly DealPinGroup[];
    };

type WorkingCluster = {
  groups: DealPinGroup[];
  sumX: number;
  sumY: number;
  sumLat: number;
  sumLng: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Projects geographic coordinates to Web Mercator world CSS pixels at `zoom`. */
export function projectToWorldPx(
  location: LatLng,
  zoom: number,
  tileSize = TILE_SIZE,
): { x: number; y: number } {
  const scale = tileSize * 2 ** zoom;
  const x = ((location.longitude + 180) / 360) * scale;
  const lat = clamp(location.latitude, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT);
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function comparePinGroups(a: DealPinGroup, b: DealPinGroup): number {
  const sizeDiff = b.deals.length - a.deals.length;
  if (sizeDiff !== 0) {
    return sizeDiff;
  }
  return a.id.localeCompare(b.id);
}

/**
 * Groups nearby `DealPinGroup`s within `radiusPx` on screen into circular
 * center-of-gravity clusters while zoomed out below `maxZoom`.
 */
export function clusterPinGroups(
  groups: readonly DealPinGroup[],
  zoom: number,
  options?: { radiusPx?: number; maxZoom?: number },
): MapPinItem[] {
  if (groups.length === 0) {
    return [];
  }

  const radiusPx = options?.radiusPx ?? CLUSTER_RADIUS_PX;
  const maxZoom = options?.maxZoom ?? CLUSTER_MAX_ZOOM;
  const sorted = [...groups].sort(comparePinGroups);

  if (!Number.isFinite(zoom) || zoom >= maxZoom) {
    return sorted.map((group) => ({
      kind: "pin",
      id: group.id,
      location: group.location,
      group,
    }));
  }

  // Pass 1: greedy assignment to the nearest existing center of gravity.
  const clusters: WorkingCluster[] = [];
  for (const group of sorted) {
    const point = projectToWorldPx(group.location, zoom);
    let bestIndex = -1;
    let bestDistance = Infinity;

    for (let i = 0; i < clusters.length; i += 1) {
      const cluster = clusters[i];
      const count = cluster.groups.length;
      const dist = Math.hypot(
        cluster.sumX / count - point.x,
        cluster.sumY / count - point.y,
      );
      if (dist <= radiusPx && dist < bestDistance) {
        bestDistance = dist;
        bestIndex = i;
      }
    }

    if (bestIndex !== -1) {
      const target = clusters[bestIndex];
      target.groups.push(group);
      target.sumX += point.x;
      target.sumY += point.y;
      target.sumLat += group.location.latitude;
      target.sumLng += group.location.longitude;
    } else {
      clusters.push({
        groups: [group],
        sumX: point.x,
        sumY: point.y,
        sumLat: group.location.latitude,
        sumLng: group.location.longitude,
      });
    }
  }

  // Pass 2: merge clusters whose shifted centers of gravity are still within `radiusPx`.
  while (clusters.length > 1) {
    let bestI = -1;
    let bestJ = -1;
    let bestDistance = Infinity;

    for (let i = 0; i < clusters.length; i += 1) {
      const ci = clusters[i];
      const ni = ci.groups.length;
      const xi = ci.sumX / ni;
      const yi = ci.sumY / ni;

      for (let j = i + 1; j < clusters.length; j += 1) {
        const cj = clusters[j];
        const nj = cj.groups.length;
        const dist = Math.hypot(xi - cj.sumX / nj, yi - cj.sumY / nj);
        if (dist <= radiusPx && dist < bestDistance) {
          bestDistance = dist;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestI === -1 || bestJ === -1) {
      break;
    }

    const first = clusters[bestI];
    const second = clusters[bestJ];
    first.groups.push(...second.groups);
    first.sumX += second.sumX;
    first.sumY += second.sumY;
    first.sumLat += second.sumLat;
    first.sumLng += second.sumLng;
    clusters.splice(bestJ, 1);
  }

  return clusters.map((cluster) => {
    if (cluster.groups.length === 1) {
      const single = cluster.groups[0];
      return {
        kind: "pin",
        id: single.id,
        location: single.location,
        group: single,
      };
    }

    const sortedGroups = [...cluster.groups].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const count = sortedGroups.length;
    return {
      kind: "cluster",
      id: `cluster:${sortedGroups[0].id}`,
      location: {
        latitude: round6(cluster.sumLat / count),
        longitude: round6(cluster.sumLng / count),
      },
      count,
      groups: sortedGroups,
    };
  });
}

/** Finds the zoom level at which a cluster splits into multiple items, capped at `maxZoom`. */
export function getClusterExpansionZoom(
  groups: readonly DealPinGroup[],
  currentZoom: number,
  options?: { radiusPx?: number; maxZoom?: number },
): number {
  const maxZoom = options?.maxZoom ?? CLUSTER_MAX_ZOOM;
  if (!Number.isFinite(currentZoom) || currentZoom >= maxZoom) {
    return maxZoom;
  }

  const start = Math.floor(currentZoom * 2) / 2 + 0.5;
  for (let z = start; z <= maxZoom; z += 0.5) {
    if (z >= maxZoom) {
      return maxZoom;
    }
    if (clusterPinGroups(groups, z, options).length > 1) {
      return Math.min(maxZoom, Math.max(z + 0.25, currentZoom + 1));
    }
  }

  return maxZoom;
}

/** Converts a pin or cluster item into a `MapMarker` for `DealsMap`. */
export function mapPinItemToMarker(
  item: MapPinItem,
  now = Date.now(),
): MapMarker {
  if (item.kind === "pin") {
    return dealGroupToMarker(item.group, now);
  }

  return {
    id: item.id,
    latitude: item.location.latitude,
    longitude: item.location.longitude,
    emoji: "",
    color: colors.neutralDark,
    count: item.count,
    cluster: true,
  };
}

/** Finds the rendered pin or parent cluster containing `groupId`. */
export function findMapItemForGroupId(
  items: readonly MapPinItem[],
  groupId: string | null,
): MapPinItem | null {
  if (!groupId) {
    return null;
  }

  for (const item of items) {
    if (item.kind === "pin" && item.group.id === groupId) {
      return item;
    }
    if (
      item.kind === "cluster" &&
      item.groups.some((group) => group.id === groupId)
    ) {
      return item;
    }
  }

  return null;
}

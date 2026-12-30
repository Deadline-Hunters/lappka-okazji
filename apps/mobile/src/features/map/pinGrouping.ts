import {
  CATEGORIES,
  dealDisplayKey,
  isFresh,
  type Deal,
} from "@/features/deals/types";
import { distanceInMeters, type LatLng } from "@/lib/geo";
import { normalizeText } from "@/lib/search";

import { dealPinLabel } from "./mapDeals";
import type { MapMarker } from "./types";

export const PIN_GROUP_RADIUS_METERS = 15;

export type DealPinGroup = {
  id: string;
  location: LatLng;
  deals: readonly Deal[];
};

function normalizeTitle(title: string): string {
  return normalizeText(title)
    .replace(/\b\d+(?:[.,]\d{1,2})?\s*(?:zl|pln|zlotych|zloty|gr)\b/g, " ")
    .replace(/[+-]\s*\d+(?:[.,]\d+)?\s*%/g, " ")
    .replace(/(^|[^0-9.,])[1-9]\d\s*%/g, "$1 ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function offerSignature(deal: Deal): string {
  if (deal.price != null) {
    return `price:${Math.round(deal.price * 100)}`;
  }
  const badge = normalizeText(deal.badgeText ?? "")
    .replace(/[^a-z0-9.,%+-]+/g, "")
    .trim();
  if (badge === "gratis") {
    return "price:0";
  }
  const percentMatch = badge.match(/^-?(\d+(?:[.,]\d+)?)%$/);
  if (percentMatch) {
    return `discount:${percentMatch[1].replace(",", ".")}%`;
  }
  return badge ? `badge:${badge}` : "unpriced";
}

/** Canonical signature used to decide whether two deals describe the same promotion. */
export function promotionSignature(deal: Deal): string {
  const title = normalizeTitle(deal.title);
  if (title === "") {
    return `id:${deal.id}`;
  }
  return `${deal.category}|${title}|${offerSignature(deal)}`;
}

/** True when two deals share the same id or the same normalized promotion details. */
export function areSamePromotion(a: Deal, b: Deal): boolean {
  return a.id === b.id || promotionSignature(a) === promotionSignature(b);
}

function parseTimestamp(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Deterministic ordering inside a promotion bucket so `group.id`, centroid
 * placement and `1 z N` navigation never flicker as viewport queries reorder rows.
 */
function compareGroupedDeals(a: Deal, b: Deal): number {
  const scoreDiff = b.confirmations - b.denials - (a.confirmations - a.denials);
  if (scoreDiff !== 0) {
    return scoreDiff;
  }

  const confirmationsDiff = b.confirmations - a.confirmations;
  if (confirmationsDiff !== 0) {
    return confirmationsDiff;
  }

  const createdDiff = parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt);
  if (createdDiff !== 0) {
    return createdDiff;
  }

  return dealDisplayKey(a).localeCompare(dealDisplayKey(b));
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function groupLocation(deals: readonly Deal[]): LatLng {
  if (deals.length === 1) {
    return deals[0].location;
  }

  let latSum = 0;
  let lngSum = 0;
  for (const deal of deals) {
    latSum += deal.location.latitude;
    lngSum += deal.location.longitude;
  }

  return {
    latitude: roundCoordinate(latSum / deals.length),
    longitude: roundCoordinate(lngSum / deals.length),
  };
}

/**
 * Groups deals representing the same promotion (same `deal.id` or matching
 * category, normalized title and price/discount) within `maxDistanceMeters`.
 */
export function groupDealsForMap(
  deals: readonly Deal[],
  maxDistanceMeters = PIN_GROUP_RADIUS_METERS,
): DealPinGroup[] {
  const uniqueDeals: Deal[] = [];
  const seenKeys = new Set<string>();
  const signatureByDealId = new Map<string, string>();

  for (const deal of deals) {
    const key = dealDisplayKey(deal);
    if (seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);
    uniqueDeals.push(deal);

    if (!signatureByDealId.has(deal.id)) {
      signatureByDealId.set(deal.id, promotionSignature(deal));
    }
  }

  const buckets = new Map<string, Deal[]>();
  for (const deal of uniqueDeals) {
    const bucketKey =
      signatureByDealId.get(deal.id) ?? promotionSignature(deal);
    const existing = buckets.get(bucketKey);
    if (existing) {
      existing.push(deal);
    } else {
      buckets.set(bucketKey, [deal]);
    }
  }

  const groups: DealPinGroup[] = [];
  for (const bucketDeals of buckets.values()) {
    const sorted = [...bucketDeals].sort(compareGroupedDeals);
    const clusters: { anchor: Deal; deals: Deal[] }[] = [];

    for (const deal of sorted) {
      const targetCluster = clusters.find(
        (cluster) =>
          distanceInMeters(cluster.anchor.location, deal.location) <=
          maxDistanceMeters,
      );
      if (targetCluster) {
        targetCluster.deals.push(deal);
      } else {
        clusters.push({ anchor: deal, deals: [deal] });
      }
    }

    for (const cluster of clusters) {
      groups.push({
        id: dealDisplayKey(cluster.deals[0]),
        location: groupLocation(cluster.deals),
        deals: cluster.deals,
      });
    }
  }

  return groups;
}

/** Finds the group, deal and 0-based index matching a `dealDisplayKey`. */
export function findGroupForDealKey(
  groups: readonly DealPinGroup[],
  dealKey: string | null,
): { group: DealPinGroup; deal: Deal; index: number } | null {
  if (!dealKey) {
    return null;
  }

  for (const group of groups) {
    const index = group.deals.findIndex(
      (deal) => dealDisplayKey(deal) === dealKey,
    );
    if (index !== -1) {
      return { group, deal: group.deals[index], index };
    }
  }

  // An optimistic custom-location submission starts as `<dealId>:own` until
  // the DB row with its real `location_id` UUID replaces it in liveDeals.
  if (dealKey.endsWith(":own")) {
    const fallbackDealId = dealKey.slice(0, -4);
    for (const group of groups) {
      const index = group.deals.findIndex((deal) => deal.id === fallbackDealId);
      if (index !== -1) {
        return { group, deal: group.deals[index], index };
      }
    }
  }

  return null;
}

/** Next (`step = 1`) or previous (`step = -1`) `dealDisplayKey` in a group, wrapping around. */
export function adjacentGroupedDealKey(
  group: DealPinGroup,
  currentIndex: number,
  step: -1 | 1,
): string {
  const count = group.deals.length;
  const nextIndex = (((currentIndex + step) % count) + count) % count;
  return dealDisplayKey(group.deals[nextIndex]);
}

/** Converts a pin group into a single map marker with an optional `count` badge. */
export function dealGroupToMarker(
  group: DealPinGroup,
  now = Date.now(),
): MapMarker {
  const primary = group.deals[0];
  const category = CATEGORIES[primary.category];
  let label = dealPinLabel(primary);
  if (!label) {
    for (let i = 1; i < group.deals.length; i += 1) {
      const candidate = dealPinLabel(group.deals[i]);
      if (candidate) {
        label = candidate;
        break;
      }
    }
  }

  return {
    id: group.id,
    latitude: group.location.latitude,
    longitude: group.location.longitude,
    emoji: category.emoji,
    color: category.color,
    label,
    fresh: group.deals.some((deal) => isFresh(deal, now)),
    count: group.deals.length > 1 ? group.deals.length : undefined,
  };
}

import { distanceInMeters, type LatLng } from "@/lib/geo";
import { normalizeText } from "@/lib/search";

import { areSimilarDealTitles } from "./dealTitleSimilarity";
import type { Deal } from "./types";

export {
  areSimilarDealTitles,
  dealProductTokensMatch,
  normalizeDealProductTokens,
} from "./dealTitleSimilarity";

export const DUPLICATE_DEAL_RADIUS_METERS = 10;
const SAME_STORE_NAME_SNAP_METERS = 50;

export type DuplicateDealCandidate = {
  title: string;
  location: LatLng | null;
  locationId?: string | null;
  storeName?: string;
  chainBrandId?: string | null;
};

/**
 * Finds an active deal in `existingDeals` that duplicates `candidate` by
 * spatial proximity (same store, same chain, within 10 m, or matching custom
 * store name within 50 m) and similar product title.
 */
export function findDuplicateDealInList(
  candidate: DuplicateDealCandidate,
  existingDeals: readonly Deal[],
  options?: { maxDistanceMeters?: number; now?: number },
): Deal | null {
  const trimmedTitle = candidate.title.trim();
  if (!trimmedTitle) {
    return null;
  }

  const maxDistanceMeters =
    options?.maxDistanceMeters ?? DUPLICATE_DEAL_RADIUS_METERS;
  const now = options?.now ?? Date.now();
  const normalizedStoreName =
    !candidate.locationId && candidate.storeName
      ? normalizeText(candidate.storeName.trim())
      : "";

  let best: { deal: Deal; distance: number } | null = null;

  for (const deal of existingDeals) {
    if (deal.validUntil != null) {
      const expiresAt = Date.parse(deal.validUntil);
      if (Number.isFinite(expiresAt) && expiresAt <= now) {
        continue;
      }
    }

    const distance = candidate.location
      ? distanceInMeters(candidate.location, deal.location)
      : Number.POSITIVE_INFINITY;

    const sameStore = Boolean(
      candidate.locationId && deal.locationId === candidate.locationId,
    );
    const sameChain = Boolean(
      candidate.chainBrandId && deal.brandId === candidate.chainBrandId,
    );
    const withinRadius = distance <= maxDistanceMeters;
    const sameCustomStoreName = Boolean(
      normalizedStoreName &&
      candidate.location &&
      normalizeText(deal.storeName.trim()) === normalizedStoreName &&
      distance <= SAME_STORE_NAME_SNAP_METERS,
    );

    if (!sameStore && !sameChain && !withinRadius && !sameCustomStoreName) {
      continue;
    }

    if (!areSimilarDealTitles(deal.title, trimmedTitle)) {
      continue;
    }

    const effectiveDistance =
      sameStore && !Number.isFinite(distance) ? 0 : distance;

    if (
      !best ||
      effectiveDistance < best.distance ||
      (effectiveDistance === best.distance &&
        deal.confirmations > best.deal.confirmations)
    ) {
      best = { deal, distance: effectiveDistance };
    }
  }

  return best?.deal ?? null;
}

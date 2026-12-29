import { distanceInMeters, type LatLng } from "@/lib/geo";
import { normalizeText } from "@/lib/search";

import type { Deal } from "./types";

export const DUPLICATE_DEAL_RADIUS_METERS = 10;
const SAME_STORE_NAME_SNAP_METERS = 50;

const STOP_WORDS = new Set([
  "na",
  "do",
  "po",
  "za",
  "od",
  "ze",
  "we",
  "dla",
  "przy",
  "oraz",
  "lub",
  "bez",
  "pod",
  "nad",
]);

const PROMO_WORDS = new Set([
  "promocja",
  "promocji",
  "promocyjna",
  "promocyjne",
  "przecena",
  "przecenione",
  "przeceniony",
  "rabat",
  "rabatem",
  "znizka",
  "taniej",
  "gratis",
  "darmo",
  "darmowa",
  "darmowe",
  "darmowy",
  "oferta",
  "ofercie",
]);

function compareAscii(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Extracts sorted, normalized Polish product tokens from a deal title,
 * stripping prices, discounts and promo filler words. Mirrors Postgres
 * `public.normalize_deal_product_tokens`.
 */
export function normalizeDealProductTokens(title: string): string[] {
  const cleaned = normalizeText(title)
    .replace(/\b\d+(?:[.,]\d{1,2})?\s*(?:zl|pln|zlotych|zloty|gr)\b/g, " ")
    .replace(/[+-]\s*\d+(?:[.,]\d+)?\s*%/g, " ")
    .replace(/(^|[^0-9.,])[1-9]\d\s*%/g, "$1 ")
    .replace(/\b(\d+)\s+(ml|l|g|kg|dag|mg|szt|pak|op)\b/g, "$1$2");

  const uniqueBase = new Set<string>();
  for (const token of cleaned.split(/[^a-z0-9]+/)) {
    if (!token) continue;
    if (/\d/.test(token) || (token.length >= 2 && !STOP_WORDS.has(token))) {
      uniqueBase.add(token);
    }
  }

  const baseTokens = Array.from(uniqueBase).sort(compareAscii);
  const productTokens = baseTokens.filter((token) => !PROMO_WORDS.has(token));

  return productTokens.length > 0 ? productTokens : baseTokens;
}

/**
 * Checks whether two normalized product tokens represent the same word,
 * allowing minor Polish inflection while keeping numeric tokens exact.
 * Mirrors Postgres `public.deal_product_tokens_match`.
 */
export function dealProductTokensMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b)) return false;

  const requiredPrefix = Math.max(4, Math.max(a.length, b.length) - 2);
  return (
    a.length >= 4 &&
    b.length >= 4 &&
    Math.abs(a.length - b.length) <= 2 &&
    a.slice(0, requiredPrefix) === b.slice(0, requiredPrefix)
  );
}

/**
 * Returns true when two deal titles describe the same discounted product.
 * Mirrors Postgres `public.are_similar_deal_titles`.
 */
export function areSimilarDealTitles(titleA: string, titleB: string): boolean {
  const a = normalizeDealProductTokens(titleA);
  const b = normalizeDealProductTokens(titleB);

  if (a.length === 0 || b.length === 0) {
    return false;
  }

  const numsA = a.filter((token) => /\d/.test(token));
  const numsB = b.filter((token) => /\d/.test(token));
  if (
    numsA.length > 0 &&
    numsB.length > 0 &&
    (numsA.length !== numsB.length ||
      numsA.some((value, index) => value !== numsB[index]))
  ) {
    return false;
  }

  const matchA = a.filter((tokA) =>
    b.some((tokB) => dealProductTokensMatch(tokA, tokB)),
  ).length;
  const matchB = b.filter((tokB) =>
    a.some((tokA) => dealProductTokensMatch(tokA, tokB)),
  ).length;

  const matched = Math.min(matchA, matchB);
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);

  return (
    (minLen === 1 && maxLen === 1 && matched === 1) ||
    (minLen >= 2 && matched === minLen) ||
    (minLen >= 4 && 5 * matched >= 4 * maxLen)
  );
}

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

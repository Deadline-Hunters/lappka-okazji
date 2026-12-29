import { POLISH_STOP_WORDS } from "@/lib/polish-stopwords";
import { normalizeText } from "@/lib/search";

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
 * stripping prices, discounts, stopwords and promo filler words. Mirrors
 * Postgres `public.normalize_deal_product_tokens`.
 */
export function normalizeDealProductTokens(title: string): string[] {
  const cleaned = normalizeText(title)
    .replace(/\b\d+(?:[.,]\d{1,2})?\s*(?:zl|pln|zlotych|zloty|gr)\b/g, " ")
    .replace(/[+-]\s*\d+(?:[.,]\d+)?\s*%/g, " ")
    .replace(/(^|[^0-9.,])[1-9]\d\s*%/g, "$1 ")
    .replace(/\b(\d+)\s+(ml|l|g|kg|dag|mg|szt|pak|op)\b/g, "$1$2");

  const uniqueRaw = new Set<string>();
  for (const token of cleaned.split(/[^a-z0-9]+/)) {
    if (!token) continue;
    if (/\d/.test(token) || token.length >= 2) {
      uniqueRaw.add(token);
    }
  }

  const rawTokens = Array.from(uniqueRaw).sort(compareAscii);
  const nonStopTokens = rawTokens.filter(
    (token) => /\d/.test(token) || !POLISH_STOP_WORDS.has(token),
  );
  const baseTokens = nonStopTokens.length > 0 ? nonStopTokens : rawTokens;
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

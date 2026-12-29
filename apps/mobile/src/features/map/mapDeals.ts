import {
  categoryFilterSuffix,
  matchesCategory,
  type CategoryFilter,
} from "@/features/deals/categories";
import { matchesDealSearch } from "@/features/deals/search";
import {
  CATEGORIES,
  dealDisplayKey,
  discountPercent,
  isFresh,
  type Deal,
  type DealCategory,
} from "@/features/deals/types";
import { mapMessages } from "@/messages";

import type { MapMarker } from "./types";

export type MapDealFilter = {
  query: string;
  category: CategoryFilter;
  favorites: readonly DealCategory[];
};

/** True when the deal passes both the search and the category filter. */
export function matchesMapFilter(deal: Deal, filter: MapDealFilter) {
  return (
    matchesCategory(deal, filter.category, filter.favorites) &&
    matchesDealSearch(deal, filter.query)
  );
}

/**
 * The deal to focus when the map is opened with `?dealId=…`: a loaded deal
 * first, otherwise one from the shared live store (outside the loaded area).
 * A chain deal can have several branch instances; prefer the requested branch
 * and fall back to any loaded instance of the same deal.
 */
export function findFocusTarget(
  dealId: string,
  deals: readonly Deal[],
  liveDeals: readonly Deal[],
  locationId?: string,
): Deal | null {
  const matchesBranch = (deal: Deal) =>
    deal.id === dealId && (!locationId || deal.locationId === locationId);
  const matchesDeal = (deal: Deal) => deal.id === dealId;

  return (
    deals.find(matchesBranch) ??
    liveDeals.find(matchesBranch) ??
    (locationId
      ? (deals.find(matchesDeal) ?? liveDeals.find(matchesDeal) ?? null)
      : null)
  );
}

/** Which filters would hide the deal, so they can be cleared before focusing it. */
export function filtersHidingDeal(deal: Deal, filter: MapDealFilter) {
  return {
    category: !matchesCategory(deal, filter.category, filter.favorites),
    query: !matchesDealSearch(deal, filter.query),
  };
}

/** Short label displayed beneath a deal pin: "Gratis", "-N%" or the badge. */
export function dealPinLabel(deal: Deal): string | undefined {
  const discount = discountPercent(deal);
  return deal.price === 0
    ? "Gratis"
    : discount
      ? `-${discount}%`
      : deal.badgeText;
}

/** Pin for a deal: category emoji and color, label "Gratis", "-N%" or the badge. */
export function dealToMarker(deal: Deal): MapMarker {
  const category = CATEGORIES[deal.category];
  return {
    id: dealDisplayKey(deal),
    latitude: deal.location.latitude,
    longitude: deal.location.longitude,
    emoji: category.emoji,
    color: category.color,
    label: dealPinLabel(deal),
    fresh: isFresh(deal),
  };
}

export function emptyResultsMessage(query: string, category: CategoryFilter) {
  const inCategory = categoryFilterSuffix(category);
  return query
    ? mapMessages.states.emptySearch(query, inCategory)
    : mapMessages.states.emptyCategory(inCategory);
}

import {
  categoryFilterSuffix,
  matchesCategory,
  type CategoryFilter,
} from "@/features/deals/categories";
import { matchesDealSearch } from "@/features/deals/search";
import {
  CATEGORIES,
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
 */
export function findFocusTarget(
  dealId: string,
  deals: readonly Deal[],
  liveDeals: readonly Deal[],
): Deal | null {
  return (
    deals.find((deal) => deal.id === dealId) ??
    liveDeals.find((deal) => deal.id === dealId) ??
    null
  );
}

/** Which filters would hide the deal, so they can be cleared before focusing it. */
export function filtersHidingDeal(deal: Deal, filter: MapDealFilter) {
  return {
    category: !matchesCategory(deal, filter.category, filter.favorites),
    query: !matchesDealSearch(deal, filter.query),
  };
}

/** Pin for a deal: category emoji and color, label "Gratis", "-N%" or the badge. */
export function dealToMarker(deal: Deal): MapMarker {
  const category = CATEGORIES[deal.category];
  const discount = discountPercent(deal);
  return {
    id: deal.id,
    latitude: deal.location.latitude,
    longitude: deal.location.longitude,
    emoji: category.emoji,
    color: category.color,
    label:
      deal.price === 0 ? "Gratis" : discount ? `-${discount}%` : deal.badgeText,
    fresh: isFresh(deal),
  };
}

export function emptyResultsMessage(query: string, category: CategoryFilter) {
  const inCategory = categoryFilterSuffix(category);
  return query
    ? mapMessages.states.emptySearch(query, inCategory)
    : mapMessages.states.emptyCategory(inCategory);
}

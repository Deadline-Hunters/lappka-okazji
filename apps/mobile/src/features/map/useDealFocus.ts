import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";

import type { CategoryFilter } from "@/features/deals/categories";
import type { Deal } from "@/features/deals/types";

import {
  filtersHidingDeal,
  findFocusTarget,
  type MapDealFilter,
} from "./mapDeals";

type FocusParams = {
  dealId?: string | string[];
  locationId?: string | string[];
  focusNonce?: string | string[];
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

type DealFocusOptions = {
  // Loaded deals first; the shared live store knows deals outside the loaded area.
  deals: readonly Deal[];
  liveDeals: readonly Deal[];
  filter: MapDealFilter;
  setCategory: (category: CategoryFilter) => void;
  setQuery: (query: string) => void;
  // Select the deal and move the camera to it. Keep it stable (useCallback).
  onFocus: (deal: Deal) => void;
};

/**
 * Focuses a deal when the map is opened from another screen with
 * `?dealId=…&focusNonce=…` (e.g. "Pokaż na mapie" in DealDetailsScreen).
 * Each dealId + nonce pair is handled once; a filter that would hide the deal
 * is cleared first.
 */
export function useDealFocus({
  deals,
  liveDeals,
  filter,
  setCategory,
  setQuery,
  onFocus,
}: DealFocusOptions) {
  const params = useLocalSearchParams<FocusParams>();
  const dealId = firstParam(params.dealId);
  const locationId = firstParam(params.locationId);
  const nonce = firstParam(params.focusNonce);
  const lastHandledKey = useRef<string | null>(null);
  const { query, category, favorites } = filter;

  useEffect(() => {
    if (!dealId) return;

    const focusKey = `${dealId}:${locationId ?? ""}:${nonce ?? ""}`;
    if (lastHandledKey.current === focusKey) return;

    // Wait until one of the lists has the deal.
    const target = findFocusTarget(dealId, deals, liveDeals, locationId);
    if (!target) return;

    lastHandledKey.current = focusKey;
    const hiding = filtersHidingDeal(target, { query, category, favorites });
    if (hiding.category) setCategory("all");
    if (hiding.query) setQuery("");
    onFocus(target);
  }, [
    dealId,
    locationId,
    nonce,
    deals,
    liveDeals,
    category,
    favorites,
    query,
    setCategory,
    setQuery,
    onFocus,
  ]);
}

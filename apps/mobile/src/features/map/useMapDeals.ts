import { useMemo, useState } from "react";

import { quickCategoryOptions } from "@/features/deals/categories";
import { useLiveDealsSnapshot } from "@/features/deals/services/dealsService";
import { dealDisplayKey } from "@/features/deals/types";
import { useCategoryFilter } from "@/features/deals/useCategoryFilter";

import { matchesMapFilter } from "./mapDeals";
import { dealGroupToMarker, groupDealsForMap } from "./pinGrouping";
import { useViewportDeals } from "./useViewportDeals";
import { mergeDealsInArea } from "./viewportBounds";

/**
 * Deals shown on the map: the visible area's pins plus the search and the
 * category filter applied to them.
 */
export function useMapDeals() {
  // Pins come from the visible map area (KAN-61). Deals already in the shared
  // live store (e.g. published in this session) are added when they fall inside
  // the loaded area, so a new deal shows up right away.
  const viewport = useViewportDeals();
  const liveDeals = useLiveDealsSnapshot();
  const deals = useMemo(
    () =>
      mergeDealsInArea(
        viewport.deals,
        viewport.area,
        liveDeals,
        dealDisplayKey,
      ),
    [viewport.deals, viewport.area, liveDeals],
  );

  const [query, setQuery] = useState("");
  const { category, setCategory, isDefault, favorites, hasFavorites } =
    useCategoryFilter();

  const visibleDeals = useMemo(
    () =>
      deals.filter((deal) =>
        matchesMapFilter(deal, { query, category, favorites }),
      ),
    [deals, query, category, favorites],
  );
  const groups = useMemo(() => groupDealsForMap(visibleDeals), [visibleDeals]);
  const markers = useMemo(
    () => groups.map((group) => dealGroupToMarker(group)),
    [groups],
  );
  const categoryOptions = useMemo(
    () => quickCategoryOptions(deals, category, hasFavorites),
    [deals, category, hasFavorites],
  );

  const trimmedQuery = query.trim();
  const isFiltering = trimmedQuery !== "" || category !== "all";
  // The default "Ulubione" filter doesn't move the camera; the map still starts on the user.
  const shouldFitResults =
    trimmedQuery !== "" || (category !== "all" && !isDefault);

  return {
    viewport,
    // All loaded deals, before the search and the category filter.
    deals,
    liveDeals,
    visibleDeals,
    groups,
    markers,
    categoryOptions,
    query,
    setQuery,
    trimmedQuery,
    category,
    setCategory,
    favorites,
    hasFavorites,
    isFiltering,
    shouldFitResults,
    // Changes only when the search or the category does.
    filterKey: `${category}|${trimmedQuery}`,
  };
}

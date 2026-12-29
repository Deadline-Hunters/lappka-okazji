import { useCallback, useState } from "react";
import { Keyboard } from "react-native";

import { dealDisplayKey, type Deal } from "@/features/deals/types";
import type { LatLng } from "@/lib/geo";

import {
  findMapItemForGroupId,
  getClusterExpansionZoom,
  type MapPinItem,
} from "./pinCluster";
import {
  adjacentGroupedDealKey,
  findGroupForDealKey,
  type DealPinGroup,
} from "./pinGrouping";

type UseMapSelectionParams = {
  groups: readonly DealPinGroup[];
  mapItems: readonly MapPinItem[];
  zoom: number;
  flyTo: (location: LatLng, zoom?: number) => void;
};

/**
 * Tracks the active deal preview on the map, keeping selection aligned with
 * same-promotion pin groups and zoom-out clusters.
 */
export function useMapSelection({
  groups,
  mapItems,
  zoom,
  flyTo,
}: UseMapSelectionParams) {
  const [selectedDealKey, setSelectedDealKey] = useState<string | null>(null);

  // A deal hidden by the search or the category filter also closes its card.
  const selectedMatch = findGroupForDealKey(groups, selectedDealKey);
  const selectedGroup = selectedMatch?.group ?? null;
  const selectedDeal = selectedMatch?.deal ?? null;
  const selectedItem = findMapItemForGroupId(
    mapItems,
    selectedGroup?.id ?? null,
  );

  const selectDeal = useCallback((deal: Deal) => {
    setSelectedDealKey(dealDisplayKey(deal));
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedDealKey(null);
  }, []);

  // Callbacks passed to a DOM component must be async.
  const handleMarkerPress = useCallback(
    async (id: string) => {
      Keyboard.dismiss();
      const item = mapItems.find((entry) => entry.id === id);
      if (!item) return;

      if (item.kind === "cluster") {
        setSelectedDealKey(null);
        flyTo(item.location, getClusterExpansionZoom(item.groups, zoom));
        return;
      }

      const { group } = item;
      setSelectedDealKey((currentKey) => {
        const alreadyInGroup = group.deals.some(
          (deal) => dealDisplayKey(deal) === currentKey,
        );
        return alreadyInGroup ? currentKey : dealDisplayKey(group.deals[0]);
      });
      flyTo(group.location);
    },
    [mapItems, zoom, flyTo],
  );

  const groupPosition =
    selectedMatch && selectedMatch.group.deals.length > 1
      ? {
          index: selectedMatch.index,
          count: selectedMatch.group.deals.length,
          onPrevious: () => {
            setSelectedDealKey(
              adjacentGroupedDealKey(
                selectedMatch.group,
                selectedMatch.index,
                -1,
              ),
            );
          },
          onNext: () => {
            setSelectedDealKey(
              adjacentGroupedDealKey(
                selectedMatch.group,
                selectedMatch.index,
                1,
              ),
            );
          },
        }
      : undefined;

  return {
    selectedDeal,
    selectedMarkerId: selectedItem?.id ?? null,
    groupPosition,
    selectDeal,
    clearSelection,
    handleMarkerPress,
  };
}

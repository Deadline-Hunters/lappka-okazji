import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Image,
  Keyboard,
  Linking,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useRequireAccount } from "@/lib/auth-session";
import { FilterChips } from "@/components/FilterChips";
import { FilterSheet } from "@/components/FilterSheet";
import { IconButton } from "@/components/IconButton";
import { SearchBar } from "@/components/SearchBar";
import {
  categoryFilterOptions,
  type CategoryFilter,
} from "@/features/deals/categories";
import { useDealsInteraction } from "@/features/deals/deals-interaction";
import { dealDisplayKey, type Deal } from "@/features/deals/types";
import { DEFAULT_CENTER } from "@/lib/geo";
import { colors, radius, spacing } from "@/theme";

import { DealPreviewCard } from "./DealPreviewCard";
import DealsMap from "./DealsMap";
import { MapNotices } from "./MapNotices";
import { emptyResultsMessage } from "./mapDeals";
import { mapShadow } from "./mapStyles";
import {
  findMapItemForGroupId,
  getClusterExpansionZoom,
  INITIAL_MAP_ZOOM,
} from "./pinCluster";
import { adjacentGroupedDealKey, findGroupForDealKey } from "./pinGrouping";
import type { Vote } from "./types";
import { useDealFocus } from "./useDealFocus";
import { useFitResults, useMapCamera, USER_ZOOM } from "./useMapCamera";
import { useMapDeals } from "./useMapDeals";
import { useUserLocation } from "./useUserLocation";

export function MapScreen() {
  const { camera, flyTo, showResults } = useMapCamera();
  const { location, status, refresh } = useUserLocation();
  const {
    viewport,
    zoom,
    onZoomChange,
    deals,
    liveDeals,
    visibleDeals,
    groups,
    mapItems,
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
    filterKey,
  } = useMapDeals();
  const [selectedDealKey, setSelectedDealKey] = useState<string | null>(null);
  const [filtersVisible, setFiltersVisible] = useState(false);
  const { votes, toggleVote } = useDealsInteraction();
  const requireAccount = useRequireAccount();
  const hasCenteredOnUser = useRef(false);

  // A deal hidden by the search or the category filter also closes its card.
  const selectedMatch = findGroupForDealKey(groups, selectedDealKey);
  const selectedGroup = selectedMatch?.group ?? null;
  const selectedDeal = selectedMatch?.deal ?? null;
  const selectedItem = findMapItemForGroupId(
    mapItems,
    selectedGroup?.id ?? null,
  );

  useFitResults(shouldFitResults, filterKey, groups, showResults);

  const handleFocus = useCallback(
    (deal: Deal) => {
      // An opened deal wins over the first jump to the user's position.
      hasCenteredOnUser.current = true;
      setSelectedDealKey(dealDisplayKey(deal));
      flyTo(deal.location, USER_ZOOM);
    },
    [flyTo],
  );
  useDealFocus({
    deals,
    liveDeals,
    filter: { query, category, favorites },
    setCategory,
    setQuery,
    onFocus: handleFocus,
  });

  // Center the map on the user once their position is first known.
  useEffect(() => {
    if (location && !hasCenteredOnUser.current) {
      hasCenteredOnUser.current = true;
      flyTo(location, USER_ZOOM);
    }
  }, [location, flyTo]);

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

  const handleMapPress = useCallback(async () => {
    Keyboard.dismiss();
    setSelectedDealKey(null);
  }, []);

  const handleCategorySelect = useCallback(
    (next: CategoryFilter) => {
      Keyboard.dismiss();
      setCategory(next);
    },
    [setCategory],
  );

  const handleFiltersOpen = useCallback(() => {
    Keyboard.dismiss();
    setFiltersVisible(true);
  }, []);

  const handleOpenUrl = useCallback(async (url: string) => {
    await Linking.openURL(url);
  }, []);

  const handleRecenter = useCallback(async () => {
    // Jump to the known position right away, then refine when a fresh one arrives.
    flyTo(location ?? DEFAULT_CENTER, USER_ZOOM);
    const fresh = await refresh();
    if (fresh) {
      flyTo(fresh, USER_ZOOM);
    }
    // The camera move reports new bounds, which loads the deals there.
  }, [refresh, location, flyTo]);

  // One vote per deal: tapping the same button again takes the vote back.
  const handleVote = useCallback(
    (dealId: string, vote: Vote) => {
      if (!requireAccount()) {
        return;
      }
      toggleVote(dealId, vote);
    },
    [requireAccount, toggleVote],
  );

  const insets = useSafeAreaInsets();

  const showEmptyMessage =
    !viewport.isLoading &&
    viewport.area !== null &&
    isFiltering &&
    visibleDeals.length === 0;

  return (
    <View style={styles.container}>
      <View style={styles.mapArea}>
        <DealsMap
          initialCenter={DEFAULT_CENTER}
          initialZoom={INITIAL_MAP_ZOOM}
          markers={markers}
          userLocation={location}
          selectedMarkerId={selectedItem?.id ?? null}
          camera={camera}
          onMarkerPress={handleMarkerPress}
          onMapPress={handleMapPress}
          onOpenUrl={handleOpenUrl}
          onBoundsChange={viewport.onBoundsChange}
          onZoomChange={onZoomChange}
          dom={{ style: styles.map, scrollEnabled: false }}
        />

        <View style={[styles.overlay, { paddingTop: insets.top }]}>
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder="Szukaj okazji w okolicy (np. kawa)"
            accessibilityLabel="Szukaj okazji"
            onFilterPress={handleFiltersOpen}
            elevated
          />

          <FilterChips
            options={categoryOptions}
            selected={category}
            onSelect={handleCategorySelect}
            elevated
            style={styles.chips}
            contentContainerStyle={styles.chipsContent}
          />

          <View style={styles.overlayRow}>
            <MapNotices
              error={viewport.error}
              onRetry={() => void viewport.refresh()}
              emptyMessage={
                showEmptyMessage
                  ? emptyResultsMessage(trimmedQuery, category)
                  : null
              }
              hasMore={viewport.hasMore}
              isLoading={viewport.isLoading}
              locationStatus={status}
            />

            <View style={styles.controlsCol}>
              <IconButton
                icon="locate"
                variant="surface"
                size="lg"
                color={colors.accent}
                onPress={handleRecenter}
                accessibilityLabel="Wycentruj na mojej pozycji"
              />
              <IconButton
                icon="add"
                variant="surface"
                size="lg"
                color={colors.primary}
                onPress={() => {
                  if (!requireAccount()) return;
                  router.push("/add-deal");
                }}
                accessibilityLabel="Dodaj nową okazję"
              />
            </View>
          </View>
        </View>

        {selectedDeal ? (
          <View style={styles.preview}>
            {selectedDeal.imageUrl ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/deals/[id]",
                    params: {
                      id: selectedDeal.id,
                      locationId: selectedDeal.locationId,
                    },
                  })
                }
                style={styles.previewImageCard}
                accessibilityRole="button"
                accessibilityLabel={`Zdjęcie okazji: ${selectedDeal.title}`}
              >
                <Image
                  source={{ uri: selectedDeal.imageUrl }}
                  style={styles.previewImage}
                  resizeMode="cover"
                />
              </Pressable>
            ) : null}
            <DealPreviewCard
              deal={selectedDeal}
              userLocation={location}
              vote={votes[selectedDeal.id] ?? null}
              onVote={(vote) => handleVote(selectedDeal.id, vote)}
              onClose={handleMapPress}
              onPress={() =>
                router.push({
                  pathname: "/deals/[id]",
                  params: {
                    id: selectedDeal.id,
                    locationId: selectedDeal.locationId,
                  },
                })
              }
              groupPosition={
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
                  : undefined
              }
            />
          </View>
        ) : null}
      </View>
      <FilterSheet
        visible={filtersVisible}
        onClose={() => setFiltersVisible(false)}
        title="Kategorie"
        options={categoryFilterOptions(hasFavorites)}
        selected={category}
        onSelect={handleCategorySelect}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  mapArea: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  // Lets touches through to the map everywhere except the search bar, notices and buttons.
  overlay: {
    position: "absolute",
    top: spacing.md,
    left: spacing.lg,
    right: spacing.lg,
    gap: spacing.sm,
    pointerEvents: "box-none",
  },
  // Chips scroll edge to edge, past the overlay's side padding.
  chips: {
    flexGrow: 0,
    marginHorizontal: -spacing.lg,
  },
  chipsContent: {
    paddingHorizontal: spacing.lg,
  },
  overlayRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    pointerEvents: "box-none",
  },
  controlsCol: {
    gap: spacing.sm,
  },
  preview: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    gap: spacing.xs,
    // Above the OSM attribution bar - the tile policy forbids covering it.
    bottom: spacing.lg + 20,
  },
  previewImageCard: {
    height: 112,
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: colors.surfaceMuted,
    elevation: 4,
    ...mapShadow,
  },
  previewImage: {
    width: "100%",
    height: "100%",
  },
});

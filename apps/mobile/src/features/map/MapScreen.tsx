import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useRequireAccount } from "@/lib/auth-session";
import { FilterChips } from "@/components/FilterChips";
import { FilterSheet } from "@/components/FilterSheet";
import { IconButton } from "@/components/IconButton";
import { SearchBar } from "@/components/SearchBar";
import {
  categoryFilterOptions,
  categoryFilterSuffix,
  matchesCategory,
  quickCategoryOptions,
  type CategoryFilter,
} from "@/features/deals/categories";
import { useDealsInteraction } from "@/features/deals/deals-interaction";
import { matchesDealSearch } from "@/features/deals/search";
import { useLiveDealsSnapshot } from "@/features/deals/services/dealSubmissionService";
import { useCategoryFilter } from "@/features/deals/useCategoryFilter";
import { CATEGORIES, discountPercent, isFresh } from "@/features/deals/types";
import { DEFAULT_CENTER, type LatLng } from "@/lib/geo";
import { colors, radius, spacing } from "@/theme";

import { DealPreviewCard } from "./DealPreviewCard";
import DealsMap from "./DealsMap";
import type { CameraTarget, MapMarker, Vote } from "./types";
import { useUserLocation } from "./useUserLocation";
import { useViewportDeals, ZOOM_IN_MESSAGE } from "./useViewportDeals";
import { containsPoint } from "./viewportBounds";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const USER_ZOOM = 16;
// Wait until the user stops typing before moving the camera to the search results.
const SEARCH_CAMERA_DELAY_MS = 500;

function emptyResultsMessage(query: string, category: CategoryFilter) {
  const inCategory = categoryFilterSuffix(category);
  return query
    ? `Brak okazji pasujących do „${query}”${inCategory}.`
    : `Brak okazji${inCategory}.`;
}

export function MapScreen() {
  const [camera, setCamera] = useState<CameraTarget | null>(null);
  const flyTo = useCallback((location: LatLng, zoom?: number) => {
    setCamera((previous) => ({
      ...location,
      zoom,
      id: (previous?.id ?? 0) + 1,
    }));
  }, []);
  const fitTo = useCallback((points: LatLng[]) => {
    const latitudes = points.map((point) => point.latitude);
    const longitudes = points.map((point) => point.longitude);
    const southWest = {
      latitude: Math.min(...latitudes),
      longitude: Math.min(...longitudes),
    };
    const northEast = {
      latitude: Math.max(...latitudes),
      longitude: Math.max(...longitudes),
    };
    setCamera((previous) => ({
      latitude: (southWest.latitude + northEast.latitude) / 2,
      longitude: (southWest.longitude + northEast.longitude) / 2,
      bounds: { southWest, northEast },
      id: (previous?.id ?? 0) + 1,
    }));
  }, []);
  const { dealId: focusedDealIdParam, focusNonce } = useLocalSearchParams<{
    dealId?: string | string[];
    focusNonce?: string | string[];
  }>();
  const focusedDealId = Array.isArray(focusedDealIdParam)
    ? focusedDealIdParam[0]
    : focusedDealIdParam;
  const resolvedFocusNonce = Array.isArray(focusNonce)
    ? focusNonce[0]
    : focusNonce;

  const { location, status, refresh } = useUserLocation();
  const [selectedDealId, setSelectedDealId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const { category, setCategory, isDefault, favorites, hasFavorites } =
    useCategoryFilter();
  const [filtersVisible, setFiltersVisible] = useState(false);
  const { votes, toggleVote } = useDealsInteraction();
  const requireAccount = useRequireAccount();
  const hasCenteredOnUser = useRef(false);
  const lastHandledFocusKey = useRef<string | null>(null);

  // Pins come from the visible map area (KAN-61). Deals already in the shared
  // live store (e.g. published in this session) are added when they fall inside
  // the loaded area, so a new deal shows up right away.
  const viewport = useViewportDeals();
  const liveDeals = useLiveDealsSnapshot();
  const { isLoading: dealsLoading, error: dealsError, hasMore } = viewport;
  const deals = useMemo(() => {
    const byId = new Map(viewport.deals.map((deal) => [deal.id, deal]));
    if (viewport.area) {
      for (const deal of liveDeals) {
        if (!byId.has(deal.id) && containsPoint(viewport.area, deal.location)) {
          byId.set(deal.id, deal);
        }
      }
    }
    return Array.from(byId.values());
  }, [viewport.deals, viewport.area, liveDeals]);
  const visibleDeals = useMemo(
    () =>
      deals.filter(
        (deal) =>
          matchesCategory(deal, category, favorites) &&
          matchesDealSearch(deal, query),
      ),
    [deals, query, category, favorites],
  );
  const categoryOptions = useMemo(
    () => quickCategoryOptions(deals, category, hasFavorites),
    [deals, category, hasFavorites],
  );
  // A deal hidden by the search or the category filter also closes its card.
  const selectedDeal =
    visibleDeals.find((deal) => deal.id === selectedDealId) ?? null;
  const trimmedQuery = query.trim();
  const isFiltering = trimmedQuery !== "" || category !== "all";
  // The default "Ulubione" filter doesn't move the camera; the map still starts on the user.
  const shouldFitResults =
    trimmedQuery !== "" || (category !== "all" && !isDefault);

  // Bring the results into view - they can be outside the visible part of the map.
  // Only when the search or the category changes: `visibleDeals` also changes
  // after every viewport load, which must not pull the camera back while panning.
  const fitKey = `${category}|${trimmedQuery}`;
  const lastFittedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!shouldFitResults) {
      lastFittedKey.current = null;
      return;
    }
    if (visibleDeals.length === 0 || lastFittedKey.current === fitKey) return;

    const timer = setTimeout(() => {
      lastFittedKey.current = fitKey;
      if (visibleDeals.length === 1) {
        flyTo(visibleDeals[0].location, USER_ZOOM);
      } else {
        fitTo(visibleDeals.map((deal) => deal.location));
      }
    }, SEARCH_CAMERA_DELAY_MS);
    return () => clearTimeout(timer);
  }, [shouldFitResults, fitKey, visibleDeals, flyTo, fitTo]);

  const markers = useMemo<MapMarker[]>(
    () =>
      visibleDeals.map((deal) => {
        const category = CATEGORIES[deal.category];
        const discount = discountPercent(deal);
        return {
          id: deal.id,
          latitude: deal.location.latitude,
          longitude: deal.location.longitude,
          emoji: category.emoji,
          color: category.color,
          label:
            deal.price === 0
              ? "Gratis"
              : discount
                ? `-${discount}%`
                : deal.badgeText,
          fresh: isFresh(deal),
        };
      }),
    [visibleDeals],
  );

  // Focus and select a deal when opened from another screen (e.g. "Pokaż na mapie" in DealDetailsScreen).
  useEffect(() => {
    if (!focusedDealId) return;

    const focusKey = `${focusedDealId}:${resolvedFocusNonce ?? ""}`;
    if (lastHandledFocusKey.current === focusKey) return;

    // The deal may be outside the loaded area; the shared store still knows it.
    const targetDeal =
      deals.find((item) => item.id === focusedDealId) ??
      liveDeals.find((item) => item.id === focusedDealId);
    if (!targetDeal) return;

    lastHandledFocusKey.current = focusKey;
    hasCenteredOnUser.current = true;

    if (!matchesCategory(targetDeal, category, favorites)) {
      setCategory("all");
    }
    if (!matchesDealSearch(targetDeal, query)) {
      setQuery("");
    }

    setSelectedDealId(targetDeal.id);
    flyTo(targetDeal.location, USER_ZOOM);
  }, [
    focusedDealId,
    resolvedFocusNonce,
    deals,
    liveDeals,
    category,
    favorites,
    query,
    setCategory,
    flyTo,
  ]);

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
      setSelectedDealId(id);
      const deal = deals.find((item) => item.id === id);
      if (deal) flyTo(deal.location);
    },
    [deals, flyTo],
  );

  const handleMapPress = useCallback(async () => {
    Keyboard.dismiss();
    setSelectedDealId(null);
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

  return (
    <View style={styles.container}>
      <View style={styles.mapArea}>
        <DealsMap
          initialCenter={DEFAULT_CENTER}
          markers={markers}
          userLocation={location}
          selectedMarkerId={selectedDeal?.id ?? null}
          camera={camera}
          onMarkerPress={handleMarkerPress}
          onMapPress={handleMapPress}
          onOpenUrl={handleOpenUrl}
          onBoundsChange={viewport.onBoundsChange}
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
            <View style={styles.notices}>
              {dealsError ? (
                <Pressable
                  onPress={() => void viewport.refresh()}
                  style={styles.notice}
                  accessibilityRole="button"
                  accessibilityLabel="Spróbuj ponownie pobrać okazje"
                >
                  <Text style={styles.noticeErrorText}>
                    {dealsError} Dotknij, aby odświeżyć.
                  </Text>
                </Pressable>
              ) : !dealsLoading &&
                viewport.area !== null &&
                isFiltering &&
                visibleDeals.length === 0 ? (
                <View style={styles.notice} pointerEvents="none">
                  <Text style={styles.noticeText}>
                    {emptyResultsMessage(trimmedQuery, category)}
                  </Text>
                </View>
              ) : null}
              {!dealsError && hasMore ? (
                <View style={styles.notice} pointerEvents="none">
                  <Text style={styles.noticeText}>{ZOOM_IN_MESSAGE}</Text>
                </View>
              ) : null}
              {dealsLoading ? (
                <View
                  style={[styles.notice, styles.loadingNotice]}
                  pointerEvents="none"
                  accessibilityLabel="Wczytywanie okazji"
                >
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={styles.noticeText}>Wczytywanie okazji…</Text>
                </View>
              ) : null}
              {status === "denied" || status === "unavailable" ? (
                <View style={styles.notice} pointerEvents="none">
                  <Text style={styles.noticeText}>
                    {status === "denied"
                      ? "Brak zgody na lokalizację - pokazujemy centrum Krakowa."
                      : "Nie udało się ustalić lokalizacji - pokazujemy centrum Krakowa."}
                  </Text>
                </View>
              ) : null}
            </View>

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
                    params: { id: selectedDeal.id },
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
                  params: { id: selectedDeal.id },
                })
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

const shadow = {
  shadowColor: "#000",
  shadowOpacity: 0.12,
  shadowRadius: 6,
  shadowOffset: { width: 0, height: 2 },
} as const;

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
  notices: {
    flex: 1,
    gap: spacing.sm,
    pointerEvents: "box-none",
  },
  notice: {
    alignSelf: "flex-start",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    elevation: 3,
    ...shadow,
  },
  noticeText: {
    fontSize: 13,
    color: colors.text,
  },
  loadingNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  noticeErrorText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.danger,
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
    ...shadow,
  },
  previewImage: {
    width: "100%",
    height: "100%",
  },
});

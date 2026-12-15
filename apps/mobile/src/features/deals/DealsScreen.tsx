import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  FlatList,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { LoadingState } from "@/components/LoadingState";
import { SearchBar } from "@/components/SearchBar";
import { Toast } from "@/components/Toast";
import { useUserLocation } from "@/features/map/useUserLocation";
import { Alert } from "@/lib/alert";
import { useRequireAccount } from "@/lib/auth-session";
import { DEFAULT_CENTER, distanceInMeters, type LatLng } from "@/lib/geo";
import { commonMessages, dealsMessages } from "@/messages";
import { colors, radius, shadows, spacing } from "@/theme";

import { DealCard } from "./components/DealCard";
import { DealsLocationBanner } from "./components/DealsLocationBanner";
import { useDealsInteraction } from "./deals-interaction";
import { matchesDealSearch } from "./search";
import {
  DEALS_FETCH_RADIUS_METERS,
  useLiveDeals,
} from "./services/dealsService";
import {
  DEAL_SORT_OPTIONS,
  dealDisplayKey,
  type Deal,
  type DealSortOption,
} from "./types";

const BACKGROUND_REFRESH_DELAY_MS = 5 * 60 * 1000;

type ToastState = {
  id: number;
  message: string;
};

export function DealsScreen() {
  const requireAccount = useRequireAccount();
  const { location, refresh } = useUserLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<DealSortOption>("closest");
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const { deals, isLoading, error, refreshDeals } = useLiveDeals(location);
  const { bookmarkedIds, toggleBookmark, votes } = useDealsInteraction();

  const toastId = useRef(0);
  const backgroundedAt = useRef<number | null>(null);

  const referenceLocation = location ?? DEFAULT_CENTER;

  const showToast = useCallback((message: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message });
  }, []);

  const hideToast = useCallback(() => setToast(null), []);

  const refreshDealsWithFeedback = useCallback(
    async (target: LatLng) => {
      const ok = await refreshDeals(target);
      if (!ok) {
        showToast(dealsMessages.errors.refreshFailed);
      }
    },
    [refreshDeals, showToast],
  );

  // Refresh stale data when the app has been in the background for a while.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") {
        backgroundedAt.current ??= Date.now();
        return;
      }

      const leftAt = backgroundedAt.current;
      backgroundedAt.current = null;

      if (
        leftAt !== null &&
        Date.now() - leftAt >= BACKGROUND_REFRESH_DELAY_MS
      ) {
        void refreshDealsWithFeedback(referenceLocation);
      }
    });

    return () => subscription.remove();
  }, [referenceLocation, refreshDealsWithFeedback]);

  const filteredAndSortedDeals = useMemo(() => {
    const result = deals.filter((deal) => matchesDealSearch(deal, searchQuery));

    return [...result].sort((a, b) => {
      if (sortBy === "closest") {
        const distA = distanceInMeters(referenceLocation, a.location);
        const distB = distanceInMeters(referenceLocation, b.location);
        return distA - distB;
      }

      if (sortBy === "newest") {
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      }

      if (sortBy === "biggest_discount") {
        const getDiscount = (deal: Deal) => {
          if (
            deal.price != null &&
            deal.oldPrice &&
            deal.oldPrice > deal.price
          ) {
            return (deal.oldPrice - deal.price) / deal.oldPrice;
          }
          return 0;
        };

        return getDiscount(b) - getDiscount(a);
      }

      if (sortBy === "bookmarked") {
        const isA = bookmarkedIds.has(a.id) ? 1 : 0;
        const isB = bookmarkedIds.has(b.id) ? 1 : 0;
        return isB - isA;
      }

      return 0;
    });
  }, [deals, searchQuery, sortBy, referenceLocation, bookmarkedIds]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const freshLocation = await refresh();
      await refreshDealsWithFeedback(
        freshLocation ?? location ?? DEFAULT_CENTER,
      );
    } finally {
      setRefreshing(false);
    }
  }, [location, refresh, refreshDealsWithFeedback]);

  const handleBookmarkToggle = (dealId: string) => {
    if (!requireAccount()) {
      return;
    }
    toggleBookmark(dealId);
  };

  const handleActionPress = (deal: Deal) => {
    router.push({
      pathname: "/deals/[id]",
      params: { id: deal.id, locationId: deal.locationId },
    });
  };

  const trimmedQuery = searchQuery.trim();

  return (
    <View style={styles.container}>
      <View style={styles.headerContainer}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Szukaj okazji w okolicy (np. kawa, obiad, sł...)"
          onFilterPress={() => {
            Alert.alert(
              commonMessages.dialogs.filtersTitle,
              dealsMessages.dialogs.filtersComingSoon,
            );
          }}
        />
        <FilterChips
          options={DEAL_SORT_OPTIONS}
          selected={sortBy}
          onSelect={setSortBy}
        />
      </View>

      <FlatList
        data={filteredAndSortedDeals}
        keyExtractor={(item) => dealDisplayKey(item)}
        renderItem={({ item }) => (
          <View style={styles.cardWrapper}>
            <DealCard
              deal={item}
              userLocation={location}
              userVote={votes[item.id] ?? null}
              isBookmarked={bookmarkedIds.has(item.id)}
              onBookmarkToggle={handleBookmarkToggle}
              onPress={handleActionPress}
            />
          </View>
        )}
        ListHeaderComponent={
          !isLoading && !(error && deals.length === 0) ? (
            <View style={styles.bannerWrapper}>
              <DealsLocationBanner
                city={
                  location
                    ? "Okazje w Twojej okolicy"
                    : "Kraków (domyślna lokalizacja)"
                }
                radiusMeters={DEALS_FETCH_RADIUS_METERS}
                dealsCount={filteredAndSortedDeals.length}
              />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          isLoading ? (
            <LoadingState message={dealsMessages.states.loadingNearby} />
          ) : error ? (
            <EmptyState
              card
              tone="danger"
              icon="cloud-offline-outline"
              title={dealsMessages.errors.loadNearbyTitle}
              message={error}
              action={{
                label: commonMessages.actions.retry,
                onPress: () => void refreshDeals(referenceLocation),
              }}
            />
          ) : trimmedQuery ? (
            <EmptyState
              card
              icon="search-outline"
              title={dealsMessages.states.emptySearchTitle}
              message={dealsMessages.states.emptySearchMessage(trimmedQuery)}
            />
          ) : (
            <EmptyState
              card
              icon="pricetag-outline"
              title={dealsMessages.states.emptyAreaTitle}
              message={dealsMessages.states.emptyAreaMessage}
            />
          )
        }
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      />

      <Toast
        key={toast?.id ?? "toast"}
        message={toast?.message ?? null}
        onHide={hideToast}
      />

      <View style={styles.fabContainer}>
        <Button
          variant="primary"
          size="md"
          icon="add"
          label="Dodaj okazję"
          onPress={() => {
            if (!requireAccount()) return;
            router.push("/add-deal");
          }}
          style={styles.fabButton}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerContainer: {
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
    backgroundColor: colors.background,
  },
  bannerWrapper: {
    paddingBottom: spacing.sm,
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xl * 2,
    gap: spacing.md,
  },
  cardWrapper: {
    marginBottom: spacing.xs,
  },
  fabContainer: {
    position: "absolute",
    right: spacing.md,
    bottom: spacing.md,
    zIndex: 10,
    borderRadius: radius.pill,
    ...shadows.lg,
  },
  fabButton: {
    borderRadius: radius.pill,
  },
});

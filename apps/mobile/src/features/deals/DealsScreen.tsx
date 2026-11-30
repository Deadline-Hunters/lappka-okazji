import { router } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { LoadingState } from "@/components/LoadingState";
import { SearchBar } from "@/components/SearchBar";
import { useUserLocation } from "@/features/map/useUserLocation";
import { Alert } from "@/lib/alert";
import { useRequireAccount } from "@/lib/auth-session";
import { DEFAULT_CENTER, distanceInMeters } from "@/lib/geo";
import { colors, radius, shadows, spacing } from "@/theme";

import { DealCard } from "./components/DealCard";
import { DealsLocationBanner } from "./components/DealsLocationBanner";
import { useDealsInteraction } from "./deals-interaction";
import { matchesDealSearch } from "./search";
import { useLiveDeals } from "./services/dealSubmissionService";
import { DEAL_SORT_OPTIONS, type Deal, type DealSortOption } from "./types";

export function DealsScreen() {
  const requireAccount = useRequireAccount();
  const { location, refresh } = useUserLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<DealSortOption>("closest");
  const [refreshing, setRefreshing] = useState(false);
  const { deals, isLoading, error, refreshDeals } = useLiveDeals(location);
  const { bookmarkedIds, toggleBookmark, votes } = useDealsInteraction();

  const referenceLocation = location ?? DEFAULT_CENTER;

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

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const freshLocation = await refresh();
      await refreshDeals(freshLocation ?? location ?? DEFAULT_CENTER);
    } finally {
      setRefreshing(false);
    }
  };

  const handleBookmarkToggle = (dealId: string) => {
    if (!requireAccount()) {
      return;
    }
    toggleBookmark(dealId);
  };

  const handleActionPress = (deal: Deal) => {
    router.push({ pathname: "/deals/[id]", params: { id: deal.id } });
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
              "Filtry",
              "Filtrowanie zaawansowane (kategorie, widełki cenowe) w przygotowaniu.",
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
        keyExtractor={(item) => item.id}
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
          !isLoading && !error ? (
            <View style={styles.bannerWrapper}>
              <DealsLocationBanner
                city=""
                radiusMeters={500}
                dealsCount={filteredAndSortedDeals.length}
              />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          isLoading ? (
            <LoadingState message="Wczytywanie okazji z okolicy..." />
          ) : error ? (
            <EmptyState
              card
              tone="danger"
              icon="cloud-offline-outline"
              title="Nie udało się pobrać okazji"
              message={error}
              action={{
                label: "Spróbuj ponownie",
                onPress: () => void refreshDeals(referenceLocation),
              }}
            />
          ) : trimmedQuery ? (
            <EmptyState
              card
              icon="search-outline"
              title="Brak okazji"
              message={`Nie znaleziono ofert pasujących do „${trimmedQuery}”. Spróbuj użyć innych słów kluczowych lub zmienić filtry.`}
            />
          ) : (
            <EmptyState
              card
              icon="pricetag-outline"
              title="Brak aktywnych okazji"
              message="W Twojej okolicy nie ma jeszcze dodanych okazji. Bądź pierwszy i podziel się promocją!"
            />
          )
        }
        contentContainerStyle={styles.listContent}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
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

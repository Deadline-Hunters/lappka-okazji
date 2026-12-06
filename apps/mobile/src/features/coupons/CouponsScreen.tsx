import * as Clipboard from "expo-clipboard";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  FlatList,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";

import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { SearchBar } from "@/components/SearchBar";
import { Toast } from "@/components/Toast";
import { Alert } from "@/lib/alert";
import { matchesQuery } from "@/lib/search";
import { colors, spacing } from "@/theme";

import { CouponCard } from "./components/CouponCard";
import { CouponQrModal } from "./components/CouponQrModal";
import { fetchCoupons, getCouponsVersion } from "./services/couponService";
import {
  COUPON_FILTERS,
  isEndingSoon,
  type Coupon,
  type CouponFilter,
} from "./types";

const BACKGROUND_REFRESH_DELAY_MS = 5 * 60 * 1000;

type ToastState = {
  id: number;
  message: string;
};

export function CouponsScreen() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<CouponFilter>("all");
  const [qrCoupon, setQrCoupon] = useState<Coupon | null>(null);
  const [qrVisible, setQrVisible] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const toastId = useRef(0);
  const backgroundedAt = useRef<number | null>(null);
  const loadedVersion = useRef(getCouponsVersion());

  const showToast = useCallback((message: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message });
  }, []);

  const hideToast = useCallback(() => setToast(null), []);

  // Returns false when the request failed, so refreshes can tell the user.
  const loadCoupons = useCallback(async () => {
    const fetchVersion = getCouponsVersion();
    try {
      const nextCoupons = await fetchCoupons();
      loadedVersion.current = fetchVersion;
      setCoupons(nextCoupons);
      setError(false);
      return true;
    } catch (error) {
      console.error("Failed to load coupons", error);
      // The error state is the list's empty component, so the list is cleared to make it show.
      setCoupons([]);
      setError(true);
      return false;
    }
  }, []);

  // Refreshes also show a toast, so the failure is noticed even if the user wasn't looking at the list.
  const refreshCoupons = useCallback(async () => {
    if (!(await loadCoupons())) {
      showToast("Nie udało się odświeżyć kuponów");
    }
  }, [loadCoupons, showToast]);

  useEffect(() => {
    loadCoupons().finally(() => setIsLoading(false));
  }, [loadCoupons]);

  useFocusEffect(
    useCallback(() => {
      if (loadedVersion.current !== getCouponsVersion()) {
        void refreshCoupons();
      }
    }, [refreshCoupons]),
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
        void refreshCoupons();
      }
    });

    return () => subscription.remove();
  }, [refreshCoupons]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshCoupons();
    } finally {
      setRefreshing(false);
    }
  }, [refreshCoupons]);

  const filteredCoupons = useMemo(
    () =>
      coupons.filter((coupon) => {
        const matchesSearch = matchesQuery(
          [
            coupon.brandName,
            coupon.title,
            coupon.description,
            coupon.categoryLabel,
            coupon.discountLabel,
            coupon.code,
            coupon.qrCode,
          ],
          searchQuery,
        );
        if (!matchesSearch) {
          return false;
        }

        switch (filter) {
          case "ending_soon":
            return isEndingSoon(coupon);
          case "code":
            return Boolean(coupon.code);
          case "qr":
            return Boolean(coupon.qrCode);
          default:
            return true;
        }
      }),
    [coupons, searchQuery, filter],
  );

  const handleCopyCode = async (code: string) => {
    await Clipboard.setStringAsync(code);
    showToast(`Skopiowano kod ${code}`);
  };

  const handleShowQr = (coupon: Coupon) => {
    setQrCoupon(coupon);
    setQrVisible(true);
  };

  const handleDetailsPress = (coupon: Coupon) => {
    Alert.alert(
      coupon.brandName,
      `${coupon.title}\n\n${coupon.description ?? coupon.categoryLabel}`,
      [{ text: "OK" }],
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Szukaj kuponów (np. kawa, kino, KFC)"
          onFilterPress={() => {
            Alert.alert(
              "Filtry",
              "Filtrowanie zaawansowane (kategorie, uczelnie) w przygotowaniu.",
            );
          }}
        />

        <FilterChips
          options={COUPON_FILTERS}
          selected={filter}
          onSelect={setFilter}
          contentContainerStyle={styles.chips}
        />
      </View>

      <FlatList
        data={filteredCoupons}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <CouponCard
            coupon={item}
            onCopyCode={handleCopyCode}
            onShowQr={handleShowQr}
            onDetailsPress={handleDetailsPress}
          />
        )}
        ListEmptyComponent={
          error ? (
            <EmptyState
              icon="cloud-offline-outline"
              tone="danger"
              title="Nie udało się pobrać kuponów"
              message="Sprawdź połączenie z internetem i spróbuj ponownie."
              action={{ label: "Spróbuj ponownie", onPress: loadCoupons }}
            />
          ) : isLoading ? undefined : (
            <EmptyState
              icon="ticket-outline"
              title="Brak kuponów"
              message="Nie znaleziono kuponów dla wybranej frazy lub filtra. Spróbuj zmienić wyszukiwanie albo wybrać „Wszystkie”."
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

      {qrCoupon ? (
        <CouponQrModal
          coupon={qrCoupon}
          visible={qrVisible}
          onClose={() => setQrVisible(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl * 2,
    gap: spacing.lg,
  },
  header: {
    gap: spacing.md,
    paddingTop: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  chips: {
    paddingRight: spacing.lg,
  },
});

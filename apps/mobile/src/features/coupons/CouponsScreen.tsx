import * as Clipboard from "expo-clipboard";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/EmptyState";
import { FilterChips } from "@/components/FilterChips";
import { SearchBar } from "@/components/SearchBar";
import { Toast } from "@/components/Toast";
import { useProfile } from "@/features/profile/hooks/useProfile";
import { Alert } from "@/lib/alert";
import { useAuthSession, useRequireAccount } from "@/lib/auth-session";
import { matchesQuery } from "@/lib/search";
import { queryInvalidations, queryKeys } from "@/lib/query-cache";
import { commonMessages, couponsMessages } from "@/messages";
import { colors, spacing } from "@/theme";

import { CouponCard } from "./components/CouponCard";
import { CouponQrModal } from "./components/CouponQrModal";
import { couponSearchFields, matchesCouponFilter } from "./filters";
import { claimCoupon, fetchCoupons } from "./services/couponService";
import { COUPON_FILTERS, type Coupon, type CouponFilter } from "./types";

type ToastState = {
  id: number;
  message: string;
};

const EMPTY_COUPONS: Coupon[] = [];

export function CouponsScreen() {
  const { session } = useAuthSession();
  const requireAccount = useRequireAccount();
  const { profile } = useProfile();
  const userId = session?.user.id;
  const isUserVerified = Boolean(profile?.user.isVerified);
  const queryClient = useQueryClient();

  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<CouponFilter>("all");
  const [qrCoupon, setQrCoupon] = useState<Coupon | null>(null);
  const [qrVisible, setQrVisible] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const toastId = useRef(0);
  const couponsQuery = useQuery({
    queryKey: queryKeys.coupons.list(userId),
    queryFn: fetchCoupons,
    staleTime: 5 * 60 * 1000,
  });
  const {
    data: couponData,
    isPending,
    isError,
    isStale,
    refetch: refetchCoupons,
  } = couponsQuery;
  const coupons = couponData ?? EMPTY_COUPONS;
  const isLoading = isPending;
  const error = isError && !couponData;

  const showToast = useCallback((message: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message });
  }, []);

  const hideToast = useCallback(() => setToast(null), []);

  const claimMutation = useMutation({
    mutationFn: (couponId: string) => claimCoupon(couponId),
    onSuccess: async (result) => {
      queryClient.setQueryData<Coupon[]>(
        queryKeys.coupons.list(userId),
        (current) =>
          current?.map((item) =>
            item.id === result.couponId
              ? {
                  ...item,
                  isClaimedByMe: true,
                  code: result.code,
                  qrCode: result.qrCode,
                  claimedCount: result.claimedCount,
                  totalQuantity: result.totalQuantity,
                }
              : item,
          ),
      );
      showToast(couponsMessages.info.claimed);
      await queryInvalidations.couponChanged(queryClient);
    },
    onError: (err) => {
      showToast(
        err instanceof Error ? err.message : couponsMessages.errors.claimFailed,
      );
      void queryInvalidations.couponChanged(queryClient);
    },
  });

  const handleClaim = useCallback(
    (coupon: Coupon) => {
      if (claimMutation.isPending) {
        return;
      }
      if (!requireAccount()) {
        return;
      }
      claimMutation.mutate(coupon.id);
    },
    [claimMutation, requireAccount],
  );

  const refreshCoupons = useCallback(
    async (showFeedback = false) => {
      const result = await refetchCoupons();
      if (result.isError && showFeedback) {
        showToast(couponsMessages.errors.refreshFailed);
      }
    },
    [refetchCoupons, showToast],
  );

  useFocusEffect(
    useCallback(() => {
      if (isStale) {
        void refreshCoupons();
      }
    }, [isStale, refreshCoupons]),
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshCoupons(true);
    } finally {
      setRefreshing(false);
    }
  }, [refreshCoupons]);

  const filteredCoupons = useMemo(
    () =>
      coupons.filter(
        (coupon) =>
          matchesQuery(couponSearchFields(coupon), searchQuery) &&
          matchesCouponFilter(coupon, filter),
      ),
    [coupons, searchQuery, filter],
  );

  const handleCopyCode = async (code: string) => {
    await Clipboard.setStringAsync(code);
    showToast(commonMessages.info.copiedCode(code));
  };

  const handleShowQr = (coupon: Coupon) => {
    setQrCoupon(coupon);
    setQrVisible(true);
  };

  const handleDetailsPress = (coupon: Coupon) => {
    Alert.alert(
      coupon.brandName,
      `${coupon.title}\n\n${coupon.description ?? coupon.categoryLabel}`,
      [{ text: commonMessages.actions.ok }],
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
              commonMessages.dialogs.filtersTitle,
              couponsMessages.dialogs.filtersComingSoon,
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
            isUserVerified={isUserVerified}
            isClaiming={
              claimMutation.isPending && claimMutation.variables === item.id
            }
            onClaim={handleClaim}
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
              title={couponsMessages.errors.loadTitle}
              message={commonMessages.errors.checkInternet}
              action={{
                label: commonMessages.actions.retry,
                onPress: () => void refreshCoupons(),
              }}
            />
          ) : isLoading ? undefined : (
            <EmptyState
              icon="ticket-outline"
              title={couponsMessages.states.emptyTitle}
              message={couponsMessages.states.emptyMessage}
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

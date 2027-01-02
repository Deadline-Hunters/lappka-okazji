import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";

import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { PriceTag } from "@/components/PriceTag";
import { getReservedQuantity } from "@/features/coupons/couponPool";
import { Alert } from "@/lib/alert";
import { queryInvalidations, queryKeys } from "@/lib/query-cache";
import { adminMessages, commonMessages } from "@/messages";
import { colors, spacing } from "@/theme";

import {
  deleteCoupon,
  listBrands,
  listCategories,
  listCoupons,
} from "../services/adminService";
import type { AdminCoupon } from "../types";
import { CouponFormModal } from "./CouponFormModal";

type Props = {
  currentUserId: string;
  onToast: (message: string) => void;
};

function isExpired(validUntil: string | null): boolean {
  if (!validUntil) return false;
  return new Date(validUntil).getTime() <= Date.now();
}

export function CouponsSection({ currentUserId, onToast }: Props) {
  const queryClient = useQueryClient();
  const couponsQuery = useQuery({
    queryKey: queryKeys.admin.coupons.list(currentUserId),
    queryFn: listCoupons,
  });
  const brandsQuery = useQuery({
    queryKey: queryKeys.admin.brands.list(currentUserId),
    queryFn: listBrands,
  });
  const categoriesQuery = useQuery({
    queryKey: queryKeys.admin.categories.list(currentUserId),
    queryFn: listCategories,
  });
  const { refetch: refetchCoupons } = couponsQuery;
  const { refetch: refetchBrands } = brandsQuery;
  const { refetch: refetchCategories } = categoriesQuery;
  const coupons = couponsQuery.data ?? [];
  const brands = brandsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const isLoading =
    couponsQuery.isPending ||
    brandsQuery.isPending ||
    categoriesQuery.isPending;
  const error =
    (!couponsQuery.data && couponsQuery.error?.message) ||
    (!brandsQuery.data && brandsQuery.error?.message) ||
    (!categoriesQuery.data && categoriesQuery.error?.message) ||
    null;
  const [couponModalVisible, setCouponModalVisible] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<AdminCoupon | null>(null);

  const loadAll = useCallback(async () => {
    await Promise.all([refetchCoupons(), refetchBrands(), refetchCategories()]);
  }, [refetchBrands, refetchCategories, refetchCoupons]);

  const invalidateCouponData = useCallback(async () => {
    await queryInvalidations.couponChanged(queryClient);
  }, [queryClient]);

  const handleDeleteCoupon = (coupon: AdminCoupon) => {
    Alert.alert(
      adminMessages.dialogs.deleteCouponTitle,
      adminMessages.dialogs.deleteCouponMessage(coupon.title),
      [
        { text: commonMessages.actions.cancel, style: "cancel" },
        {
          text: commonMessages.actions.delete,
          style: "destructive",
          onPress: () => {
            void deleteCoupon(coupon.id)
              .then(() => {
                onToast(adminMessages.info.couponDeleted);
                return invalidateCouponData();
              })
              .catch((err) => {
                onToast(
                  err instanceof Error
                    ? err.message
                    : adminMessages.errors.deleteCouponFailed,
                );
              });
          },
        },
      ],
    );
  };

  return (
    <View style={styles.container}>
      <Button
        label="Dodaj kupon"
        icon="add"
        onPress={() => {
          setEditingCoupon(null);
          setCouponModalVisible(true);
        }}
      />

      {isLoading ? (
        <LoadingState message={adminMessages.states.loadingCoupons} />
      ) : error ? (
        <EmptyState
          card
          tone="danger"
          icon="alert-circle-outline"
          title={commonMessages.errors.loadTitle}
          message={error}
          action={{ label: commonMessages.actions.retry, onPress: loadAll }}
        />
      ) : coupons.length === 0 ? (
        <EmptyState
          card
          icon="ticket-outline"
          title={adminMessages.states.emptyCouponsTitle}
          message={adminMessages.states.emptyCouponsMessage}
        />
      ) : (
        <View style={styles.list}>
          {coupons.map((coupon) => {
            const expired = isExpired(coupon.validUntil);
            return (
              <Card key={coupon.id} style={styles.card}>
                <View style={styles.badges}>
                  <Badge label={coupon.brandName} tone="primary" />
                  <Badge
                    label={`${coupon.categoryEmoji} ${coupon.categoryLabel}`}
                    tone="muted"
                  />
                  {expired ? <Badge label="Wygasły" tone="muted" /> : null}
                </View>

                <Text style={styles.title}>{coupon.title}</Text>

                <PriceTag
                  price={coupon.price}
                  oldPrice={coupon.oldPrice}
                  discountLabel={coupon.discountLabel}
                  size="sm"
                />

                {coupon.description ? (
                  <Text style={styles.description}>{coupon.description}</Text>
                ) : null}

                <View style={styles.metaRow}>
                  <Text style={styles.metaText}>
                    {coupon.code ? `Kod: ${coupon.code}` : "Brak kodu"}
                    {coupon.qrCode ? " • QR" : ""}
                  </Text>
                  <Text style={styles.metaText}>
                    {coupon.validUntil
                      ? `Do ${coupon.validUntil.slice(0, 10)}`
                      : "Bez terminu"}
                  </Text>
                </View>

                <Text style={styles.metaText}>
                  {`Pula: ${coupon.claimedCount} / ${coupon.totalQuantity} (rezerwacja 10%: ${getReservedQuantity(coupon.totalQuantity)})`}
                </Text>

                <View style={styles.actions}>
                  <Button
                    label="Edytuj"
                    variant="secondary"
                    size="sm"
                    icon="create-outline"
                    onPress={() => {
                      setEditingCoupon(coupon);
                      setCouponModalVisible(true);
                    }}
                    style={styles.actionButton}
                  />
                  <Button
                    label="Usuń"
                    variant="surface"
                    size="sm"
                    icon="trash-outline"
                    onPress={() => handleDeleteCoupon(coupon)}
                    style={styles.actionButton}
                  />
                </View>
              </Card>
            );
          })}
        </View>
      )}

      <CouponFormModal
        visible={couponModalVisible}
        coupon={editingCoupon}
        brands={brands}
        categories={categories}
        onClose={() => setCouponModalVisible(false)}
        onSaved={(isEdit) => {
          setCouponModalVisible(false);
          onToast(
            isEdit
              ? adminMessages.info.couponUpdated
              : adminMessages.info.couponCreated,
          );
          void invalidateCouponData();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  list: {
    gap: spacing.md,
  },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.text,
  },
  description: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  metaText: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: "600",
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionButton: {
    flex: 1,
  },
});

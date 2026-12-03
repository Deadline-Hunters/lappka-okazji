import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { PriceTag } from "@/components/PriceTag";
import {
  SegmentedControl,
  type SegmentOption,
} from "@/components/SegmentedControl";
import { Alert } from "@/lib/alert";
import { colors, radius, spacing } from "@/theme";

import {
  deleteBrand,
  deleteCoupon,
  listBrands,
  listCategories,
  listCoupons,
} from "../services/adminService";
import type { AdminBrand, AdminCategoryOption, AdminCoupon } from "../types";
import { BrandFormModal } from "./BrandFormModal";
import { CouponFormModal } from "./CouponFormModal";

type SubTab = "coupons" | "brands";

const SUB_TABS: readonly SegmentOption<SubTab>[] = [
  { id: "coupons", label: "Kupony", icon: "ticket-outline" },
  { id: "brands", label: "Marki", icon: "storefront-outline" },
];

type Props = {
  refreshKey: number;
  onToast: (message: string) => void;
};

function isExpired(validUntil: string | null): boolean {
  if (!validUntil) return false;
  return new Date(validUntil).getTime() <= Date.now();
}

export function CouponsSection({ refreshKey, onToast }: Props) {
  const [subTab, setSubTab] = useState<SubTab>("coupons");
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [brands, setBrands] = useState<AdminBrand[]>([]);
  const [categories, setCategories] = useState<AdminCategoryOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [couponModalVisible, setCouponModalVisible] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<AdminCoupon | null>(null);
  const [brandModalVisible, setBrandModalVisible] = useState(false);
  const [editingBrand, setEditingBrand] = useState<AdminBrand | null>(null);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [nextCoupons, nextBrands, nextCategories] = await Promise.all([
        listCoupons(),
        listBrands(),
        listCategories(),
      ]);
      setCoupons(nextCoupons);
      setBrands(nextBrands);
      setCategories(nextCategories);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się załadować kuponów i marek.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshKey]);

  const handleDeleteCoupon = (coupon: AdminCoupon) => {
    Alert.alert(
      "Usunąć kupon?",
      `Kupon „${coupon.title}” zostanie trwale usunięty.`,
      [
        { text: "Anuluj", style: "cancel" },
        {
          text: "Usuń",
          style: "destructive",
          onPress: () => {
            void deleteCoupon(coupon.id)
              .then(() => {
                onToast("Usunięto kupon");
                return loadAll();
              })
              .catch((err) => {
                onToast(
                  err instanceof Error
                    ? err.message
                    : "Nie udało się usunąć kuponu.",
                );
              });
          },
        },
      ],
    );
  };

  const handleDeleteBrand = (brand: AdminBrand) => {
    Alert.alert("Usunąć markę?", `Marka „${brand.name}” zostanie usunięta.`, [
      { text: "Anuluj", style: "cancel" },
      {
        text: "Usuń",
        style: "destructive",
        onPress: () => {
          void deleteBrand(brand.id)
            .then(() => {
              onToast("Usunięto markę");
              return loadAll();
            })
            .catch((err) => {
              onToast(
                err instanceof Error
                  ? err.message
                  : "Nie udało się usunąć marki.",
              );
            });
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <SegmentedControl
        options={SUB_TABS}
        value={subTab}
        onChange={setSubTab}
      />

      <Button
        label={subTab === "coupons" ? "Dodaj kupon" : "Dodaj markę"}
        icon="add"
        onPress={() => {
          if (subTab === "coupons") {
            setEditingCoupon(null);
            setCouponModalVisible(true);
          } else {
            setEditingBrand(null);
            setBrandModalVisible(true);
          }
        }}
      />

      {isLoading ? (
        <LoadingState message="Ładowanie danych..." />
      ) : error ? (
        <EmptyState
          card
          tone="danger"
          icon="alert-circle-outline"
          title="Błąd ładowania"
          message={error}
          action={{ label: "Spróbuj ponownie", onPress: loadAll }}
        />
      ) : subTab === "coupons" ? (
        coupons.length === 0 ? (
          <EmptyState
            card
            icon="ticket-outline"
            title="Brak kuponów"
            message="Dodaj pierwszy kupon partnerski przyciskiem powyżej."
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
        )
      ) : brands.length === 0 ? (
        <EmptyState
          card
          icon="storefront-outline"
          title="Brak marek"
          message="Dodaj markę, aby móc przypisywać do niej kupony."
        />
      ) : (
        <View style={styles.list}>
          {brands.map((brand) => (
            <Card key={brand.id} style={styles.card}>
              <View style={styles.brandHeader}>
                <View
                  style={[
                    styles.swatch,
                    {
                      backgroundColor:
                        brand.logoBackground || colors.surfaceMuted,
                    },
                  ]}
                />
                <View style={styles.brandInfo}>
                  <Text style={styles.title}>{brand.name}</Text>
                  <Text style={styles.metaText} numberOfLines={1}>
                    {brand.logoUrl || "Brak URL logo"}
                  </Text>
                </View>
              </View>

              <View style={styles.actions}>
                <Button
                  label="Edytuj"
                  variant="secondary"
                  size="sm"
                  icon="create-outline"
                  onPress={() => {
                    setEditingBrand(brand);
                    setBrandModalVisible(true);
                  }}
                  style={styles.actionButton}
                />
                <Button
                  label="Usuń"
                  variant="surface"
                  size="sm"
                  icon="trash-outline"
                  onPress={() => handleDeleteBrand(brand)}
                  style={styles.actionButton}
                />
              </View>
            </Card>
          ))}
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
          onToast(isEdit ? "Zaktualizowano kupon" : "Dodano nowy kupon");
          void loadAll();
        }}
      />

      <BrandFormModal
        visible={brandModalVisible}
        brand={editingBrand}
        onClose={() => setBrandModalVisible(false)}
        onSaved={(isEdit) => {
          setBrandModalVisible(false);
          onToast(isEdit ? "Zaktualizowano markę" : "Dodano nową markę");
          void loadAll();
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
  brandHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  brandInfo: {
    flex: 1,
    gap: 2,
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

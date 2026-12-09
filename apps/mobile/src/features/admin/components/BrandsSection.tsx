import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { Alert } from "@/lib/alert";
import { colors, radius, spacing } from "@/theme";

import { deleteBrand, listBrands } from "../services/adminService";
import type { AdminBrand } from "../types";
import { BrandFormModal } from "./BrandFormModal";

type Props = {
  currentUserId: string;
  onToast: (message: string) => void;
};

export function BrandsSection({ currentUserId, onToast }: Props) {
  const queryClient = useQueryClient();
  const brandsQuery = useQuery({
    queryKey: ["admin", "brands", currentUserId],
    queryFn: listBrands,
  });
  const { refetch: refetchBrands } = brandsQuery;
  const brands = brandsQuery.data ?? [];
  const isLoading = brandsQuery.isPending;
  const error =
    brandsQuery.isError && !brandsQuery.data ? brandsQuery.error.message : null;
  const [brandModalVisible, setBrandModalVisible] = useState(false);
  const [editingBrand, setEditingBrand] = useState<AdminBrand | null>(null);

  const loadBrands = useCallback(async () => {
    await refetchBrands();
  }, [refetchBrands]);

  const invalidateBrandData = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "brands"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons"] }),
      queryClient.invalidateQueries({ queryKey: ["coupons"] }),
    ]);
  }, [queryClient]);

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
              return invalidateBrandData();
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
      <Button
        label="Dodaj markę"
        icon="add"
        onPress={() => {
          setEditingBrand(null);
          setBrandModalVisible(true);
        }}
      />

      {isLoading ? (
        <LoadingState message="Ładowanie marek..." />
      ) : error ? (
        <EmptyState
          card
          tone="danger"
          icon="alert-circle-outline"
          title="Błąd ładowania"
          message={error}
          action={{ label: "Spróbuj ponownie", onPress: loadBrands }}
        />
      ) : brands.length === 0 ? (
        <EmptyState
          card
          icon="storefront-outline"
          title="Brak marek"
          message="Dodaj markę, aby przypisywać do niej kupony i okazje."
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

      <BrandFormModal
        visible={brandModalVisible}
        brand={editingBrand}
        onClose={() => setBrandModalVisible(false)}
        onSaved={(isEdit) => {
          setBrandModalVisible(false);
          onToast(isEdit ? "Zaktualizowano markę" : "Dodano nową markę");
          void invalidateBrandData();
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
  title: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.text,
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

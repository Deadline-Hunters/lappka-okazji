import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { Alert } from "@/lib/alert";
import { queryInvalidations, queryKeys } from "@/lib/query-cache";
import { adminMessages, commonMessages } from "@/messages";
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
    queryKey: queryKeys.admin.brands.list(currentUserId),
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
    await queryInvalidations.brandChanged(queryClient);
  }, [queryClient]);

  const handleDeleteBrand = (brand: AdminBrand) => {
    Alert.alert(
      adminMessages.dialogs.deleteBrandTitle,
      adminMessages.dialogs.deleteBrandMessage(brand.name),
      [
        { text: commonMessages.actions.cancel, style: "cancel" },
        {
          text: commonMessages.actions.delete,
          style: "destructive",
          onPress: () => {
            void deleteBrand(brand.id)
              .then(() => {
                onToast(adminMessages.info.brandDeleted);
                return invalidateBrandData();
              })
              .catch((err) => {
                onToast(
                  err instanceof Error
                    ? err.message
                    : adminMessages.errors.deleteBrandFailed,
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
        label="Dodaj markę"
        icon="add"
        onPress={() => {
          setEditingBrand(null);
          setBrandModalVisible(true);
        }}
      />

      {isLoading ? (
        <LoadingState message={adminMessages.states.loadingBrands} />
      ) : error ? (
        <EmptyState
          card
          tone="danger"
          icon="alert-circle-outline"
          title={commonMessages.errors.loadTitle}
          message={error}
          action={{ label: commonMessages.actions.retry, onPress: loadBrands }}
        />
      ) : brands.length === 0 ? (
        <EmptyState
          card
          icon="storefront-outline"
          title={adminMessages.states.emptyBrandsTitle}
          message={adminMessages.states.emptyBrandsMessage}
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
          onToast(
            isEdit
              ? adminMessages.info.brandUpdated
              : adminMessages.info.brandCreated,
          );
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

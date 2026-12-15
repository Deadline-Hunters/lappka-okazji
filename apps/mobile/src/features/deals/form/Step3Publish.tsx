import { Image, StyleSheet, Text, View } from "react-native";

import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Checkbox } from "@/components/Checkbox";
import { Chip } from "@/components/FilterChips";
import { TextField } from "@/components/TextField";
import { formatPrice } from "@/lib/format";
import { colors, radius, spacing } from "@/theme";

import { CATEGORIES } from "../types";
import {
  getCalculatedExpirationDate,
  type DealFormData,
  type DealFormErrors,
  type ExpirationType,
} from "../validation/dealFormValidation";

type Props = {
  data: DealFormData;
  errors: DealFormErrors;
  isSubmitting: boolean;
  onChange: (updates: Partial<DealFormData>) => void;
  onSubmit: () => void;
};

const EXPIRATION_OPTIONS: readonly { id: ExpirationType; label: string }[] = [
  { id: "today", label: "Dzisiaj" },
  { id: "tomorrow", label: "Jutro" },
  { id: "custom", label: "Liczba dni" },
  { id: "none", label: "Nie dotyczy" },
];

const PRESET_DURATION_DAYS = [2, 3, 5, 7, 14, 30] as const;

function formatDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day}.${month}.${year}, ${hours}:${minutes}`;
}

export function Step3Publish({
  data,
  errors,
  isSubmitting,
  onChange,
  onSubmit,
}: Props) {
  const handleCustomDaysText = (raw: string) => {
    const digits = raw.replace(/[^0-9]/g, "").slice(0, 3);
    onChange({ expirationType: "custom", customDays: digits });
  };

  const calculatedExpiration = getCalculatedExpirationDate(
    data.expirationType,
    data.customDays,
  );

  const selectedCategory = data.category ? CATEGORIES[data.category] : null;
  const hasPrice = data.offerMode === "price" && data.price != null;
  const hasDiscount =
    data.offerMode === "discount" && data.discountPercentage != null;
  const chainBrandName = data.selectedStoreBrandName?.trim() || null;
  const showChainScope = data.selectedStoreBrandId !== null;

  const validityDisplay =
    data.expirationType === "none" || !calculatedExpiration
      ? "Nie dotyczy (do odwołania)"
      : formatDate(calculatedExpiration);

  return (
    <View style={styles.container}>
      {/* 1. Expiration date */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Czas trwania promocji *</Text>
        <Text style={styles.sectionSubtitle}>
          Określ, jak długo oferta będzie ważna (lub wybierz „Nie dotyczy” dla
          stałej promocji):
        </Text>

        <View style={styles.expirationChipsRow} accessibilityRole="radiogroup">
          {EXPIRATION_OPTIONS.map((option) => (
            <Chip
              key={option.id}
              label={option.label}
              selected={data.expirationType === option.id}
              onPress={() => onChange({ expirationType: option.id })}
            />
          ))}
        </View>

        {data.expirationType === "custom" ? (
          <View style={styles.customDateContainer}>
            <Text style={styles.customDateLabel}>
              Wybierz szybki przedział lub wpisz własną liczbę dni:
            </Text>
            <View style={styles.daysPillsRow} accessibilityRole="radiogroup">
              {PRESET_DURATION_DAYS.map((days) => (
                <Chip
                  key={days}
                  label={`${days} dni`}
                  selected={data.customDays === String(days)}
                  onPress={() =>
                    onChange({
                      expirationType: "custom",
                      customDays: String(days),
                    })
                  }
                />
              ))}
            </View>

            <TextField
              label="Własna długość promocji (w dniach)"
              placeholder="np. 10"
              keyboardType="number-pad"
              maxLength={3}
              value={data.customDays}
              onChangeText={handleCustomDaysText}
              clearable
            />
          </View>
        ) : null}

        <View style={styles.datePreviewRow}>
          <Text style={styles.datePreviewLabel}>Ważność:</Text>
          <Badge
            tone={data.expirationType === "none" ? "muted" : "accent"}
            label={validityDisplay}
          />
        </View>

        {errors.validUntil ? (
          <Text style={styles.errorText}>{errors.validUntil}</Text>
        ) : null}
      </View>

      {/* 2. Optional hint */}
      <View style={styles.section}>
        <TextField
          label="Wskazówka dla innych"
          hint="opcjonalnie"
          placeholder="np. Promocja widoczna przy kasie, tylko z kartą sklepu"
          value={data.description}
          onChangeText={(description) => onChange({ description })}
          error={errors.description}
          multiline
          numberOfLines={3}
          maxLength={1000}
        />
        <Text style={styles.helperText}>
          Dodatkowe informacje ułatwiające znalezienie i skorzystanie z okazji.
        </Text>
      </View>

      {/* 3. Chain scope */}
      {showChainScope ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Zasięg oferty</Text>
          <Text style={styles.sectionSubtitle}>
            Wybierz, czy oferta dotyczy tylko tego sklepu, czy całej sieci.
          </Text>

          <Checkbox
            checked={data.applyToAllChainStores}
            onChange={(checked) => onChange({ applyToAllChainStores: checked })}
            label="Dodaj ofertę do wszystkich sklepów w sieci"
          />
          <Text style={styles.helperText}>
            {chainBrandName
              ? `Oferta będzie dotyczyć wszystkich lokalizacji sieci ${chainBrandName}.`
              : "Oferta będzie dotyczyć wszystkich lokalizacji tej sieci."}
          </Text>

          {errors.applyToAllChainStores ? (
            <Text style={styles.errorText}>{errors.applyToAllChainStores}</Text>
          ) : null}
        </View>
      ) : null}

      {/* 4. Summary card */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Podsumowanie</Text>
        <Text style={styles.sectionSubtitle}>
          Upewnij się, że wszystkie dane są poprawne:
        </Text>

        <Card elevation="sm" bordered style={styles.summaryCard}>
          {data.imageUri ? (
            <View style={styles.summaryPhotoRow}>
              <Image
                source={{ uri: data.imageUri }}
                style={styles.summaryImage}
                resizeMode="cover"
              />
              <View style={styles.summaryPhotoInfo}>
                <Badge tone="accent" label="Zdjęcie dołączone" />
                <Text style={styles.summaryPhotoHint}>
                  Zostanie przesłane podczas publikacji okazji
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.noPhotoNotice}>
              <Badge tone="muted" label="Bez zdjęcia" />
              <Text style={styles.noPhotoText}>
                Możesz opublikować okazję bez zdjęcia
              </Text>
            </View>
          )}

          <View style={styles.summaryDivider} />

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Tytuł:</Text>
            <Text style={styles.summaryValueTitle}>{data.title || "-"}</Text>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Kategoria:</Text>
            {selectedCategory ? (
              <Badge
                tone="primary"
                label={`${selectedCategory.emoji} ${selectedCategory.label}`}
              />
            ) : (
              <Text style={styles.summaryValue}>Nie wybrano</Text>
            )}
          </View>

          {hasPrice ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Cena:</Text>
              <Text style={styles.summaryPrice}>
                {data.price === 0 ? "Gratis" : formatPrice(data.price!)}
              </Text>
            </View>
          ) : null}

          {hasDiscount ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Zniżka:</Text>
              <Badge tone="highlight" label={`-${data.discountPercentage}%`} />
            </View>
          ) : null}

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Lokalizacja:</Text>
            <View style={styles.summaryLocationBlock}>
              <Text style={styles.summaryValueBold}>
                {data.storeName.trim() || "-"}
              </Text>
              {data.storeAddress ? (
                <Text style={styles.summaryValueMuted}>
                  {data.storeAddress}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Ważność:</Text>
            <Text style={styles.summaryValue}>{validityDisplay}</Text>
          </View>

          {showChainScope ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Zasięg:</Text>
              <Text style={styles.summaryValue}>
                {data.applyToAllChainStores
                  ? chainBrandName
                    ? `Cała sieć ${chainBrandName}`
                    : "Cała sieć"
                  : "Tylko ten sklep"}
              </Text>
            </View>
          ) : null}

          {data.description.trim() ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Wskazówka:</Text>
              <Text style={styles.summaryValueHint}>
                „{data.description.trim()}”
              </Text>
            </View>
          ) : null}
        </Card>
      </View>

      {/* 5. Submit button */}
      <View style={styles.submitSection}>
        <Button
          variant="primary"
          size="lg"
          icon="checkmark-circle-outline"
          label={isSubmitting ? "Publikowanie..." : "Opublikuj okazję"}
          onPress={onSubmit}
          loading={isSubmitting}
          disabled={isSubmitting}
          style={styles.submitButton}
        />
        <Text style={styles.disclaimerText}>
          Okazja pojawi się od razu na mapie po przejściu automatycznej
          weryfikacji.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.lg,
  },
  section: {
    gap: spacing.xs,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.text,
  },
  sectionSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: spacing.xs,
  },
  expirationChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  customDateContainer: {
    padding: spacing.md,
    backgroundColor: colors.surfaceContainerLow,
    borderRadius: radius.md,
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  customDateLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.inactiveFilterText,
  },
  daysPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  datePreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  datePreviewLabel: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: "500",
  },
  summaryCard: {
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.surface,
  },
  summaryPhotoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  summaryImage: {
    width: 60,
    height: 60,
    borderRadius: radius.sm,
  },
  summaryPhotoInfo: {
    flex: 1,
    gap: 4,
  },
  summaryPhotoHint: {
    fontSize: 11,
    color: colors.textMuted,
  },
  noPhotoNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  noPhotoText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  summaryDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: spacing.xs,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  summaryLabel: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: "500",
    width: 90,
  },
  summaryValue: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    textAlign: "right",
  },
  summaryValueTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: colors.text,
    textAlign: "right",
  },
  summaryPrice: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.price,
  },
  summaryLocationBlock: {
    flex: 1,
    alignItems: "flex-end",
  },
  summaryValueBold: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.text,
    textAlign: "right",
  },
  summaryValueMuted: {
    fontSize: 12,
    color: colors.textMuted,
    textAlign: "right",
  },
  summaryValueHint: {
    flex: 1,
    fontSize: 12,
    fontStyle: "italic",
    color: colors.textMuted,
    textAlign: "right",
  },
  submitSection: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  submitButton: {
    width: "100%",
  },
  disclaimerText: {
    fontSize: 11,
    color: colors.textMuted,
    textAlign: "center",
    marginTop: 4,
  },
  errorText: {
    fontSize: 12,
    color: colors.danger,
    marginTop: spacing.xs,
  },
  helperText: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
    lineHeight: 16,
  },
});

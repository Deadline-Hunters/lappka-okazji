import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Chip } from "@/components/FilterChips";
import { IconButton } from "@/components/IconButton";
import {
  SegmentedControl,
  type SegmentOption,
} from "@/components/SegmentedControl";
import { TextField } from "@/components/TextField";
import { Alert } from "@/lib/alert";
import { colors, spacing } from "@/theme";

import { CATEGORIES, type DealCategory } from "../types";
import type {
  DealFormData,
  DealFormErrors,
  OfferValueMode,
} from "../validation/dealFormValidation";

type Props = {
  data: DealFormData;
  errors: DealFormErrors;
  onChange: (updates: Partial<DealFormData>) => void;
};

const CATEGORY_KEYS = Object.keys(CATEGORIES) as DealCategory[];

const OFFER_MODE_OPTIONS: readonly SegmentOption<OfferValueMode>[] = [
  { id: "price", label: "Cena (zł)", icon: "pricetag-outline" },
  { id: "discount", label: "Zniżka (%)", icon: "trending-down-outline" },
];

export function Step1Details({ data, errors, onChange }: Props) {
  const [isPickingImage, setIsPickingImage] = useState(false);
  const [priceInput, setPriceInput] = useState<string>(() =>
    data.price != null ? String(data.price).replace(".", ",") : "",
  );
  const [discountInput, setDiscountInput] = useState<string>(() =>
    data.discountPercentage != null ? String(data.discountPercentage) : "",
  );

  const handleOfferModeChange = (mode: OfferValueMode) => {
    if (mode === data.offerMode) return;

    if (mode === "price") {
      setDiscountInput("");
      onChange({ offerMode: "price", discountPercentage: undefined });
    } else {
      setPriceInput("");
      onChange({ offerMode: "discount", price: undefined });
    }
  };

  const handlePriceChange = (raw: string) => {
    const normalized = raw.replace(",", ".").replace(/[^0-9.]/g, "");
    const [whole = "", ...fractionParts] = normalized.split(".");
    const hasDecimal = fractionParts.length > 0;
    const fraction = fractionParts.join("").slice(0, 2);
    const canonical = hasDecimal ? `${whole}.${fraction}` : whole;
    const display = hasDecimal ? `${whole},${fraction}` : whole;

    setPriceInput(display);

    if (canonical === "" || canonical === ".") {
      onChange({ price: undefined });
      return;
    }

    const parsed = Number(canonical);
    onChange({ price: Number.isFinite(parsed) ? parsed : undefined });
  };

  const handleDiscountChange = (raw: string) => {
    const digits = raw.replace(/[^0-9]/g, "").slice(0, 2);
    setDiscountInput(digits);

    if (digits === "") {
      onChange({ discountPercentage: undefined });
      return;
    }

    const parsed = Number.parseInt(digits, 10);
    onChange({
      discountPercentage: Number.isFinite(parsed) ? parsed : undefined,
    });
  };

  const handlePickFromGallery = async () => {
    try {
      setIsPickingImage(true);
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          "Wymagany dostęp do galerii",
          "Aby wybrać zdjęcie z pamięci urządzenia, zezwól aplikacji na dostęp do zdjęć w ustawieniach systemu.",
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        onChange({ imageUri: result.assets[0].uri });
      }
    } catch {
      Alert.alert(
        "Błąd galerii",
        "Wystąpił nieoczekiwany problem podczas otwierania galerii zdjęć. Spróbuj ponownie.",
      );
    } finally {
      setIsPickingImage(false);
    }
  };

  const handleTakePhoto = async () => {
    try {
      setIsPickingImage(true);
      const permission = await ImagePicker.requestCameraPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          "Wymagany dostęp do aparatu",
          "Aby zrobić zdjęcie okazji, zezwól aplikacji na dostęp do aparatu w ustawieniach systemu.",
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        onChange({ imageUri: result.assets[0].uri });
      }
    } catch {
      Alert.alert(
        "Błąd aparatu",
        "Wystąpił problem podczas uruchamiania aparatu fotograficznego. Spróbuj ponownie.",
      );
    } finally {
      setIsPickingImage(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* 1. Deal photo */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Zdjęcie okazji (opcjonalne)</Text>
        <Text style={styles.sectionSubtitle}>
          Dobre zdjęcie zwiększa szansę na szybkie potwierdzenie przez innych
          łowców.
        </Text>

        {data.imageUri ? (
          <Card elevation="sm" bordered style={styles.previewCard}>
            <Image
              source={{ uri: data.imageUri }}
              style={styles.imagePreview}
              resizeMode="cover"
            />
            <View style={styles.previewActions}>
              <View style={styles.previewReplaceRow}>
                <Button
                  variant="surface"
                  size="sm"
                  icon="camera-outline"
                  label="Aparat"
                  onPress={handleTakePhoto}
                  disabled={isPickingImage}
                />
                <Button
                  variant="surface"
                  size="sm"
                  icon="images-outline"
                  label="Galeria"
                  onPress={handlePickFromGallery}
                  disabled={isPickingImage}
                />
              </View>
              <IconButton
                icon="trash-outline"
                variant="muted"
                size="md"
                color={colors.danger}
                accessibilityLabel="Usuń zdjęcie"
                onPress={() => onChange({ imageUri: null })}
              />
            </View>
          </Card>
        ) : (
          <Card elevation="sm" bordered style={styles.photoPickerCard}>
            <Text style={styles.photoPlaceholderText}>
              📷 Brak wybranego zdjęcia
            </Text>
            <View style={styles.photoButtonsRow}>
              <Button
                variant="tonal"
                size="md"
                icon="camera-outline"
                label="Zrób zdjęcie"
                onPress={handleTakePhoto}
                loading={isPickingImage}
                style={styles.actionBtn}
              />
              <Button
                variant="surface"
                size="md"
                icon="images-outline"
                label="Z galerii"
                onPress={handlePickFromGallery}
                disabled={isPickingImage}
                style={styles.actionBtn}
              />
            </View>
          </Card>
        )}
      </View>

      {/* 2. Title */}
      <View style={styles.section}>
        <TextField
          label="Tytuł okazji *"
          placeholder="np. Kawa 2 za 1 na wynos"
          value={data.title}
          onChangeText={(title) => onChange({ title })}
          error={errors.title}
          maxLength={120}
          clearable
        />
        <Text style={styles.helperText}>
          Krótka, konkretna nazwa produktu lub promocji (3–120 znaków).
        </Text>
      </View>

      {/* 3. Category */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Kategoria *</Text>
        <Text style={styles.sectionSubtitle}>
          Wybierz kategorię, która najlepiej pasuje do oferty:
        </Text>

        <View style={styles.categoriesGrid} accessibilityRole="radiogroup">
          {CATEGORY_KEYS.map((catKey) => {
            const cat = CATEGORIES[catKey];
            return (
              <Chip
                key={catKey}
                label={cat.label}
                emoji={cat.emoji}
                selected={data.category === catKey}
                onPress={() => onChange({ category: catKey })}
              />
            );
          })}
        </View>
        {errors.category ? (
          <Text style={styles.errorText}>{errors.category}</Text>
        ) : null}
      </View>

      {/* 4. Offer value: promotional price OR percentage discount */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Wartość promocji (opcjonalnie)</Text>
        <Text style={styles.sectionSubtitle}>
          Podaj cenę promocyjną lub wielkość rabatu procentowego:
        </Text>

        <SegmentedControl
          options={OFFER_MODE_OPTIONS}
          value={data.offerMode}
          onChange={handleOfferModeChange}
        />

        {data.offerMode === "price" ? (
          <View style={styles.valueFieldWrap}>
            <TextField
              label="Cena promocyjna (zł)"
              hint="opcjonalnie"
              placeholder="np. 9,99 lub 0 dla Gratis"
              keyboardType="decimal-pad"
              value={priceInput}
              onChangeText={handlePriceChange}
              error={errors.price}
              clearable
            />
            <Text style={styles.helperText}>
              Wpisz 0, jeśli oferta jest darmowa (Gratis). Pozostaw puste, jeśli
              cena nie jest określona (np. oferta 2+1).
            </Text>
          </View>
        ) : (
          <View style={styles.valueFieldWrap}>
            <TextField
              label="Zniżka procentowa (%)"
              hint="opcjonalnie"
              placeholder="np. 30"
              keyboardType="number-pad"
              maxLength={2}
              value={discountInput}
              onChangeText={handleDiscountChange}
              error={errors.discountPercentage}
              clearable
            />
            <Text style={styles.helperText}>
              Wpisz samą liczbę od 1 do 99 (np. 30 wyświetli etykietę -30%).
              Pozostaw puste, jeśli rabat ma inną formę (np. 2+1).
            </Text>
          </View>
        )}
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
  photoPickerCard: {
    padding: spacing.md,
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
  },
  photoPlaceholderText: {
    fontSize: 14,
    color: colors.textMuted,
    fontWeight: "500",
  },
  photoButtonsRow: {
    flexDirection: "row",
    gap: spacing.md,
    width: "100%",
  },
  actionBtn: {
    flex: 1,
  },
  previewCard: {
    overflow: "hidden",
    padding: 0,
  },
  imagePreview: {
    width: "100%",
    height: 190,
  },
  previewActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: spacing.sm,
    backgroundColor: colors.surface,
  },
  previewReplaceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  categoriesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  valueFieldWrap: {
    marginTop: spacing.xs,
    gap: spacing.xs,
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

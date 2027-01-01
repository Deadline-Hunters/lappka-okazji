import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { Button } from "@/components/Button";
import { Chip } from "@/components/FilterChips";
import { IconButton } from "@/components/IconButton";
import { TextField } from "@/components/TextField";
import { adminMessages, commonMessages } from "@/messages";
import { colors, radius, spacing } from "@/theme";

import { upsertCoupon } from "../services/adminService";
import type { AdminBrand, AdminCategoryOption, AdminCoupon } from "../types";

type ValidityMode = "none" | "7d" | "30d" | "custom";

type Props = {
  visible: boolean;
  coupon: AdminCoupon | null;
  brands: AdminBrand[];
  categories: AdminCategoryOption[];
  onClose: () => void;
  onSaved: (isEdit: boolean) => void;
};

function parseDecimal(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : Number.NaN;
}

function toEndOfDayIso(dateText: string): string | null {
  const trimmed = dateText.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T23:59:59.999Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== trimmed
  ) {
    return null;
  }
  return parsed.toISOString();
}

function addDaysIso(days: number): string {
  const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  target.setHours(23, 59, 59, 999);
  return target.toISOString();
}

export function CouponFormModal({
  visible,
  coupon,
  brands,
  categories,
  onClose,
  onSaved,
}: Props) {
  const [brandId, setBrandId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priceText, setPriceText] = useState("");
  const [oldPriceText, setOldPriceText] = useState("");
  const [discountLabel, setDiscountLabel] = useState("");
  const [code, setCode] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [totalQuantityText, setTotalQuantityText] = useState("100");
  const [validityMode, setValidityMode] = useState<ValidityMode>("30d");
  const [customDate, setCustomDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) return;

    setBrandId(coupon?.brandId ?? brands[0]?.id ?? "");
    setCategoryId(coupon?.categoryId ?? categories[0]?.id ?? "");
    setTitle(coupon?.title ?? "");
    setDescription(coupon?.description ?? "");
    setPriceText(coupon?.price != null ? String(coupon.price) : "");
    setOldPriceText(coupon?.oldPrice != null ? String(coupon.oldPrice) : "");
    setDiscountLabel(coupon?.discountLabel ?? "");
    setCode(coupon?.code ?? "");
    setQrCode(coupon?.qrCode ?? "");
    setTotalQuantityText(String(coupon?.totalQuantity ?? 100));

    if (coupon?.validUntil) {
      setValidityMode("custom");
      setCustomDate(coupon.validUntil.slice(0, 10));
    } else if (coupon) {
      setValidityMode("none");
      setCustomDate("");
    } else {
      setValidityMode("30d");
      setCustomDate("");
    }
    setError(null);
  }, [visible, coupon, brands, categories]);

  const handleSave = async () => {
    if (!brandId) {
      setError(adminMessages.validation.couponBrandRequired);
      return;
    }
    if (!categoryId) {
      setError(adminMessages.validation.couponCategoryRequired);
      return;
    }

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
      setError(adminMessages.validation.couponTitleLength);
      return;
    }

    const price = parseDecimal(priceText);
    const oldPrice = parseDecimal(oldPriceText);
    if (Number.isNaN(price) || (price != null && price < 0)) {
      setError(adminMessages.validation.couponPriceInvalid);
      return;
    }
    if (Number.isNaN(oldPrice)) {
      setError(adminMessages.validation.couponOldPriceInvalid);
      return;
    }
    if (oldPrice != null && (price == null || oldPrice <= price)) {
      setError(adminMessages.validation.couponOldPriceTooLow);
      return;
    }

    const trimmedQuantity = totalQuantityText.trim();
    const totalQuantity = /^\d+$/.test(trimmedQuantity)
      ? Number(trimmedQuantity)
      : Number.NaN;
    if (!Number.isInteger(totalQuantity) || totalQuantity < 1) {
      setError(adminMessages.validation.couponQuantityInvalid);
      return;
    }
    if (coupon && totalQuantity < coupon.claimedCount) {
      setError(
        adminMessages.validation.couponQuantityBelowClaimed(
          coupon.claimedCount,
        ),
      );
      return;
    }

    let validUntil: string | null = null;
    if (validityMode === "7d") {
      validUntil = addDaysIso(7);
    } else if (validityMode === "30d") {
      validUntil = addDaysIso(30);
    } else if (validityMode === "custom") {
      validUntil = toEndOfDayIso(customDate);
      if (!validUntil) {
        setError(adminMessages.validation.couponDateInvalid);
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      await upsertCoupon({
        id: coupon?.id,
        brandId,
        categoryId,
        title: trimmedTitle,
        description: description.trim() || null,
        price,
        oldPrice,
        discountLabel: discountLabel.trim() || null,
        validUntil,
        code: code.trim() || null,
        qrCode: qrCode.trim() || null,
        totalQuantity,
      });
      onSaved(Boolean(coupon));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : adminMessages.errors.saveCouponFailed,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable
          style={styles.dismissArea}
          onPress={submitting ? undefined : onClose}
        />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>
              {coupon ? "Edytuj kupon" : "Nowy kupon"}
            </Text>
            <IconButton
              icon="close"
              variant="muted"
              size="sm"
              accessibilityLabel="Zamknij formularz kuponu"
              onPress={onClose}
              disabled={submitting}
            />
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.body}
          >
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Marka</Text>
              {brands.length === 0 ? (
                <Text style={styles.emptyHint}>
                  {adminMessages.states.noBrandsHint}
                </Text>
              ) : (
                <View style={styles.chipsWrap}>
                  {brands.map((brand) => (
                    <Chip
                      key={brand.id}
                      label={brand.name}
                      selected={brandId === brand.id}
                      onPress={() => setBrandId(brand.id)}
                    />
                  ))}
                </View>
              )}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Kategoria</Text>
              <View style={styles.chipsWrap}>
                {categories.map((cat) => (
                  <Chip
                    key={cat.id}
                    label={cat.label}
                    emoji={cat.emoji}
                    selected={categoryId === cat.id}
                    onPress={() => setCategoryId(cat.id)}
                  />
                ))}
              </View>
            </View>

            <TextField
              label="Tytuł oferty"
              placeholder="np. 2 kawy w cenie 1"
              value={title}
              onChangeText={setTitle}
              maxLength={120}
              clearable
            />

            <TextField
              label="Opis"
              hint="opcjonalnie"
              placeholder="Szczegóły realizacji kuponu"
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={500}
              clearable
            />

            <View style={styles.row}>
              <TextField
                label="Cena (zł)"
                hint="opcjonalnie"
                placeholder="np. 9.99"
                value={priceText}
                onChangeText={setPriceText}
                keyboardType="decimal-pad"
                containerStyle={styles.halfField}
              />
              <TextField
                label="Stara cena (zł)"
                hint="opcjonalnie"
                placeholder="np. 19.99"
                value={oldPriceText}
                onChangeText={setOldPriceText}
                keyboardType="decimal-pad"
                containerStyle={styles.halfField}
              />
            </View>

            <TextField
              label="Etykieta rabatu"
              hint="opcjonalnie"
              placeholder="np. -30% lub 2 za 1"
              value={discountLabel}
              onChangeText={setDiscountLabel}
              maxLength={40}
              clearable
            />

            <View style={styles.row}>
              <TextField
                label="Kod rabatowy"
                hint="opcjonalnie"
                placeholder="np. LAPPKA20"
                value={code}
                onChangeText={setCode}
                autoCapitalize="characters"
                maxLength={64}
                containerStyle={styles.halfField}
              />
              <TextField
                label="Kod QR (treść)"
                hint="opcjonalnie"
                placeholder="Payload QR"
                value={qrCode}
                onChangeText={setQrCode}
                autoCapitalize="none"
                maxLength={255}
                containerStyle={styles.halfField}
              />
            </View>

            <TextField
              label="Pula kuponów (szt.)"
              hint="ostatnie 10% zarezerwowane dla zatwierdzonych"
              placeholder="100"
              value={totalQuantityText}
              onChangeText={setTotalQuantityText}
              keyboardType="number-pad"
              maxLength={7}
            />

            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Ważność kuponu</Text>
              <View style={styles.chipsWrap}>
                <Chip
                  label="Bez terminu"
                  selected={validityMode === "none"}
                  onPress={() => setValidityMode("none")}
                />
                <Chip
                  label="+7 dni"
                  selected={validityMode === "7d"}
                  onPress={() => setValidityMode("7d")}
                />
                <Chip
                  label="+30 dni"
                  selected={validityMode === "30d"}
                  onPress={() => setValidityMode("30d")}
                />
                <Chip
                  label="Konkretna data"
                  selected={validityMode === "custom"}
                  onPress={() => setValidityMode("custom")}
                />
              </View>
              {validityMode === "custom" ? (
                <TextField
                  label="Data ważności (RRRR-MM-DD)"
                  placeholder="2026-12-31"
                  value={customDate}
                  onChangeText={setCustomDate}
                  maxLength={10}
                />
              ) : null}
            </View>

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <View style={styles.actions}>
              <Button
                label={commonMessages.actions.cancel}
                variant="secondary"
                onPress={onClose}
                disabled={submitting}
                style={styles.actionButton}
              />
              <Button
                label="Zapisz kupon"
                onPress={handleSave}
                loading={submitting}
                style={styles.actionButton}
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: "flex-end",
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    maxHeight: "90%",
    gap: spacing.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: "800",
    color: colors.text,
  },
  body: {
    gap: spacing.md,
    paddingBottom: spacing.md,
  },
  section: {
    gap: spacing.xs,
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.text,
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  emptyHint: {
    fontSize: 13,
    color: colors.danger,
  },
  row: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  halfField: {
    flex: 1,
  },
  errorText: {
    fontSize: 13,
    color: colors.danger,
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

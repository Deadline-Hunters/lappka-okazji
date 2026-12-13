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

import { upsertBrand } from "../services/adminService";
import type { AdminBrand } from "../types";

const COLOR_PRESETS = [
  colors.neutralDark,
  colors.primary,
  colors.accent,
  colors.success,
  colors.surface,
] as const;

type Props = {
  visible: boolean;
  brand: AdminBrand | null;
  onClose: () => void;
  onSaved: (isEdit: boolean) => void;
};

export function BrandFormModal({ visible, brand, onClose, onSaved }: Props) {
  const [name, setName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [logoBackground, setLogoBackground] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setName(brand?.name ?? "");
      setLogoUrl(brand?.logoUrl ?? "");
      setLogoBackground(brand?.logoBackground ?? "");
      setError(null);
    }
  }, [visible, brand]);

  const handleSave = async () => {
    const trimmedName = name.trim();
    const trimmedLogo = logoUrl.trim();
    const trimmedBg = logoBackground.trim();

    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setError(adminMessages.validation.brandNameLength);
      return;
    }
    if (trimmedLogo && !/^https?:\/\//i.test(trimmedLogo)) {
      setError(adminMessages.validation.brandLogoUrlInvalid);
      return;
    }
    if (trimmedBg && !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmedBg)) {
      setError(adminMessages.validation.brandColorInvalid);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await upsertBrand({
        id: brand?.id,
        name: trimmedName,
        logoUrl: trimmedLogo,
        logoBackground: trimmedBg || null,
      });
      onSaved(Boolean(brand));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : adminMessages.errors.saveBrandFailed,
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
              {brand ? "Edytuj markę" : "Nowa marka"}
            </Text>
            <IconButton
              icon="close"
              variant="muted"
              size="sm"
              accessibilityLabel="Zamknij formularz marki"
              onPress={onClose}
              disabled={submitting}
            />
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.body}
          >
            <TextField
              label="Nazwa marki"
              placeholder="np. Costa Coffee"
              value={name}
              onChangeText={setName}
              maxLength={80}
              clearable
            />

            <TextField
              label="URL logo"
              hint="opcjonalnie"
              placeholder="https://..."
              value={logoUrl}
              onChangeText={setLogoUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              clearable
            />

            <View style={styles.colorBlock}>
              <Text style={styles.colorLabel}>Szybki kolor tła</Text>
              <View style={styles.colorPresets}>
                {COLOR_PRESETS.map((hex) => (
                  <Chip
                    key={hex}
                    label={hex}
                    selected={
                      logoBackground.toUpperCase() === hex.toUpperCase()
                    }
                    onPress={() => setLogoBackground(hex)}
                  />
                ))}
              </View>
            </View>

            <TextField
              label="Kolor tła (hex)"
              hint="opcjonalnie"
              placeholder="#161B2E"
              value={logoBackground}
              onChangeText={setLogoBackground}
              autoCapitalize="characters"
              maxLength={7}
              clearable
            />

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
                label="Zapisz markę"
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
    maxHeight: "88%",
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
    paddingBottom: spacing.sm,
  },
  colorBlock: {
    gap: spacing.xs,
  },
  colorLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.text,
  },
  colorPresets: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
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

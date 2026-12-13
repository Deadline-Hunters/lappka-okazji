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

type Props = {
  visible: boolean;
  title: string;
  subtitle?: string;
  placeholder: string;
  confirmLabel: string;
  presets: readonly string[];
  required?: boolean;
  submitting?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
};

export function ReasonModal({
  visible,
  title,
  subtitle,
  placeholder,
  confirmLabel,
  presets,
  required = false,
  submitting = false,
  error,
  onCancel,
  onConfirm,
}: Props) {
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setReason("");
      setValidationError(null);
    }
  }, [visible]);

  const handleConfirm = () => {
    const trimmed = reason.trim();
    if (required && !trimmed) {
      setValidationError(adminMessages.validation.reasonRequired);
      return;
    }
    setValidationError(null);
    onConfirm(trimmed);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable
          style={styles.dismissArea}
          onPress={submitting ? undefined : onCancel}
        />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <IconButton
              icon="close"
              variant="muted"
              size="sm"
              accessibilityLabel="Zamknij okno"
              onPress={onCancel}
              disabled={submitting}
            />
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.body}
          >
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

            <View style={styles.presets}>
              {presets.map((preset) => (
                <Chip
                  key={preset}
                  label={preset}
                  selected={reason.trim() === preset}
                  onPress={() => {
                    setReason(preset);
                    setValidationError(null);
                  }}
                />
              ))}
            </View>

            <TextField
              label="Powód"
              hint={required ? "wymagany" : "opcjonalnie"}
              placeholder={placeholder}
              value={reason}
              onChangeText={(text) => {
                setReason(text);
                if (validationError && text.trim()) {
                  setValidationError(null);
                }
              }}
              multiline
              maxLength={500}
              clearable
              error={validationError ?? error}
            />

            <View style={styles.actions}>
              <Button
                label={commonMessages.actions.cancel}
                variant="secondary"
                onPress={onCancel}
                disabled={submitting}
                style={styles.actionButton}
              />
              <Button
                label={confirmLabel}
                variant="dark"
                onPress={handleConfirm}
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
    maxHeight: "85%",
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
  subtitle: {
    fontSize: 14,
    color: colors.textMuted,
    lineHeight: 20,
  },
  presets: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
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

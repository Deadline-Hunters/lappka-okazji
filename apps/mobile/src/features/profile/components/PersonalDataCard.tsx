import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { TextField } from "@/components/TextField";
import { commonMessages, profileMessages } from "@/messages";
import { colors, spacing } from "@/theme";

import {
  fetchMaskedPersonalData,
  revealPersonalData,
  type PersonalData,
} from "../services/personalDataService";

// Revealed data hides itself after this time.
const REVEAL_TIMEOUT_MS = 60_000;

type Mode = "masked" | "password" | "revealed";

/**
 * "Dane osobowe" card: first name, last name and email, starred by default.
 *
 * The real values are fetched only after the user re-enters their password,
 * and are dropped again after a minute, when the screen loses focus or when
 * the app goes to the background.
 */
export function PersonalDataCard() {
  const [masked, setMasked] = useState<PersonalData | null>(null);
  const [revealed, setRevealed] = useState<PersonalData | null>(null);
  const [mode, setMode] = useState<Mode>("masked");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bumped by every hide() and submit, so a password check that is still in
  // flight when the user cancels, leaves the screen or backgrounds the app
  // cannot reveal the data after it resolves.
  const attempt = useRef(0);

  const hide = useCallback(() => {
    attempt.current += 1;
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    setRevealed(null);
    setPassword("");
    setPasswordError(null);
    setIsChecking(false);
    setMode("masked");
  }, []);

  const loadMasked = useCallback(async () => {
    try {
      setLoadError(null);
      setMasked(await fetchMaskedPersonalData());
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : profileMessages.errors.personalDataLoadFailed,
      );
    }
  }, []);

  useEffect(() => {
    loadMasked();
  }, [loadMasked]);

  // Hide the real values when the user leaves the screen...
  useFocusEffect(useCallback(() => hide, [hide]));

  // ...or the app goes to the background (also covers the app switcher preview).
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        hide();
      }
    });
    return () => subscription.remove();
  }, [hide]);

  useEffect(() => hide, [hide]);

  const submitPassword = async () => {
    if (!password || isChecking) {
      if (!password) {
        setPasswordError(profileMessages.validation.passwordRequired);
      }
      return;
    }

    const current = ++attempt.current;
    setIsChecking(true);
    setPasswordError(null);
    try {
      const result = await revealPersonalData(password);
      if (current !== attempt.current) {
        return;
      }
      if (result.status === "ok") {
        setRevealed(result.data);
        setMode("revealed");
        hideTimer.current = setTimeout(hide, REVEAL_TIMEOUT_MS);
      } else if (result.status === "invalid_password") {
        setPasswordError(profileMessages.validation.invalidPassword);
      } else {
        setPasswordError(profileMessages.errors.tooManyPasswordAttempts);
      }
    } catch (error) {
      if (current !== attempt.current) {
        return;
      }
      setPasswordError(
        error instanceof Error
          ? error.message
          : profileMessages.errors.passwordCheckFailed,
      );
    } finally {
      // The password is never kept after a check, whatever the result.
      setPassword("");
      if (current === attempt.current) {
        setIsChecking(false);
      }
    }
  };

  const shown = mode === "revealed" ? revealed : masked;

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Dane osobowe</Text>
        {mode === "revealed" ? (
          <Button
            label="Ukryj"
            size="sm"
            variant="tonal"
            icon="eye-off-outline"
            onPress={hide}
          />
        ) : mode === "masked" && masked ? (
          <Button
            label="Pokaż"
            size="sm"
            variant="tonal"
            icon="eye-outline"
            onPress={() => setMode("password")}
          />
        ) : null}
      </View>

      {loadError ? (
        <View style={styles.errorRow}>
          <Text style={styles.errorText}>{loadError}</Text>
          <Button
            label={commonMessages.actions.retry}
            size="sm"
            variant="secondary"
            onPress={loadMasked}
          />
        </View>
      ) : (
        <View style={styles.rows}>
          <DataRow label="Imię" value={shown?.firstName} />
          <DataRow label="Nazwisko" value={shown?.lastName} />
          <DataRow label="E-mail" value={shown?.email} />
        </View>
      )}

      {mode === "password" && (
        <View style={styles.passwordForm}>
          <TextField
            label="Hasło"
            hint="aby zobaczyć dane"
            icon="lock-closed-outline"
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            autoFocus
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              setPasswordError(null);
            }}
            onSubmitEditing={submitPassword}
            returnKeyType="done"
            error={passwordError}
            accessibilityLabel="Hasło do konta"
          />
          <View style={styles.formButtons}>
            <Button
              label={commonMessages.actions.cancel}
              variant="secondary"
              size="sm"
              disabled={isChecking}
              onPress={hide}
            />
            <Button
              label="Pokaż dane"
              size="sm"
              loading={isChecking}
              onPress={submitPassword}
            />
          </View>
        </View>
      )}

      {mode === "revealed" && (
        <Text style={styles.note}>
          {profileMessages.info.personalDataAutoHide}
        </Text>
      )}
    </Card>
  );
}

function DataRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text
        style={[styles.rowValue, !value && styles.rowValueEmpty]}
        numberOfLines={1}
        selectable={false}
      >
        {value ?? commonMessages.states.notProvided}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.text,
  },
  rows: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  rowLabel: {
    fontSize: 14,
    color: colors.textMuted,
  },
  rowValue: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "600",
    color: colors.text,
  },
  rowValueEmpty: {
    fontWeight: "400",
    color: colors.textMuted,
  },
  passwordForm: {
    gap: spacing.sm,
  },
  formButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  errorRow: {
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  errorText: {
    fontSize: 14,
    color: colors.danger,
  },
  note: {
    fontSize: 12,
    color: colors.textMuted,
  },
});

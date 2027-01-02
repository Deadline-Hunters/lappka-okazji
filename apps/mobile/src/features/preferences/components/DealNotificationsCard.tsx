import { useEffect, useState } from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Checkbox } from "@/components/Checkbox";
import {
  hasNotificationPermission,
  isExpoGoRuntime,
  requestNotificationPermission,
} from "@/features/notifications/services/localNotificationAdapter";
import { useProfile } from "@/features/profile/hooks/useProfile";
import { useAuthSession } from "@/lib/auth-session";
import { notificationsMessages } from "@/messages";
import { colors, spacing } from "@/theme";

type Props = {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
};

export function DealNotificationsCard({ enabled, onChange }: Props) {
  const { session } = useAuthSession();
  const { profile } = useProfile();
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [checkingPermission, setCheckingPermission] = useState(false);

  const isSignedIn = Boolean(session);
  const isVerified = Boolean(profile?.user.isVerified);
  const isNative = Platform.OS !== "web";

  useEffect(() => {
    if (!isNative || !isSignedIn) {
      return;
    }
    let mounted = true;
    const refreshPermission = () => {
      void hasNotificationPermission().then((granted) => {
        if (mounted) {
          setPermissionDenied(!granted);
        }
      });
    };

    refreshPermission();
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        refreshPermission();
      }
    });

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [isNative, isSignedIn]);

  const handleToggle = async (next: boolean) => {
    onChange(next);
    if (next && isNative) {
      setCheckingPermission(true);
      try {
        const granted = await requestNotificationPermission();
        setPermissionDenied(!granted);
      } finally {
        setCheckingPermission(false);
      }
    }
  };

  const handleRequestPermission = async () => {
    setCheckingPermission(true);
    try {
      const granted = await requestNotificationPermission({
        openSettingsIfLocked: true,
      });
      setPermissionDenied(!granted);
    } finally {
      setCheckingPermission(false);
    }
  };

  return (
    <Card style={styles.card}>
      <Text style={styles.title}>{notificationsMessages.info.cardTitle}</Text>

      {!isSignedIn ? (
        <Text style={styles.description}>
          {notificationsMessages.info.statusGuest}
        </Text>
      ) : (
        <View style={styles.body}>
          <Checkbox
            checked={enabled}
            label={notificationsMessages.info.toggleLabel}
            onChange={(next) => void handleToggle(next)}
            style={styles.checkbox}
          />

          <Text style={styles.description}>
            {isVerified
              ? notificationsMessages.info.statusEarly
              : notificationsMessages.info.statusStandard}
          </Text>

          {isNative && enabled && permissionDenied ? (
            <>
              <Text style={styles.permissionWarning} accessibilityRole="alert">
                {notificationsMessages.errors.permissionDenied}
              </Text>
              <Button
                label={notificationsMessages.info.enablePermissionButton}
                variant="secondary"
                size="sm"
                loading={checkingPermission}
                onPress={() => void handleRequestPermission()}
              />
            </>
          ) : null}

          {isNative && isExpoGoRuntime() ? (
            <Text style={styles.note}>
              {notificationsMessages.info.expoGoNote}
            </Text>
          ) : null}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.text,
  },
  body: {
    gap: spacing.sm,
  },
  checkbox: {
    minHeight: 44,
  },
  description: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
  },
  permissionWarning: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
    color: colors.danger,
  },
  note: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
    fontStyle: "italic",
  },
});

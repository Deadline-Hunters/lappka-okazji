import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import { Card } from "@/components/Card";
import { profileMessages } from "@/messages";
import { colors, radius, spacing } from "@/theme";

import type { UserProfileDto } from "../types";
import { getVerificationProgress } from "../utils/verificationProgress";

interface Props {
  user: UserProfileDto;
}

export function VerificationProgressCard({ user }: Props) {
  const progress = getVerificationProgress(user.netVotes, user.isVerified);
  const progressPercent = Math.round(progress.progressRatio * 100);

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <View
          style={[
            styles.iconCircle,
            progress.isVerified
              ? styles.iconCircleVerified
              : styles.iconCircleIdle,
          ]}
        >
          <Ionicons
            name={progress.isVerified ? "checkmark-circle" : "ribbon-outline"}
            size={20}
            color={
              progress.isVerified ? colors.textInverse : colors.primaryDark
            }
          />
        </View>
        <View style={styles.headerText}>
          <Text style={styles.title}>
            {progress.isVerified
              ? profileMessages.info.verificationTitleVerified
              : profileMessages.info.verificationTitleProgress}
          </Text>
          <Text style={styles.countText}>
            {profileMessages.info.verificationProgressCount(
              progress.formattedNetVotes,
              progress.threshold,
            )}
          </Text>
        </View>
      </View>

      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityValue={{
          min: 0,
          max: progress.threshold,
          now: Math.max(0, Math.min(progress.netVotes, progress.threshold)),
        }}
      >
        <View
          style={[
            styles.fill,
            { width: `${progressPercent}%` },
            progress.isVerified ? styles.fillVerified : null,
          ]}
        />
      </View>

      {!progress.isVerified && progress.remainingVotes > 0 ? (
        <Text style={styles.remaining}>
          {profileMessages.info.verificationRemaining(progress.remainingVotes)}
        </Text>
      ) : null}

      <Text style={styles.benefits}>
        {progress.isVerified
          ? profileMessages.info.verificationBenefits
          : profileMessages.info.verificationBenefitsLocked}
      </Text>

      {progress.isManualOverride ? (
        <Text style={styles.manualNote}>
          {profileMessages.info.verificationManualNote}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  iconCircleVerified: {
    backgroundColor: colors.primary,
  },
  iconCircleIdle: {
    backgroundColor: colors.primarySoft,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.text,
  },
  countText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.primaryDark,
  },
  track: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    overflow: "hidden",
  },
  fill: {
    height: "100%",
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  fillVerified: {
    backgroundColor: colors.primary,
  },
  remaining: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.text,
  },
  benefits: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textMuted,
  },
  manualNote: {
    fontSize: 11,
    fontStyle: "italic",
    color: colors.textMuted,
  },
});

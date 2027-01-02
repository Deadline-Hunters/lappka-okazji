import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import { Card } from "@/components/Card";
import { colors, radius, spacing } from "@/theme";

import type { ProfileStatsDto, UserProfileDto } from "../types";
import { formatMemberSince } from "../utils/formatters";
import { ProfileStats } from "./ProfileStats";

interface Props {
  user: UserProfileDto;
  stats: ProfileStatsDto;
}

export function UserProfileCard({ user, stats }: Props) {
  // The card shows the public username only. First name, last name and email
  // are personal data and are not loaded with the profile.
  const memberSince = formatMemberSince(user.createdAt);

  return (
    <Card style={styles.card}>
      {/* Decorative pastel glow at the top-left of the card */}
      <View style={styles.decorativeGlow} pointerEvents="none" />

      {/* Basic user info. No profile photo: the profile is for points and history, not a social profile. */}
      <View style={styles.userHeader}>
        <View style={styles.userInfo}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              @{user.username}
            </Text>
            {user.isVerified && (
              <View
                style={styles.verifiedBadge}
                accessibilityLabel="Użytkownik zweryfikowany"
              >
                <Ionicons
                  name="checkmark"
                  size={12}
                  color={colors.textInverse}
                />
              </View>
            )}
          </View>
          {memberSince && (
            <Text style={styles.username}>Na Łappce od {memberSince}</Text>
          )}
        </View>
      </View>

      {/* User statistics row */}
      <ProfileStats stats={stats} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 28,
    padding: spacing.lg + 2,
    overflow: "hidden",
    position: "relative",
    gap: spacing.lg,
  },
  decorativeGlow: {
    position: "absolute",
    top: -40,
    left: -40,
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: "#FDF5E6",
    opacity: 0.8,
  },
  userHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
  },
  userInfo: {
    flex: 1,
    justifyContent: "center",
    gap: 2,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  name: {
    fontSize: 20,
    fontWeight: "800",
    color: colors.text,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  verifiedBadge: {
    width: 18,
    height: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  username: {
    fontSize: 14,
    color: colors.textMuted,
    fontWeight: "500",
  },
});

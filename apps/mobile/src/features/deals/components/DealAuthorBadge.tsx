import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import { dealsMessages } from "@/messages";
import { colors, radius, spacing } from "@/theme";

type Props = {
  username?: string;
  isVerified?: boolean;
};

/**
 * Compact deal author attribution with a verified checkmark badge when the
 * author holds verified status.
 */
export function DealAuthorBadge({ username, isVerified = false }: Props) {
  const trimmed = username?.trim();
  if (!trimmed) {
    return null;
  }

  return (
    <View
      style={styles.row}
      accessibilityLabel={
        isVerified
          ? dealsMessages.info.verifiedAuthorAccessibility(trimmed)
          : dealsMessages.info.authorAccessibility(trimmed)
      }
    >
      <Text style={styles.username} numberOfLines={1}>
        @{trimmed}
      </Text>
      {isVerified ? (
        <View style={styles.checkmark}>
          <Ionicons name="checkmark" size={10} color={colors.textInverse} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    flexShrink: 1,
  },
  username: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textMuted,
    flexShrink: 1,
  },
  checkmark: {
    width: 15,
    height: 15,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
});

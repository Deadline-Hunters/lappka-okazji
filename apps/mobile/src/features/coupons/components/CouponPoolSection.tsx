import { StyleSheet, Text, View } from "react-native";

import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { couponsMessages } from "@/messages";
import { colors, spacing } from "@/theme";

import { getCouponPoolStatus } from "../couponPool";
import type { Coupon } from "../types";

type Props = {
  coupon: Coupon;
  isUserVerified: boolean;
  isClaiming: boolean;
  onClaim?: (coupon: Coupon) => void;
};

/**
 * Displays a coupon's remaining pool, reserved 10% verified-only status, and
 * claim action button.
 */
export function CouponPoolSection({
  coupon,
  isUserVerified,
  isClaiming,
  onClaim,
}: Props) {
  const totalQuantity = coupon.totalQuantity ?? 100;
  const claimedCount = coupon.claimedCount ?? 0;
  const isClaimedByMe = Boolean(coupon.isClaimedByMe);

  const pool = getCouponPoolStatus({
    totalQuantity,
    claimedCount,
    isClaimedByMe,
    isUserVerified,
  });

  return (
    <View style={styles.container}>
      <View style={styles.badgeRow}>
        {pool.phase === "claimed" ? (
          <Badge
            label={couponsMessages.info.claimedBadge}
            tone="primary"
            icon="checkmark-circle"
          />
        ) : pool.phase === "sold_out" ? (
          <Badge label={couponsMessages.info.soldOutBadge} tone="muted" />
        ) : pool.phase === "reserved_verified" ? (
          <Badge
            label={couponsMessages.info.reservedBadge}
            tone="highlight"
            icon="checkmark"
          />
        ) : null}

        {pool.phase !== "sold_out" ? (
          <Badge
            label={couponsMessages.info.remainingPool(
              pool.remainingTotal,
              totalQuantity,
            )}
            tone="muted"
          />
        ) : null}
      </View>

      {pool.phase === "reserved_verified" && !isUserVerified ? (
        <Text style={styles.hint}>{couponsMessages.info.reservedHint}</Text>
      ) : null}

      {pool.phase === "general" ? (
        <Button
          label={couponsMessages.info.claimAction}
          icon="ticket-outline"
          loading={isClaiming}
          disabled={isClaiming}
          onPress={() => onClaim?.(coupon)}
        />
      ) : pool.phase === "reserved_verified" ? (
        <Button
          label={
            isUserVerified
              ? couponsMessages.info.claimVerifiedAction
              : couponsMessages.info.reservedLockedAction
          }
          icon={
            isUserVerified ? "checkmark-circle-outline" : "lock-closed-outline"
          }
          variant={isUserVerified ? "primary" : "secondary"}
          loading={isClaiming}
          disabled={!isUserVerified || isClaiming}
          onPress={() => onClaim?.(coupon)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  hint: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
  },
});

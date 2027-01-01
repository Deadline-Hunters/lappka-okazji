import { Ionicons } from "@expo/vector-icons";
import { Image, StyleSheet, Text, View } from "react-native";

import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { PriceTag } from "@/components/PriceTag";
import { colors, radius, spacing } from "@/theme";

import { formatValidity } from "../format";
import type { Coupon } from "../types";
import { CouponPoolSection } from "./CouponPoolSection";

type Props = {
  coupon: Coupon;
  isUserVerified?: boolean;
  isClaiming?: boolean;
  onClaim?: (coupon: Coupon) => void;
  onCopyCode?: (code: string) => void;
  onShowQr?: (coupon: Coupon) => void;
  onDetailsPress?: (coupon: Coupon) => void;
};

type CodeRowProps = {
  code: string;
  onCopyCode?: (code: string) => void;
};

function CouponCodeRow({ code, onCopyCode }: CodeRowProps) {
  return (
    <View style={styles.codeRow}>
      <View style={styles.codeValue}>
        <Ionicons name="barcode-outline" size={19} color={colors.text} />
        <Text style={styles.codeText} numberOfLines={1}>
          {code}
        </Text>
      </View>
      <Button
        label="Kopiuj"
        icon="copy-outline"
        size="sm"
        onPress={() => onCopyCode?.(code)}
        accessibilityLabel="Kopiuj kod"
      />
    </View>
  );
}

export function CouponCard({
  coupon,
  isUserVerified = false,
  isClaiming = false,
  onClaim,
  onCopyCode,
  onShowQr,
  onDetailsPress,
}: Props) {
  const validityLabel = formatValidity(coupon.validUntil);
  const canRevealSecrets = Boolean(coupon.isClaimedByMe);

  return (
    <Card>
      <View style={styles.header}>
        <View
          style={[
            styles.logo,
            { backgroundColor: coupon.brandLogoBackground ?? colors.border },
          ]}
        >
          {coupon.brandLogoUrl ? (
            <Image
              source={{ uri: coupon.brandLogoUrl }}
              style={styles.logoImage}
              resizeMode="cover"
            />
          ) : (
            <Text style={styles.logoLetter}>{coupon.brandName.charAt(0)}</Text>
          )}
        </View>

        <View style={styles.headerInfo}>
          <View style={styles.brandTopRow}>
            <Text style={styles.brandName}>{coupon.brandName}</Text>
            {validityLabel ? (
              <Badge label={validityLabel} tone="muted" />
            ) : null}
          </View>

          <Text style={styles.categoryLabel}>{coupon.categoryLabel}</Text>
        </View>
      </View>

      <Text style={styles.title}>{coupon.title}</Text>

      <PriceTag
        price={coupon.price}
        oldPrice={coupon.oldPrice}
        discountLabel={coupon.discountLabel}
        size="sm"
        style={styles.priceRow}
      />

      {coupon.description ? (
        <Text style={styles.description}>{coupon.description}</Text>
      ) : null}

      <CouponPoolSection
        coupon={coupon}
        isUserVerified={isUserVerified}
        isClaiming={isClaiming}
        onClaim={onClaim}
      />

      {canRevealSecrets && coupon.code ? (
        <CouponCodeRow code={coupon.code} onCopyCode={onCopyCode} />
      ) : null}

      {canRevealSecrets && coupon.qrCode ? (
        <Button
          label="Pokaż kod QR"
          icon="qr-code-outline"
          variant="secondary"
          onPress={() => onShowQr?.(coupon)}
          style={styles.cardButton}
        />
      ) : null}

      <Button
        label="Szczegóły oferty"
        icon="information-circle-outline"
        variant="secondary"
        onPress={() => onDetailsPress?.(coupon)}
        style={styles.cardButton}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  logo: {
    width: 58,
    height: 58,
    borderRadius: radius.lg,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  logoImage: {
    width: "100%",
    height: "100%",
  },
  logoLetter: {
    fontSize: 26,
    fontWeight: "800",
    color: colors.textMuted,
  },
  headerInfo: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  brandTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 6,
  },
  brandName: {
    flexShrink: 1,
    fontSize: 18,
    fontWeight: "800",
    color: colors.text,
    letterSpacing: -0.2,
  },
  categoryLabel: {
    fontSize: 12,
    fontWeight: "500",
    color: colors.textMuted,
    lineHeight: 16,
  },
  title: {
    marginTop: spacing.md,
    fontSize: 19,
    lineHeight: 24,
    fontWeight: "800",
    color: colors.text,
    letterSpacing: -0.2,
  },
  priceRow: {
    marginTop: spacing.xs,
  },
  description: {
    marginTop: spacing.sm,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
  },
  codeRow: {
    marginTop: spacing.lg,
    minHeight: 50,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    paddingLeft: spacing.md,
    paddingRight: 5,
    paddingVertical: 5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  codeValue: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  codeText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.6,
    color: colors.text,
  },
  cardButton: {
    marginTop: spacing.md,
  },
});

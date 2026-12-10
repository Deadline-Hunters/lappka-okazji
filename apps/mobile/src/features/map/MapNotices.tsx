import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { mapMessages } from "@/messages";
import { colors, radius, spacing } from "@/theme";

import { mapShadow } from "./mapStyles";
import type { LocationStatus } from "./useUserLocation";

type MapNoticesProps = {
  error: string | null;
  onRetry: () => void;
  // Message for a filter with no results; null when there is nothing to say.
  emptyMessage: string | null;
  hasMore: boolean;
  isLoading: boolean;
  locationStatus: LocationStatus;
};

/** Floating notices over the map: load error, no results, zoom in, loading, location. */
export function MapNotices({
  error,
  onRetry,
  emptyMessage,
  hasMore,
  isLoading,
  locationStatus,
}: MapNoticesProps) {
  return (
    <View style={styles.notices}>
      {error ? (
        <Pressable
          onPress={onRetry}
          style={styles.notice}
          accessibilityRole="button"
          accessibilityLabel={mapMessages.errors.retryAccessibilityLabel}
        >
          <Text style={styles.noticeErrorText}>
            {mapMessages.errors.tapToRetry(error)}
          </Text>
        </Pressable>
      ) : emptyMessage ? (
        <View style={styles.notice} pointerEvents="none">
          <Text style={styles.noticeText}>{emptyMessage}</Text>
        </View>
      ) : null}
      {!error && hasMore ? (
        <View style={styles.notice} pointerEvents="none">
          <Text style={styles.noticeText}>{mapMessages.info.zoomIn}</Text>
        </View>
      ) : null}
      {isLoading ? (
        <View
          style={[styles.notice, styles.loadingNotice]}
          pointerEvents="none"
          accessibilityLabel={mapMessages.states.loadingDealsAccessibilityLabel}
        >
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.noticeText}>
            {mapMessages.states.loadingDeals}
          </Text>
        </View>
      ) : null}
      {locationStatus === "denied" || locationStatus === "unavailable" ? (
        <View style={styles.notice} pointerEvents="none">
          <Text style={styles.noticeText}>
            {locationStatus === "denied"
              ? mapMessages.info.locationDenied
              : mapMessages.info.locationUnavailable}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  notices: {
    flex: 1,
    gap: spacing.sm,
    pointerEvents: "box-none",
  },
  notice: {
    alignSelf: "flex-start",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    elevation: 3,
    ...mapShadow,
  },
  noticeText: {
    fontSize: 13,
    color: colors.text,
  },
  loadingNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  noticeErrorText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.danger,
  },
});

import { router } from "expo-router";
import { Image, Pressable, StyleSheet, View } from "react-native";

import type { Deal } from "@/features/deals/types";
import type { LatLng } from "@/lib/geo";
import { colors, radius, spacing } from "@/theme";

import { DealPreviewCard } from "./DealPreviewCard";
import { mapShadow } from "./mapStyles";
import type { Vote } from "./types";

type GroupPosition = {
  index: number;
  count: number;
  onPrevious: () => void;
  onNext: () => void;
};

type Props = {
  deal: Deal;
  userLocation: LatLng | null;
  vote: Vote | null;
  onVote: (vote: Vote) => void;
  onClose: () => void;
  groupPosition?: GroupPosition;
};

/**
 * Floating deal preview container anchored above the OpenStreetMap attribution
 * bar so the tile policy attribution is never obscured.
 */
export function MapDealPreview({
  deal,
  userLocation,
  vote,
  onVote,
  onClose,
  groupPosition,
}: Props) {
  const openDetails = () => {
    router.push({
      pathname: "/deals/[id]",
      params: {
        id: deal.id,
        locationId: deal.locationId,
      },
    });
  };

  return (
    <View style={styles.preview}>
      {deal.imageUrl ? (
        <Pressable
          onPress={openDetails}
          style={styles.previewImageCard}
          accessibilityRole="button"
          accessibilityLabel={`Zdjęcie okazji: ${deal.title}`}
        >
          <Image
            source={{ uri: deal.imageUrl }}
            style={styles.previewImage}
            resizeMode="cover"
          />
        </Pressable>
      ) : null}
      <DealPreviewCard
        deal={deal}
        userLocation={userLocation}
        vote={vote}
        onVote={onVote}
        onClose={onClose}
        onPress={openDetails}
        groupPosition={groupPosition}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  preview: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    gap: spacing.xs,
    // Above the OSM attribution bar - the tile policy forbids covering it.
    bottom: spacing.lg + 20,
  },
  previewImageCard: {
    height: 112,
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: colors.surfaceMuted,
    elevation: 4,
    ...mapShadow,
  },
  previewImage: {
    width: "100%",
    height: "100%",
  },
});

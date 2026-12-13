import { Ionicons } from "@expo/vector-icons";
import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image, StyleSheet, Text, View } from "react-native";

import { Badge, type BadgeTone } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips, type ChipOption } from "@/components/FilterChips";
import { LoadingState } from "@/components/LoadingState";
import { PriceTag } from "@/components/PriceTag";
import { formatTimeAgo } from "@/lib/format";
import { queryInvalidations, queryKeys } from "@/lib/query-cache";
import { adminMessages, commonMessages } from "@/messages";
import { colors, radius, spacing } from "@/theme";

import {
  listModerationDeals,
  moderateDeal,
  setUserBan,
} from "../services/adminService";
import {
  BAN_PRESETS,
  type ModerationDealItem,
  type ModerationFilter,
  type ModerationStatus,
} from "../types";
import { ReasonModal } from "./ReasonModal";

const FILTER_OPTIONS: readonly ChipOption<ModerationFilter>[] = [
  { id: "queue", label: "Do sprawdzenia", icon: "shield-checkmark-outline" },
  { id: "needs_approval", label: "Ukryte (3+)", icon: "eye-off-outline" },
  { id: "in_moderation", label: "Oflagowane", icon: "flag-outline" },
  { id: "rejected", label: "Odrzucone", icon: "close-circle-outline" },
  { id: "approved", label: "Zatwierdzone", icon: "checkmark-circle-outline" },
];

const REJECT_PRESETS = [
  "Nieaktualna oferta",
  "Duplikat",
  "Błędna cena lub lokalizacja",
  "Spam / niezgodne z regulaminem",
] as const;

const STATUS_BADGE: Record<
  ModerationStatus,
  { label: string; tone: BadgeTone }
> = {
  needs_approval: { label: "Wymaga decyzji", tone: "highlight" },
  pending: { label: "Oczekuje", tone: "highlight" },
  in_moderation: { label: "Zgłoszona", tone: "accent" },
  approved: { label: "Aktywna", tone: "primary" },
  rejected: { label: "Odrzucona", tone: "muted" },
};

type Props = {
  currentUserId: string;
  onToast: (message: string) => void;
};

export function ModerationSection({ currentUserId, onToast }: Props) {
  const [filter, setFilter] = useState<ModerationFilter>("queue");
  const [busyDealId, setBusyDealId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.admin.moderation.list(currentUserId, filter),
    queryFn: () => listModerationDeals(filter),
  });
  const { refetch: refetchDeals } = query;
  const deals = query.data ?? [];
  const isLoading = query.isPending;
  const error = query.isError && !query.data ? query.error.message : null;

  const [rejectTarget, setRejectTarget] = useState<ModerationDealItem | null>(
    null,
  );
  const [banTarget, setBanTarget] = useState<ModerationDealItem | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSubmitting, setModalSubmitting] = useState(false);

  const loadDeals = useCallback(async () => {
    await refetchDeals();
  }, [refetchDeals]);

  const handleApprove = async (deal: ModerationDealItem) => {
    setBusyDealId(deal.id);
    try {
      await moderateDeal(deal.id, "approve");
      onToast(adminMessages.info.dealApproved);
      await queryInvalidations.moderationChanged(queryClient);
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : adminMessages.errors.approveDealFallback,
      );
    } finally {
      setBusyDealId(null);
    }
  };

  const handleConfirmReject = async (reason: string) => {
    if (!rejectTarget) return;
    setModalSubmitting(true);
    setModalError(null);
    try {
      await moderateDeal(rejectTarget.id, "reject", reason);
      setRejectTarget(null);
      onToast(adminMessages.info.dealRejected);
      await queryInvalidations.moderationChanged(queryClient);
    } catch (err) {
      setModalError(
        err instanceof Error
          ? err.message
          : adminMessages.errors.rejectDealFallback,
      );
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleConfirmBanAuthor = async (reason: string) => {
    if (!banTarget?.authorId) return;
    setModalSubmitting(true);
    setModalError(null);
    try {
      await setUserBan(banTarget.authorId, true, reason);
      setBanTarget(null);
      onToast(adminMessages.info.authorBanned);
      await queryInvalidations.userBanChanged(queryClient);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : adminMessages.errors.banUserFailed,
      );
    } finally {
      setModalSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <FilterChips
        options={FILTER_OPTIONS}
        selected={filter}
        onSelect={setFilter}
      />

      {isLoading ? (
        <LoadingState message={adminMessages.states.loadingModeration} />
      ) : error ? (
        <EmptyState
          card
          tone="danger"
          icon="alert-circle-outline"
          title={adminMessages.errors.loadModerationTitle}
          message={error}
          action={{ label: commonMessages.actions.retry, onPress: loadDeals }}
        />
      ) : deals.length === 0 ? (
        <EmptyState
          card
          icon="checkmark-done-outline"
          title={adminMessages.states.emptyModerationTitle}
          message={adminMessages.states.emptyModerationMessage}
        />
      ) : (
        <View style={styles.list}>
          {deals.map((deal) => {
            const statusMeta = STATUS_BADGE[deal.moderationStatus];
            const isBusy = busyDealId === deal.id;
            const canBanAuthor =
              deal.authorId != null &&
              deal.authorId !== currentUserId &&
              !deal.authorIsBanned;

            return (
              <Card key={deal.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={styles.badges}>
                    <Badge label={statusMeta.label} tone={statusMeta.tone} />
                    <Badge
                      label={`${deal.categoryEmoji} ${deal.categoryLabel}`}
                      tone="muted"
                    />
                    {deal.reportsCount > 0 ? (
                      <Badge
                        label={`Zgłoszenia: ${deal.reportsCount}`}
                        tone="accent"
                        icon="flag"
                      />
                    ) : null}
                  </View>
                  <Text style={styles.time}>
                    {formatTimeAgo(deal.createdAt)}
                  </Text>
                </View>

                <View style={styles.contentRow}>
                  {deal.imageUrl ? (
                    <Image
                      source={{ uri: deal.imageUrl }}
                      style={styles.thumbnail}
                      accessibilityLabel={`Zdjęcie okazji ${deal.title}`}
                    />
                  ) : null}
                  <View style={styles.details}>
                    <Text style={styles.title}>{deal.title}</Text>
                    <Text style={styles.store}>
                      {deal.locationName}
                      {deal.locationAddress ? ` • ${deal.locationAddress}` : ""}
                    </Text>
                    <PriceTag
                      price={deal.price}
                      oldPrice={deal.oldPrice}
                      discountLabel={deal.discountLabel}
                      size="sm"
                    />
                  </View>
                </View>

                {deal.description ? (
                  <Text style={styles.description}>{deal.description}</Text>
                ) : null}

                <View style={styles.metaRow}>
                  <View style={styles.metaItem}>
                    <Ionicons
                      name="person-outline"
                      size={14}
                      color={colors.textMuted}
                    />
                    <Text style={styles.metaText}>
                      {deal.authorUsername
                        ? `@${deal.authorUsername}`
                        : "Autor usunięty"}
                      {deal.authorIsBanned ? " (zbanowany)" : ""}
                    </Text>
                  </View>
                  <Text style={styles.metaText}>
                    👍 {deal.confirmations} • 👎 {deal.denials}
                  </Text>
                </View>

                {deal.reportReasons.length > 0 ? (
                  <View style={styles.reasonsBox}>
                    <Text style={styles.reasonsTitle}>
                      Powody zgłoszeń użytkowników:
                    </Text>
                    {deal.reportReasons.map((reason, index) => (
                      <Text
                        key={`${deal.id}-reason-${index}`}
                        style={styles.reasonText}
                      >
                        • {reason}
                      </Text>
                    ))}
                  </View>
                ) : null}

                {deal.rejectionReason ? (
                  <View style={styles.rejectionBox}>
                    <Text style={styles.rejectionTitle}>Powód odrzucenia:</Text>
                    <Text style={styles.reasonText}>
                      {deal.rejectionReason}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.actions}>
                  {deal.moderationStatus !== "approved" ? (
                    <Button
                      label="Zatwierdź"
                      size="sm"
                      icon="checkmark"
                      loading={isBusy}
                      disabled={isBusy}
                      onPress={() => handleApprove(deal)}
                      style={styles.actionButton}
                    />
                  ) : null}
                  {deal.moderationStatus !== "rejected" ? (
                    <Button
                      label="Odrzuć"
                      variant="secondary"
                      size="sm"
                      icon="close"
                      disabled={isBusy}
                      onPress={() => {
                        setModalError(null);
                        setRejectTarget(deal);
                      }}
                      style={styles.actionButton}
                    />
                  ) : null}
                  {canBanAuthor ? (
                    <Button
                      label="Zbanuj autora"
                      variant="dark"
                      size="sm"
                      icon="ban-outline"
                      disabled={isBusy}
                      onPress={() => {
                        setModalError(null);
                        setBanTarget(deal);
                      }}
                    />
                  ) : null}
                </View>
              </Card>
            );
          })}
        </View>
      )}

      <ReasonModal
        visible={rejectTarget != null}
        title="Odrzuć okazję"
        subtitle={
          rejectTarget
            ? adminMessages.dialogs.rejectDealSubtitle(rejectTarget.title)
            : undefined
        }
        placeholder="Np. Nieaktualna promocja lub błędny sklep"
        confirmLabel="Odrzuć okazję"
        presets={REJECT_PRESETS}
        required
        submitting={modalSubmitting}
        error={modalError}
        onCancel={() => setRejectTarget(null)}
        onConfirm={handleConfirmReject}
      />

      <ReasonModal
        visible={banTarget != null}
        title="Zablokuj autora"
        subtitle={
          banTarget?.authorUsername
            ? adminMessages.dialogs.banAuthorSubtitle(banTarget.authorUsername)
            : undefined
        }
        placeholder="Np. Wielokrotne spamowanie"
        confirmLabel="Zablokuj konto"
        presets={BAN_PRESETS}
        submitting={modalSubmitting}
        error={modalError}
        onCancel={() => setBanTarget(null)}
        onConfirm={handleConfirmBanAuthor}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  list: {
    gap: spacing.md,
  },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  badges: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  time: {
    fontSize: 12,
    color: colors.textMuted,
  },
  contentRow: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "center",
  },
  thumbnail: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  details: {
    flex: 1,
    gap: spacing.xs,
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.text,
  },
  store: {
    fontSize: 13,
    color: colors.textMuted,
  },
  description: {
    fontSize: 13,
    color: colors.text,
    lineHeight: 19,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  metaText: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: "600",
  },
  reasonsBox: {
    backgroundColor: colors.locationBannerBg,
    borderWidth: 1,
    borderColor: colors.locationBannerBorder,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 2,
  },
  reasonsTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.primaryDark,
  },
  rejectionBox: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 2,
  },
  rejectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.text,
  },
  reasonText: {
    fontSize: 12,
    color: colors.text,
    lineHeight: 17,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionButton: {
    flex: 1,
  },
});

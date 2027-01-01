import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";

import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { FilterChips, type ChipOption } from "@/components/FilterChips";
import { LoadingState } from "@/components/LoadingState";
import { SearchBar } from "@/components/SearchBar";
import { queryInvalidations, queryKeys } from "@/lib/query-cache";
import { adminMessages, commonMessages } from "@/messages";
import { colors, radius, spacing } from "@/theme";

import {
  listUsers,
  setUserBan,
  setUserVerified,
} from "../services/adminService";
import { BAN_PRESETS, type AdminUserItem, type UserFilter } from "../types";
import { ReasonModal } from "./ReasonModal";

const USER_FILTERS: readonly ChipOption<UserFilter>[] = [
  { id: "all", label: "Wszyscy", icon: "people-outline" },
  { id: "banned", label: "Zbanowani", icon: "ban-outline" },
  { id: "admins", label: "Admini", icon: "shield-outline" },
  { id: "verified", label: "Zweryfikowani", icon: "checkmark-circle-outline" },
];

type Props = {
  currentUserId: string;
  onToast: (message: string) => void;
};

export function UsersSection({ currentUserId, onToast }: Props) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [filter, setFilter] = useState<UserFilter>("all");
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const usersQuery = useQuery({
    queryKey: queryKeys.admin.users.list(
      currentUserId,
      debouncedQuery.trim(),
      filter,
    ),
    queryFn: () => listUsers(debouncedQuery, filter),
  });
  const { refetch: refetchUsers } = usersQuery;
  const users = usersQuery.data ?? [];
  const isLoading = usersQuery.isPending;
  const error =
    usersQuery.isError && !usersQuery.data ? usersQuery.error.message : null;

  const [banTarget, setBanTarget] = useState<AdminUserItem | null>(null);
  const [banError, setBanError] = useState<string | null>(null);
  const [banSubmitting, setBanSubmitting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  const loadUsers = useCallback(async () => {
    await refetchUsers();
  }, [refetchUsers]);

  const handleUnban = async (user: AdminUserItem) => {
    setBusyUserId(user.id);
    try {
      await setUserBan(user.id, false);
      onToast(adminMessages.info.userUnbanned(user.username));
      await queryInvalidations.userBanChanged(queryClient);
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : adminMessages.errors.unbanAccountFallback,
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const handleConfirmBan = async (reason: string) => {
    if (!banTarget) return;
    setBanSubmitting(true);
    setBanError(null);
    try {
      await setUserBan(banTarget.id, true, reason);
      onToast(adminMessages.info.userBanned(banTarget.username));
      setBanTarget(null);
      await queryInvalidations.userBanChanged(queryClient);
    } catch (err) {
      setBanError(
        err instanceof Error
          ? err.message
          : adminMessages.errors.banAccountFallback,
      );
    } finally {
      setBanSubmitting(false);
    }
  };

  const handleToggleVerified = async (user: AdminUserItem) => {
    setBusyUserId(user.id);
    try {
      await setUserVerified(user.id, !user.isVerified);
      onToast(
        !user.isVerified
          ? adminMessages.info.userVerified(user.username)
          : adminMessages.info.userUnverified(user.username),
      );
      await queryInvalidations.userVerified(queryClient);
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : adminMessages.errors.toggleVerifiedFallback,
      );
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <View style={styles.container}>
      <SearchBar
        value={query}
        onChangeText={setQuery}
        placeholder="Szukaj po nazwie użytkownika..."
      />

      <FilterChips
        options={USER_FILTERS}
        selected={filter}
        onSelect={setFilter}
      />

      {isLoading ? (
        <LoadingState message={adminMessages.states.loadingUsers} />
      ) : error ? (
        <EmptyState
          card
          tone="danger"
          icon="alert-circle-outline"
          title={adminMessages.errors.loadUsersTitle}
          message={error}
          action={{ label: commonMessages.actions.retry, onPress: loadUsers }}
        />
      ) : users.length === 0 ? (
        <EmptyState
          card
          icon="people-outline"
          title={adminMessages.states.emptyUsersTitle}
          message={adminMessages.states.emptyUsersMessage}
        />
      ) : (
        <View style={styles.list}>
          {users.map((user) => {
            const isSelf = user.id === currentUserId;
            const isBusy = busyUserId === user.id;

            return (
              <Card key={user.id} style={styles.card}>
                <View style={styles.headerRow}>
                  <Text style={styles.username}>
                    @{user.username}
                    {isSelf ? " (Ty)" : ""}
                  </Text>
                  <View style={styles.badges}>
                    {user.isAdmin ? (
                      <Badge label="Admin" tone="primary" />
                    ) : null}
                    {user.isVerified ? (
                      <Badge
                        label="Zweryfikowany"
                        tone="highlight"
                        icon="checkmark"
                      />
                    ) : null}
                    {user.isBanned ? (
                      <Badge label="Zbanowany" tone="muted" icon="ban" />
                    ) : null}
                  </View>
                </View>

                <Text style={styles.stats}>
                  Okazje: {user.dealsCount} • Głosy netto:{" "}
                  {user.netVotes > 0 ? `+${user.netVotes}` : user.netVotes} •
                  Łappsy: {user.lappsyBalance}
                </Text>

                {user.isBanned && user.banReason ? (
                  <View style={styles.banBox}>
                    <Text style={styles.banTitle}>Powód blokady:</Text>
                    <Text style={styles.banReason}>{user.banReason}</Text>
                  </View>
                ) : null}

                {!isSelf ? (
                  <View style={styles.actions}>
                    {!user.isAdmin ? (
                      user.isBanned ? (
                        <Button
                          label="Odbanuj"
                          size="sm"
                          icon="checkmark-circle-outline"
                          loading={isBusy}
                          disabled={isBusy}
                          onPress={() => handleUnban(user)}
                          style={styles.actionButton}
                        />
                      ) : (
                        <Button
                          label="Zbanuj"
                          variant="dark"
                          size="sm"
                          icon="ban-outline"
                          disabled={isBusy}
                          onPress={() => {
                            setBanError(null);
                            setBanTarget(user);
                          }}
                          style={styles.actionButton}
                        />
                      )
                    ) : null}

                    <Button
                      label={user.isVerified ? "Cofnij weryf." : "Zweryfikuj"}
                      variant="secondary"
                      size="sm"
                      disabled={isBusy}
                      onPress={() => handleToggleVerified(user)}
                      style={styles.actionButton}
                    />
                  </View>
                ) : null}
              </Card>
            );
          })}
        </View>
      )}

      <ReasonModal
        visible={banTarget != null}
        title="Zablokuj użytkownika"
        subtitle={
          banTarget
            ? adminMessages.dialogs.banUserSubtitle(banTarget.username)
            : undefined
        }
        placeholder="Powód blokady"
        confirmLabel="Zablokuj konto"
        presets={BAN_PRESETS}
        submitting={banSubmitting}
        error={banError}
        onCancel={() => setBanTarget(null)}
        onConfirm={handleConfirmBan}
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
  headerRow: {
    gap: spacing.xs,
  },
  username: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.text,
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  stats: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: "600",
  },
  banBox: {
    backgroundColor: colors.locationBannerBg,
    borderWidth: 1,
    borderColor: colors.locationBannerBorder,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 2,
  },
  banTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.primaryDark,
  },
  banReason: {
    fontSize: 12,
    color: colors.text,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  actionButton: {
    flexGrow: 1,
  },
});

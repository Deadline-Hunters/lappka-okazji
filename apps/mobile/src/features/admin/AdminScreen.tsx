import { router, Stack } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshControl, ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EmptyState } from "@/components/EmptyState";
import { FilterChips, type ChipOption } from "@/components/FilterChips";
import { LoadingState } from "@/components/LoadingState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Toast } from "@/components/Toast";
import { profileService } from "@/features/profile/services/profileService";
import { useAuthSession } from "@/lib/auth-session";
import { queryInvalidations, queryKeys } from "@/lib/query-cache";
import { adminMessages, commonMessages } from "@/messages";
import { colors, spacing } from "@/theme";

import { BrandsSection } from "./components/BrandsSection";
import { CouponsSection } from "./components/CouponsSection";
import { ModerationSection } from "./components/ModerationSection";
import { UsersSection } from "./components/UsersSection";
import type { AdminSection } from "./types";

const ADMIN_TABS: readonly ChipOption<AdminSection>[] = [
  { id: "moderation", label: "Zgłoszenia", icon: "shield-checkmark-outline" },
  { id: "coupons", label: "Kupony", icon: "ticket-outline" },
  { id: "brands", label: "Marki", icon: "storefront-outline" },
  { id: "users", label: "Ludzie", icon: "people-outline" },
];

type ToastState = {
  id: number;
  message: string;
};

export function AdminScreen() {
  const { session } = useAuthSession();
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [section, setSection] = useState<AdminSection>("moderation");
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastIdRef = useRef(0);
  const profileQuery = useQuery({
    queryKey: queryKeys.profile(session?.user.id),
    queryFn: profileService.getProfile,
    enabled: Boolean(session),
  });
  const { refetch: refetchProfile } = profileQuery;
  const user = profileQuery.data?.user ?? null;
  const isLoading = profileQuery.isPending && Boolean(session);
  const error =
    profileQuery.isError && !profileQuery.data
      ? profileQuery.error.message
      : null;

  const showToast = useCallback((message: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message });
  }, []);

  const hideToast = useCallback(() => setToast(null), []);

  const loadProfile = useCallback(async () => {
    await refetchProfile();
  }, [refetchProfile]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([loadProfile(), queryInvalidations.admin(queryClient)]);
    } finally {
      setIsRefreshing(false);
    }
  }, [loadProfile, queryClient]);

  const hasAdminAccess = user != null && user.isAdmin && !user.isBanned;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <ScreenHeader
        title="Panel administratora"
        onBack={() => router.back()}
        style={styles.header}
      />

      {isLoading ? (
        <LoadingState message={adminMessages.states.checkingPermissions} fill />
      ) : !session ? (
        <EmptyState
          fill
          icon="lock-closed-outline"
          title={adminMessages.errors.loginRequiredTitle}
          message={adminMessages.errors.loginRequiredMessage}
          action={{
            label: commonMessages.actions.back,
            onPress: () => router.back(),
          }}
        />
      ) : error ? (
        <EmptyState
          fill
          tone="danger"
          icon="alert-circle-outline"
          title={adminMessages.errors.openPanelTitle}
          message={error}
          action={{ label: commonMessages.actions.retry, onPress: loadProfile }}
        />
      ) : !hasAdminAccess ? (
        <EmptyState
          fill
          tone="danger"
          icon="shield-outline"
          title={adminMessages.errors.accessDeniedTitle}
          message={adminMessages.errors.accessDeniedMessage}
          action={{
            label: commonMessages.actions.back,
            onPress: () => router.back(),
          }}
        />
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        >
          <FilterChips
            options={ADMIN_TABS}
            selected={section}
            onSelect={setSection}
            elevated
          />

          {section === "moderation" ? (
            <ModerationSection currentUserId={user.id} onToast={showToast} />
          ) : section === "coupons" ? (
            <CouponsSection currentUserId={user.id} onToast={showToast} />
          ) : section === "brands" ? (
            <BrandsSection currentUserId={user.id} onToast={showToast} />
          ) : (
            <UsersSection currentUserId={user.id} onToast={showToast} />
          )}
        </ScrollView>
      )}

      {toast ? (
        <Toast key={toast.id} message={toast.message} onHide={hideToast} />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: spacing.md,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xl * 3,
    gap: spacing.lg,
  },
});

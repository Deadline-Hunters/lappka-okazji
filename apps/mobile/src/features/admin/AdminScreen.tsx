import { router, Stack } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EmptyState } from "@/components/EmptyState";
import { FilterChips, type ChipOption } from "@/components/FilterChips";
import { LoadingState } from "@/components/LoadingState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Toast } from "@/components/Toast";
import { profileService } from "@/features/profile/services/profileService";
import type { UserProfileDto } from "@/features/profile/types";
import { useAuthSession } from "@/lib/auth-session";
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
  const [user, setUser] = useState<UserProfileDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<AdminSection>("moderation");
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastIdRef = useRef(0);

  const showToast = useCallback((message: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message });
  }, []);

  const hideToast = useCallback(() => setToast(null), []);

  const loadProfile = useCallback(async () => {
    if (!session) {
      setIsLoading(false);
      return;
    }

    setError(null);
    try {
      const profile = await profileService.getProfile();
      setUser(profile.user);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się załadować panelu.",
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [session]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    setRefreshKey((prev) => prev + 1);
    void loadProfile();
  }, [loadProfile]);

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
        <LoadingState message="Sprawdzanie uprawnień..." fill />
      ) : !session ? (
        <EmptyState
          fill
          icon="lock-closed-outline"
          title="Wymagane logowanie"
          message="Zaloguj się na konto administratora."
          action={{ label: "Wróć", onPress: () => router.back() }}
        />
      ) : error ? (
        <EmptyState
          fill
          tone="danger"
          icon="alert-circle-outline"
          title="Nie udało się otworzyć panelu"
          message={error}
          action={{ label: "Spróbuj ponownie", onPress: loadProfile }}
        />
      ) : !hasAdminAccess ? (
        <EmptyState
          fill
          tone="danger"
          icon="shield-outline"
          title="Brak dostępu"
          message="Ten ekran jest dostępny wyłącznie dla aktywnych kont administratorów."
          action={{ label: "Wróć", onPress: () => router.back() }}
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
            <ModerationSection
              currentUserId={user.id}
              refreshKey={refreshKey}
              onToast={showToast}
            />
          ) : section === "coupons" ? (
            <CouponsSection refreshKey={refreshKey} onToast={showToast} />
          ) : section === "brands" ? (
            <BrandsSection refreshKey={refreshKey} onToast={showToast} />
          ) : (
            <UsersSection
              currentUserId={user.id}
              refreshKey={refreshKey}
              onToast={showToast}
            />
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

import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text } from "react-native";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { useAuthSession } from "@/lib/auth-session";
import { colors, spacing } from "@/theme";

import { LogoutButton } from "./components/LogoutButton";
import { MySubmissionsList } from "./components/MySubmissionsList";
import { PersonalDataCard } from "./components/PersonalDataCard";
import { UserProfileCard } from "./components/UserProfileCard";
import { useProfile } from "./hooks/useProfile";

function UserProfile() {
  const { profile, isLoading, error, refetch } = useProfile();
  // Bumped by pull-to-refresh so "Moje zgłoszenia" reloads with the profile.
  const [submissionsRefreshKey, setSubmissionsRefreshKey] = useState(0);
  const refreshAll = useCallback(() => {
    setSubmissionsRefreshKey((key) => key + 1);
    refetch();
  }, [refetch]);
  const submissionsCount = profile?.stats.submissionsCount;
  const sectionTitle =
    submissionsCount != null
      ? `Moje zgłoszenia (${submissionsCount})`
      : "Moje zgłoszenia";

  if (isLoading && !profile) {
    return <LoadingState message="Ładowanie profilu..." fill />;
  }

  if (error && !profile) {
    return (
      <EmptyState
        icon="alert-circle-outline"
        tone="danger"
        title="Nie udało się załadować profilu"
        message={error.message}
        action={{ label: "Spróbuj ponownie", onPress: refetch }}
        fill
      />
    );
  }

  if (!profile) {
    return null;
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl
          refreshing={isLoading}
          onRefresh={refreshAll}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
    >
      {/* User profile card with details and statistics */}
      <UserProfileCard user={profile.user} stats={profile.stats} />

      {/* First name, last name and email, starred until the password is entered */}
      <PersonalDataCard />

      <Text style={styles.sectionTitle}>{sectionTitle}</Text>
      <MySubmissionsList refreshKey={submissionsRefreshKey} />

      {/* Sign out button */}
      <LogoutButton />
    </ScrollView>
  );
}

export function ProfileScreen() {
  const { session, openAuth } = useAuthSession();

  if (session) {
    return <UserProfile />;
  }

  const openProfileAuth = (mode: "login" | "register") => {
    openAuth("/profile", mode);
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.contentContainer}
    >
      <EmptyState
        card
        icon="person-outline"
        title="Przeglądasz jako gość"
        message="Konto jest potrzebne, aby dodawać i potwierdzać okazje oraz zbierać Łappsy."
      />
      <Button label="Zaloguj się" onPress={() => openProfileAuth("login")} />
      <Button
        label="Załóż konto"
        variant="secondary"
        onPress={() => openProfileAuth("register")}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentContainer: {
    padding: spacing.lg,
    paddingBottom: spacing.xl * 3,
    gap: spacing.lg,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.text,
  },
});

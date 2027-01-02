import { router } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text } from "react-native";

import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { useAuthSession } from "@/lib/auth-session";
import { commonMessages, profileMessages } from "@/messages";
import { colors, spacing } from "@/theme";

import { LogoutButton } from "./components/LogoutButton";
import { MySubmissionsList } from "./components/MySubmissionsList";
import { PersonalDataCard } from "./components/PersonalDataCard";
import { UserProfileCard } from "./components/UserProfileCard";
import { VerificationProgressCard } from "./components/VerificationProgressCard";
import { useProfile } from "./hooks/useProfile";

function UserProfile() {
  const { profile, isLoading, error, refetch } = useProfile();
  // Bumped by pull-to-refresh so "Moje zgłoszenia" reloads with the profile.
  const [submissionsRefreshKey, setSubmissionsRefreshKey] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshAll = useCallback(async () => {
    setIsRefreshing(true);
    setSubmissionsRefreshKey((key) => key + 1);
    try {
      await refetch();
    } finally {
      setIsRefreshing(false);
    }
  }, [refetch]);
  const submissionsCount = profile?.stats.submissionsCount;
  const sectionTitle =
    submissionsCount != null
      ? `Moje zgłoszenia (${submissionsCount})`
      : "Moje zgłoszenia";

  if (isLoading && !profile) {
    return (
      <LoadingState message={profileMessages.states.loadingProfile} fill />
    );
  }

  if (error && !profile) {
    return (
      <EmptyState
        icon="alert-circle-outline"
        tone="danger"
        title={profileMessages.errors.loadTitle}
        message={error.message}
        action={{ label: commonMessages.actions.retry, onPress: refetch }}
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
          refreshing={isRefreshing}
          onRefresh={refreshAll}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
    >
      {/* User profile card with details and statistics */}
      <UserProfileCard user={profile.user} stats={profile.stats} />

      <VerificationProgressCard user={profile.user} />

      {profile.user.isBanned ? (
        <EmptyState
          card
          tone="danger"
          icon="ban-outline"
          title={profileMessages.info.accountBannedTitle}
          message={
            profile.user.banReason
              ? profileMessages.info.accountBannedWithReason(
                  profile.user.banReason,
                )
              : profileMessages.info.accountBannedDefault
          }
        />
      ) : null}

      {!profile.user.isBanned && profile.user.isAdmin ? (
        <Card style={styles.adminCard}>
          <Text style={styles.adminTitle}>Panel administratora</Text>
          <Text style={styles.adminSubtitle}>
            Moderuj zgłoszenia okazji, zarządzaj kuponami, markami i
            użytkownikami.
          </Text>
          <Button
            label="Otwórz panel admina"
            icon="shield-checkmark-outline"
            variant="dark"
            onPress={() => router.push("/admin")}
          />
        </Card>
      ) : null}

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
        title={profileMessages.states.guestTitle}
        message={profileMessages.states.guestMessage}
      />
      <Button
        label={commonMessages.actions.signIn}
        onPress={() => openProfileAuth("login")}
      />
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
  adminCard: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  adminTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.text,
  },
  adminSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 19,
  },
});

import { StyleSheet, View } from "react-native";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { spacing } from "@/theme";

import { useMySubmissions } from "../hooks/useMySubmissions";
import { SubmissionCard } from "./SubmissionCard";

interface Props {
  // Bump it to refetch the loaded history pages (e.g. pull-to-refresh).
  refreshKey?: number;
}

/**
 * "Moje zgłoszenia": the user's own submissions in every status, newest
 * first. Loads and pages its own data, 10 submissions at a time, with
 * "Pokaż więcej" for older ones.
 */
export function MySubmissionsList({ refreshKey = 0 }: Props) {
  const {
    submissions,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMoreError,
    refresh,
    loadMore,
  } = useMySubmissions(refreshKey);

  if (isLoading && submissions.length === 0) {
    return <LoadingState message="Ładowanie Twoich zgłoszeń..." />;
  }

  if (error) {
    return (
      <EmptyState
        card
        icon="alert-circle-outline"
        tone="danger"
        title="Nie udało się pobrać zgłoszeń"
        message={error.message}
        action={{ label: "Spróbuj ponownie", onPress: refresh }}
      />
    );
  }

  if (submissions.length === 0) {
    return (
      <EmptyState
        card
        icon="pricetag-outline"
        title="Brak zgłoszeń"
        message="Nie dodałeś jeszcze żadnych okazji. Znalazłeś dobrą promocję w okolicy? Podziel się nią z innymi użytkownikami!"
      />
    );
  }

  return (
    <View style={styles.listContainer}>
      {submissions.map((submission) => (
        <SubmissionCard key={submission.id} submission={submission} />
      ))}

      {loadMoreError ? (
        <EmptyState
          card
          icon="alert-circle-outline"
          tone="danger"
          title="Nie udało się pobrać starszych zgłoszeń"
          message={loadMoreError.message}
          action={{ label: "Spróbuj ponownie", onPress: loadMore }}
        />
      ) : hasMore ? (
        <Button
          label="Pokaż więcej"
          variant="secondary"
          icon="chevron-down-outline"
          loading={isLoadingMore}
          onPress={loadMore}
          style={styles.loadMore}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  listContainer: {
    width: "100%",
  },
  loadMore: {
    marginTop: spacing.sm,
  },
});

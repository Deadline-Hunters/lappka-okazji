import { StyleSheet, View } from "react-native";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { commonMessages, profileMessages } from "@/messages";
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
    return <LoadingState message={profileMessages.states.loadingSubmissions} />;
  }

  if (error) {
    return (
      <EmptyState
        card
        icon="alert-circle-outline"
        tone="danger"
        title={profileMessages.errors.submissionsLoadTitle}
        message={error.message}
        action={{ label: commonMessages.actions.retry, onPress: refresh }}
      />
    );
  }

  if (submissions.length === 0) {
    return (
      <EmptyState
        card
        icon="pricetag-outline"
        title={profileMessages.states.emptySubmissionsTitle}
        message={profileMessages.states.emptySubmissionsMessage}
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
          title={profileMessages.errors.submissionsLoadMoreTitle}
          message={loadMoreError.message}
          action={{ label: commonMessages.actions.retry, onPress: loadMore }}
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

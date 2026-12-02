import { useCallback, useEffect, useRef, useState } from "react";

import { profileService } from "../services/profileService";
import type { MySubmissionDto } from "../types";

export interface UseMySubmissionsResult {
  submissions: MySubmissionDto[];
  // First page is loading and nothing is shown yet.
  isLoading: boolean;
  // An older page is loading below the list.
  isLoadingMore: boolean;
  hasMore: boolean;
  // Error of the first page. The list shows it instead of the items.
  error: Error | null;
  // Error of an older page. The loaded items stay on screen.
  loadMoreError: Error | null;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
}

const LOAD_ERROR = "Nie udało się pobrać zgłoszeń.";

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(LOAD_ERROR);
}

/**
 * The signed-in user's submission history, loaded one page at a time.
 *
 * `refresh` starts again from the newest page. A page that resolves after a
 * newer refresh started is ignored, so pages of an old list never mix into a
 * new one. A change of `refreshKey` (e.g. pull-to-refresh on the profile)
 * also starts again from the newest page.
 */
export function useMySubmissions(refreshKey = 0): UseMySubmissionsResult {
  const [submissions, setSubmissions] = useState<MySubmissionDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<Error | null>(null);
  // Bumped by every refresh. Responses of an older generation are dropped.
  const generation = useRef(0);
  const loadingMore = useRef(false);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    loadingMore.current = false;
    setIsLoading(true);
    setIsLoadingMore(false);
    setError(null);
    setLoadMoreError(null);
    try {
      const page = await profileService.getSubmissionsPage(0);
      if (current !== generation.current) return;
      setSubmissions(page.items);
      setHasMore(page.hasMore);
    } catch (err) {
      if (current !== generation.current) return;
      setError(toError(err));
    } finally {
      if (current === generation.current) setIsLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore.current || !hasMore) return;
    const current = generation.current;
    loadingMore.current = true;
    setIsLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await profileService.getSubmissionsPage(submissions.length);
      if (current !== generation.current) return;
      // A deal added since the first page shifts the offsets by one, so skip
      // anything already on the list.
      setSubmissions((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setHasMore(page.hasMore);
    } catch (err) {
      if (current !== generation.current) return;
      setLoadMoreError(toError(err));
    } finally {
      if (current === generation.current) {
        loadingMore.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [hasMore, submissions.length]);

  useEffect(() => {
    refresh();
  }, [refresh, refreshKey]);

  return {
    submissions,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMoreError,
    refresh,
    loadMore,
  };
}

import { useCallback, useEffect } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";

import { useAuthSession } from "@/lib/auth-session";
import { queryKeys } from "@/lib/query-cache";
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

/**
 * The signed-in user's submission history, loaded one page at a time.
 *
 * `refresh` resets the infinite query to the newest page. The query key is
 * scoped to the signed-in user, and `refreshKey` supports profile-wide refresh.
 */
export function useMySubmissions(refreshKey = 0): UseMySubmissionsResult {
  const userId = useAuthSession().session?.user.id;
  const queryClient = useQueryClient();
  const queryKey = queryKeys.submissions(userId);
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => profileService.getSubmissionsPage(pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.hasMore
        ? pages.reduce((offset, page) => offset + page.items.length, 0)
        : undefined,
    enabled: Boolean(userId),
  });
  const {
    data,
    error: queryError,
    isPending,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
  } = query;

  const refresh = useCallback(async () => {
    await queryClient.resetQueries({
      queryKey: queryKeys.submissions(userId),
      exact: true,
    });
  }, [queryClient, userId]);

  const loadMore = useCallback(async () => {
    if (hasNextPage) {
      await fetchNextPage();
    }
  }, [fetchNextPage, hasNextPage]);

  useEffect(() => {
    if (refreshKey > 0) {
      void refresh();
    }
  }, [refresh, refreshKey]);

  const submissions = data?.pages.flatMap((page) => page.items) ?? [];
  const error = query.isError && !data ? queryError : null;

  return {
    submissions,
    isLoading: isPending && Boolean(userId),
    isLoadingMore: isFetchingNextPage,
    hasMore: hasNextPage ?? false,
    error,
    loadMoreError: isFetchNextPageError ? queryError : null,
    refresh,
    loadMore,
  };
}

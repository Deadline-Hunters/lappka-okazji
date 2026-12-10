import { useCallback, useEffect, useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { useAuthSession } from "@/lib/auth-session";
import { queryKeys } from "@/lib/query-cache";
import { profileService } from "../services/profileService";
import type { MySubmissionDto } from "../types";

export interface UseMySubmissionsResult {
  submissions: MySubmissionDto[];
  // First page is loading and nothing is shown yet.
  isLoading: boolean;
  // Any page is being fetched (initial load, refresh or load more).
  isFetching: boolean;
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
 * `refresh` refetches the loaded pages without clearing them, so the list
 * stays on screen. The query key is scoped to the signed-in user, and
 * `refreshKey` supports profile-wide refresh.
 */
export function useMySubmissions(refreshKey = 0): UseMySubmissionsResult {
  const userId = useAuthSession().session?.user.id;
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
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = query;

  const refresh = useCallback(async () => {
    await refetch();
  }, [refetch]);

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

  // The API is offset-based, so a submission inserted between page loads
  // shifts the offsets and can appear in two pages. Keep the first occurrence.
  const submissions = useMemo(() => {
    const items = data?.pages.flatMap((page) => page.items) ?? [];
    return Array.from(new Map(items.map((item) => [item.id, item])).values());
  }, [data]);
  const error = query.isError && !data ? queryError : null;

  return {
    submissions,
    isLoading: isPending && Boolean(userId),
    isFetching,
    isLoadingMore: isFetchingNextPage,
    hasMore: hasNextPage ?? false,
    error,
    loadMoreError: isFetchNextPageError ? queryError : null,
    refresh,
    loadMore,
  };
}

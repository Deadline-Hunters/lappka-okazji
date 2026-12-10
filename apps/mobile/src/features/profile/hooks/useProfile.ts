import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";

import { useAuthSession } from "@/lib/auth-session";
import { queryKeys } from "@/lib/query-cache";
import { profileService } from "../services/profileService";
import type { ProfileDto } from "../types";

export interface UseProfileResult {
  profile: ProfileDto | null;
  isLoading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

/**
 * Hook for managing user profile state, loading status, and errors.
 */
export function useProfile(): UseProfileResult {
  const userId = useAuthSession().session?.user.id;
  const query = useQuery({
    queryKey: queryKeys.profile(userId),
    queryFn: profileService.getProfile,
    enabled: Boolean(userId),
  });
  const { refetch: refetchProfile } = query;
  const refetch = useCallback(async () => {
    await refetchProfile();
  }, [refetchProfile]);

  return {
    profile: query.data ?? null,
    isLoading: query.isPending && Boolean(userId),
    error: query.error ?? null,
    refetch,
  };
}

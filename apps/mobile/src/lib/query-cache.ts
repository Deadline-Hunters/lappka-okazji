import type { QueryClient } from "@tanstack/react-query";

export const queryKeys = {
  profile: (userId: string | undefined) => ["profile", userId] as const,
  submissions: (userId: string | undefined) => ["submissions", userId] as const,
  coupons: {
    all: ["coupons"] as const,
    list: (userId: string | undefined) =>
      ["coupons", userId ?? "guest"] as const,
  },
  admin: {
    all: ["admin"] as const,
    brands: {
      all: ["admin", "brands"] as const,
      list: (userId: string) => ["admin", "brands", userId] as const,
    },
    coupons: {
      all: ["admin", "coupons"] as const,
      list: (userId: string) => ["admin", "coupons", userId] as const,
    },
    categories: {
      list: (userId: string) => ["admin", "categories", userId] as const,
    },
    moderation: {
      all: ["admin", "moderation"] as const,
      list: (userId: string, filter: string) =>
        ["admin", "moderation", userId, filter] as const,
    },
    users: {
      all: ["admin", "users"] as const,
      list: (userId: string, search: string, filter: string) =>
        ["admin", "users", userId, search, filter] as const,
    },
  },
} as const;

export const queryInvalidations = {
  admin: (queryClient: QueryClient) =>
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.all }),
  brandChanged: (queryClient: QueryClient) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.brands.all,
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.coupons.all,
      }),
      queryClient.invalidateQueries({ queryKey: queryKeys.coupons.all }),
    ]),
  couponChanged: (queryClient: QueryClient) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.coupons.all,
      }),
      queryClient.invalidateQueries({ queryKey: queryKeys.coupons.all }),
    ]),
  moderationChanged: (queryClient: QueryClient) =>
    queryClient.invalidateQueries({
      queryKey: queryKeys.admin.moderation.all,
    }),
  userBanChanged: (queryClient: QueryClient) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.users.all }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.moderation.all,
      }),
    ]),
  userVerified: (queryClient: QueryClient) =>
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.users.all }),
  dealSubmitted: (queryClient: QueryClient, userId: string) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.profile(userId),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.submissions(userId),
      }),
    ]),
};

export function clearQueryCache(queryClient: QueryClient): void {
  queryClient.clear();
}

import type { DealCategory } from "@/features/deals/types";

import type { UserPreferencesDto } from "../types";

export type RemotePreferencesRow = {
  favorite_categories: string[];
  notifications_enabled: boolean;
};

export type RemotePreferencesClient = {
  fetch: (userId: string) => Promise<{
    data: RemotePreferencesRow | null;
    error: { message?: string } | null;
  }>;
  upsert: (
    categories: DealCategory[],
    notificationsEnabled: boolean,
  ) => Promise<{
    error: { message?: string } | null;
  }>;
};

function sanitizeCategories(
  raw: readonly string[],
  validCategories: ReadonlySet<string>,
): DealCategory[] {
  const result: DealCategory[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (validCategories.has(item) && !seen.has(item)) {
      seen.add(item);
      result.push(item as DealCategory);
    }
  }
  return result;
}

/**
 * Synchronizes local preferences with `public.user_preferences` when signed in.
 * If the account has no remote row yet and the guest picked favorite categories
 * locally, those local preferences are migrated up to Supabase automatically.
 */
export async function syncPreferencesOnLoad(params: {
  userId: string | undefined;
  local: UserPreferencesDto;
  validCategories: ReadonlySet<string>;
  remote: RemotePreferencesClient;
}): Promise<{ preferences: UserPreferencesDto; shouldPersistLocal: boolean }> {
  const { userId, local, validCategories, remote } = params;

  if (!userId) {
    return { preferences: local, shouldPersistLocal: false };
  }

  const { data, error } = await remote.fetch(userId);
  if (error) {
    console.error("[remotePreferencesSync] Failed to load:", error.message);
    return { preferences: local, shouldPersistLocal: false };
  }

  if (!data) {
    if (local.favoriteCategories.length > 0 || !local.notificationsEnabled) {
      const { error: upsertError } = await remote.upsert(
        local.favoriteCategories,
        local.notificationsEnabled,
      );
      if (upsertError) {
        console.error(
          "[remotePreferencesSync] Failed to migrate local preferences:",
          upsertError.message,
        );
      }
    }
    return { preferences: local, shouldPersistLocal: false };
  }

  return {
    preferences: {
      favoriteCategories: sanitizeCategories(
        data.favorite_categories ?? [],
        validCategories,
      ),
      notificationsEnabled: data.notifications_enabled ?? true,
    },
    shouldPersistLocal: true,
  };
}

export async function pushPreferencesToRemote(params: {
  userId: string | undefined;
  preferences: UserPreferencesDto;
  remote: RemotePreferencesClient;
}): Promise<void> {
  const { userId, preferences, remote } = params;
  if (!userId) {
    return;
  }

  const { error } = await remote.upsert(
    preferences.favoriteCategories,
    preferences.notificationsEnabled,
  );
  if (error) {
    throw new Error(error.message ?? "Failed to sync preferences");
  }
}

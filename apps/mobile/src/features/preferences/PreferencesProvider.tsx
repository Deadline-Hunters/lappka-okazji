import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useAuthSession } from "@/lib/auth-session";
import { supabase } from "@/lib/supabase";
import { preferencesMessages } from "@/messages";

import { preferencesService } from "./services/preferencesService";
import {
  pushPreferencesToRemote,
  syncPreferencesOnLoad,
  type RemotePreferencesClient,
} from "./services/remotePreferencesSync";
import { PREFERENCE_CATEGORY_IDS, type UserPreferencesDto } from "./types";

type PreferencesContextValue = {
  preferences: UserPreferencesDto | null;
  isLoading: boolean;
  loadError: Error | null;
  saveFailed: boolean;
  // Applies the change at once and saves it in the background.
  update: (change: (current: UserPreferencesDto) => UserPreferencesDto) => void;
  reload: () => Promise<void>;
  retrySave: () => void;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);
const VALID_CATEGORY_SET = new Set<string>(PREFERENCE_CATEGORY_IDS);

const remotePreferencesClient: RemotePreferencesClient = {
  fetch: async (userId) =>
    supabase
      .from("user_preferences")
      .select("favorite_categories, notifications_enabled")
      .eq("user_id", userId)
      .maybeSingle(),
  upsert: async (categories, notificationsEnabled) => {
    const { error } = await supabase.rpc("upsert_my_preferences", {
      p_favorite_categories: categories,
      p_notifications_enabled: notificationsEnabled,
    });
    return { error };
  },
};

/**
 * Shared preferences state, synced with Supabase `user_preferences` for
 * signed-in accounts while keeping `LocalPreferencesService` for guests and
 * offline fallback.
 */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const userId = useAuthSession().session?.user.id;
  const [preferences, setPreferences] = useState<UserPreferencesDto | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  // Latest value, so quick successive changes build on each other.
  const latest = useRef<UserPreferencesDto | null>(null);
  // Bumped on every local change; lets stale loads and stale save results be ignored.
  const changeId = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (isMountedRef.current) {
      setIsLoading(true);
      setLoadError(null);
    }
    const startedAt = changeId.current;
    try {
      // Read only after queued writes landed, so the load sees the newest data.
      await preferencesService.waitForPendingWrites();
      const local = await preferencesService.getPreferences();
      const synced = await syncPreferencesOnLoad({
        userId,
        local,
        validCategories: VALID_CATEGORY_SET,
        remote: remotePreferencesClient,
      });

      // The user changed something while loading: keep their newer value and do
      // not overwrite AsyncStorage with stale server data.
      if (changeId.current === startedAt) {
        if (synced.shouldPersistLocal) {
          await preferencesService.savePreferences(synced.preferences);
        }
        if (changeId.current === startedAt && isMountedRef.current) {
          latest.current = synced.preferences;
          setPreferences(synced.preferences);
        }
      }
    } catch (error) {
      if (isMountedRef.current) {
        setLoadError(
          error instanceof Error
            ? error
            : new Error(preferencesMessages.errors.loadFailed),
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const retrySave = useCallback(() => {
    if (!latest.current) {
      return;
    }
    const snapshot = latest.current;
    setSaveFailed(false);
    const saveId = ++changeId.current;
    Promise.all([
      preferencesService.savePreferences(snapshot),
      pushPreferencesToRemote({
        userId,
        preferences: snapshot,
        remote: remotePreferencesClient,
      }),
    ]).catch((error) => {
      console.error("Failed to save preferences", error);
      // Only the newest save decides whether the error banner is shown.
      if (saveId === changeId.current) {
        setSaveFailed(true);
      }
    });
  }, [userId]);

  const update = useCallback(
    (change: (current: UserPreferencesDto) => UserPreferencesDto) => {
      if (!latest.current) {
        return;
      }
      latest.current = change(latest.current);
      setPreferences(latest.current);
      retrySave();
    },
    [retrySave],
  );

  const value = useMemo(
    () => ({
      preferences,
      isLoading,
      loadError,
      saveFailed,
      update,
      reload,
      retrySave,
    }),
    [preferences, isLoading, loadError, saveFailed, update, reload, retrySave],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const context = useContext(PreferencesContext);

  if (!context) {
    throw new Error("usePreferences must be used within PreferencesProvider");
  }

  return context;
}

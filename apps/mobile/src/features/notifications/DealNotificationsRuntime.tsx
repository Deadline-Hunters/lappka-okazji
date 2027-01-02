import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";

import { usePreferences } from "@/features/preferences/PreferencesProvider";
import { useAuthSession } from "@/lib/auth-session";
import { supabase } from "@/lib/supabase";

import {
  appendDeliveredNotificationIds,
  DELIVERED_NOTIFICATIONS_STORAGE_KEY,
  filterUndeliveredNotifications,
  parseDeliveredNotificationIds,
  serializeDeliveredNotificationIds,
} from "./notificationDedupe";
import {
  acknowledgeDealNotifications,
  fetchDueDealNotifications,
  registerDevicePushToken,
  unregisterDevicePushToken,
} from "./services/dealNotificationsService";
import {
  clearCachedRemotePushToken,
  configureForegroundNotificationHandler,
  ensureAndroidNotificationChannel,
  getCachedRemotePushToken,
  getRemotePushTokenIfSupported,
  presentLocalDealNotification,
  subscribeToNotificationTaps,
} from "./services/localNotificationAdapter";

const DUE_POLL_INTERVAL_MS = 30_000;

/**
 * Headless runtime that delivers due favorite-category deal notifications:
 * - Immediate delivery for verified users via Supabase Realtime INSERT/UPDATE.
 * - Delayed (+20 min) delivery via mount, foreground resume, and 30s polling.
 * - Works in Expo Go on Android by presenting local OS banners (`trigger: null`).
 */
export function DealNotificationsRuntime() {
  const userId = useAuthSession().session?.user.id;
  const { preferences } = usePreferences();
  const notificationsEnabled = preferences?.notificationsEnabled !== false;
  const deliveredRef = useRef<string[]>([]);
  const loadedForUserRef = useRef<string | null>(null);
  const flushingRef = useRef(false);
  const pendingFlushRef = useRef(false);
  const activeUserRef = useRef<string | null>(null);

  const loadDeliveredCache = useCallback(async (targetUserId: string) => {
    if (loadedForUserRef.current === targetUserId) {
      return;
    }
    const raw = await AsyncStorage.getItem(DELIVERED_NOTIFICATIONS_STORAGE_KEY);
    if (activeUserRef.current !== targetUserId) {
      return;
    }
    deliveredRef.current = parseDeliveredNotificationIds(raw);
    loadedForUserRef.current = targetUserId;
  }, []);

  const flushDueNotifications = useCallback(async () => {
    if (Platform.OS === "web" || !userId || !notificationsEnabled) {
      return;
    }

    if (flushingRef.current) {
      pendingFlushRef.current = true;
      return;
    }

    const targetUserId = userId;
    flushingRef.current = true;
    try {
      do {
        pendingFlushRef.current = false;
        await loadDeliveredCache(targetUserId);
        if (activeUserRef.current !== targetUserId) {
          return;
        }

        const due = await fetchDueDealNotifications();
        if (activeUserRef.current !== targetUserId) {
          return;
        }

        const fresh = filterUndeliveredNotifications(
          due,
          new Set(deliveredRef.current),
        );
        if (fresh.length === 0) {
          continue;
        }

        const presentedIds: string[] = [];
        for (const item of fresh) {
          if (activeUserRef.current !== targetUserId) {
            break;
          }
          const shown = await presentLocalDealNotification(item);
          if (shown) {
            presentedIds.push(item.id);
          }
        }

        if (presentedIds.length > 0 && activeUserRef.current === targetUserId) {
          deliveredRef.current = appendDeliveredNotificationIds(
            deliveredRef.current,
            presentedIds,
          );
          await AsyncStorage.setItem(
            DELIVERED_NOTIFICATIONS_STORAGE_KEY,
            serializeDeliveredNotificationIds(deliveredRef.current),
          );
          if (activeUserRef.current === targetUserId) {
            await acknowledgeDealNotifications(presentedIds);
          }
        }
      } while (
        pendingFlushRef.current &&
        activeUserRef.current === targetUserId
      );
    } catch (error) {
      console.error("[DealNotificationsRuntime] Failed to flush:", error);
    } finally {
      pendingFlushRef.current = false;
      flushingRef.current = false;
    }
  }, [loadDeliveredCache, notificationsEnabled, userId]);

  useEffect(() => {
    configureForegroundNotificationHandler();
    void ensureAndroidNotificationChannel();

    return subscribeToNotificationTaps((dealId) => {
      router.push({ pathname: "/deals/[id]", params: { id: dealId } });
    });
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web" && userId && !notificationsEnabled) {
      const token = getCachedRemotePushToken();
      if (token) {
        void unregisterDevicePushToken(token).finally(
          clearCachedRemotePushToken,
        );
      }
    }

    if (!userId || !notificationsEnabled || Platform.OS === "web") {
      activeUserRef.current = null;
      pendingFlushRef.current = false;
      loadedForUserRef.current = null;
      deliveredRef.current = [];
      return;
    }

    activeUserRef.current = userId;

    void getRemotePushTokenIfSupported()
      .then((token) => {
        if (!token || activeUserRef.current !== userId) {
          return;
        }
        const platform = Platform.OS === "ios" ? "ios" : "android";
        return registerDevicePushToken(token, platform);
      })
      .catch((error: unknown) => {
        console.error(
          "[DealNotificationsRuntime] Push token sync failed:",
          error,
        );
      });

    void flushDueNotifications();

    const channel = supabase
      .channel(`deal-notifications:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "deal_notifications",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void flushDueNotifications();
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "deal_notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const next = payload.new as { delivered_at?: string | null } | null;
          if (next?.delivered_at == null) {
            void flushDueNotifications();
          }
        },
      )
      .subscribe();

    const interval = setInterval(() => {
      if (AppState.currentState === "active") {
        void flushDueNotifications();
      }
    }, DUE_POLL_INTERVAL_MS);

    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        void flushDueNotifications();
      }
    });

    return () => {
      activeUserRef.current = null;
      pendingFlushRef.current = false;
      clearInterval(interval);
      appStateSub.remove();
      void supabase.removeChannel(channel);
    };
  }, [flushDueNotifications, notificationsEnabled, userId]);

  return null;
}

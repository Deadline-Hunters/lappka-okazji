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
} from "./services/dealNotificationsService";
import {
  configureForegroundNotificationHandler,
  ensureAndroidNotificationChannel,
  getRemotePushTokenIfSupported,
  presentLocalDealNotification,
  subscribeToNotificationTaps,
} from "./services/localNotificationAdapter";

const DUE_POLL_INTERVAL_MS = 30_000;

/**
 * Headless runtime that delivers due favorite-category deal notifications:
 * - Immediate delivery for verified users via Supabase Realtime INSERT.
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

  const loadDeliveredCache = useCallback(async () => {
    if (!userId || loadedForUserRef.current === userId) {
      return;
    }
    const raw = await AsyncStorage.getItem(DELIVERED_NOTIFICATIONS_STORAGE_KEY);
    deliveredRef.current = parseDeliveredNotificationIds(raw);
    loadedForUserRef.current = userId;
  }, [userId]);

  const flushDueNotifications = useCallback(async () => {
    if (
      Platform.OS === "web" ||
      !userId ||
      !notificationsEnabled ||
      flushingRef.current
    ) {
      return;
    }

    flushingRef.current = true;
    try {
      await loadDeliveredCache();
      const due = await fetchDueDealNotifications();
      const fresh = filterUndeliveredNotifications(
        due,
        new Set(deliveredRef.current),
      );
      if (fresh.length === 0) {
        return;
      }

      const presentedIds: string[] = [];
      for (const item of fresh) {
        const shown = await presentLocalDealNotification(item);
        if (shown) {
          presentedIds.push(item.id);
        }
      }

      if (presentedIds.length > 0) {
        deliveredRef.current = appendDeliveredNotificationIds(
          deliveredRef.current,
          presentedIds,
        );
        await AsyncStorage.setItem(
          DELIVERED_NOTIFICATIONS_STORAGE_KEY,
          serializeDeliveredNotificationIds(deliveredRef.current),
        );
        await acknowledgeDealNotifications(presentedIds);
      }
    } catch (error) {
      console.error("[DealNotificationsRuntime] Failed to flush:", error);
    } finally {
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
    if (!userId || !notificationsEnabled) {
      loadedForUserRef.current = null;
      deliveredRef.current = [];
      return;
    }

    if (Platform.OS === "web") {
      return;
    }

    void getRemotePushTokenIfSupported()
      .then((token) => {
        if (!token) {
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
      clearInterval(interval);
      appStateSub.remove();
      void supabase.removeChannel(channel);
    };
  }, [flushDueNotifications, notificationsEnabled, userId]);

  return null;
}

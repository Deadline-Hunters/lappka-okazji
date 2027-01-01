import Constants, { ExecutionEnvironment } from "expo-constants";
import {
  addNotificationResponseReceivedListener,
  AndroidImportance,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type PermissionStatus,
} from "expo-notifications";
import { Platform } from "react-native";

import { buildDealNotificationContent } from "../notificationDedupe";
import type { DueDealNotification } from "../types";

export const FAVORITE_DEALS_CHANNEL_ID = "favorite-deals";

let handlerConfigured = false;

export function isExpoGoRuntime(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

export function configureForegroundNotificationHandler(): void {
  if (Platform.OS === "web" || handlerConfigured) {
    return;
  }

  handlerConfigured = true;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS !== "android") {
    return;
  }

  await setNotificationChannelAsync(FAVORITE_DEALS_CHANNEL_ID, {
    name: "Ulubione okazje",
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 180, 120, 180],
  });
}

export async function getNotificationPermissionStatus(): Promise<
  PermissionStatus | "unsupported"
> {
  if (Platform.OS === "web") {
    return "unsupported";
  }

  const permissions = await getPermissionsAsync();
  return permissions.status;
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "web") {
    return false;
  }

  await ensureAndroidNotificationChannel();
  const current = await getPermissionsAsync();
  if (current.status === "granted") {
    return true;
  }

  const requested = await requestPermissionsAsync();
  return requested.status === "granted";
}

export async function presentLocalDealNotification(
  item: DueDealNotification,
): Promise<boolean> {
  if (Platform.OS === "web") {
    return false;
  }

  const permissions = await getPermissionsAsync();
  if (permissions.status !== "granted") {
    return false;
  }

  await ensureAndroidNotificationChannel();
  const content = buildDealNotificationContent(item);
  await scheduleNotificationAsync({
    content: {
      title: content.title,
      body: content.body,
      data: content.data,
      sound: true,
    },
    trigger:
      Platform.OS === "android"
        ? { channelId: FAVORITE_DEALS_CHANNEL_ID }
        : null,
  });

  return true;
}

/**
 * Returns an Expo push token only in development/production builds where EAS
 * `projectId` is configured. Skips Expo Go so SDK 58 Android does not error.
 */
export async function getRemotePushTokenIfSupported(): Promise<string | null> {
  if (Platform.OS === "web" || isExpoGoRuntime()) {
    return null;
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) {
    return null;
  }

  const permissions = await getPermissionsAsync();
  if (permissions.status !== "granted") {
    return null;
  }

  const token = await getExpoPushTokenAsync({ projectId });
  return token.data;
}

export function subscribeToNotificationTaps(
  onDealTap: (dealId: string) => void,
): () => void {
  if (Platform.OS === "web") {
    return () => {};
  }

  const subscription = addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data;
    const dealId =
      data && typeof data === "object" && "dealId" in data ? data.dealId : null;
    if (typeof dealId === "string" && dealId.length > 0) {
      onDealTap(dealId);
    }
  });

  return () => {
    subscription.remove();
  };
}

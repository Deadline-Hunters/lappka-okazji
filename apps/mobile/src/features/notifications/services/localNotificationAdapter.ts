import Constants, { ExecutionEnvironment } from "expo-constants";
import {
  addNotificationResponseReceivedListener,
  AndroidImportance,
  clearLastNotificationResponse,
  DEFAULT_ACTION_IDENTIFIER,
  getExpoPushTokenAsync,
  getLastNotificationResponse,
  getPermissionsAsync,
  IosAuthorizationStatus,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationPermissionsStatus,
  type NotificationResponse,
  type PermissionStatus,
} from "expo-notifications";
import { Linking, Platform } from "react-native";

import { buildDealNotificationContent } from "../notificationDedupe";
import type { DueDealNotification } from "../types";

export const FAVORITE_DEALS_CHANNEL_ID = "favorite-deals";

let handlerConfigured = false;
let cachedRemotePushToken: string | null = null;

function isPermissionGranted(
  permissions: NotificationPermissionsStatus,
): boolean {
  return (
    permissions.granted ||
    permissions.ios?.status === IosAuthorizationStatus.PROVISIONAL
  );
}

export function getCachedRemotePushToken(): string | null {
  return cachedRemotePushToken;
}

export function clearCachedRemotePushToken(): void {
  cachedRemotePushToken = null;
}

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

export async function hasNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "web") {
    return false;
  }

  const permissions = await getPermissionsAsync();
  return isPermissionGranted(permissions);
}

export async function requestNotificationPermission(options?: {
  openSettingsIfLocked?: boolean;
}): Promise<boolean> {
  if (Platform.OS === "web") {
    return false;
  }

  await ensureAndroidNotificationChannel();
  const current = await getPermissionsAsync();
  if (isPermissionGranted(current)) {
    return true;
  }

  if (!current.canAskAgain) {
    if (options?.openSettingsIfLocked) {
      await Linking.openSettings();
      const updated = await getPermissionsAsync();
      return isPermissionGranted(updated);
    }
    return false;
  }

  const requested = await requestPermissionsAsync();
  if (isPermissionGranted(requested)) {
    return true;
  }

  if (
    !requested.canAskAgain &&
    options?.openSettingsIfLocked &&
    current.status === "denied"
  ) {
    await Linking.openSettings();
    const updated = await getPermissionsAsync();
    return isPermissionGranted(updated);
  }

  return false;
}

export async function presentLocalDealNotification(
  item: DueDealNotification,
): Promise<boolean> {
  if (Platform.OS === "web") {
    return false;
  }

  const permissions = await getPermissionsAsync();
  if (!isPermissionGranted(permissions)) {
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
  if (!isPermissionGranted(permissions)) {
    return null;
  }

  const token = await getExpoPushTokenAsync({ projectId });
  cachedRemotePushToken = token.data;
  return token.data;
}

export function subscribeToNotificationTaps(
  onDealTap: (dealId: string) => void,
): () => void {
  if (Platform.OS === "web") {
    return () => {};
  }

  let lastHandledIdentifier: string | null = null;

  const handleResponse = (response: NotificationResponse | null) => {
    if (!response || response.actionIdentifier !== DEFAULT_ACTION_IDENTIFIER) {
      return;
    }
    const identifier = response.notification.request.identifier;
    if (identifier && lastHandledIdentifier === identifier) {
      return;
    }
    const data = response.notification.request.content.data;
    const dealId =
      data && typeof data === "object" && "dealId" in data ? data.dealId : null;
    if (typeof dealId === "string" && dealId.length > 0) {
      lastHandledIdentifier = identifier || null;
      try {
        clearLastNotificationResponse();
      } catch {
        // Ignore when unavailable on the current runtime.
      }
      onDealTap(dealId);
    }
  };

  try {
    handleResponse(getLastNotificationResponse());
  } catch {
    // Ignore when unavailable on the current runtime.
  }

  const subscription = addNotificationResponseReceivedListener(handleResponse);

  return () => {
    subscription.remove();
  };
}

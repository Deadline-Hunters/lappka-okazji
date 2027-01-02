import { notificationsMessages } from "../../messages/notifications";
import type {
  DueDealNotification,
  LocalDealNotificationContent,
} from "./types";

// Must start with `lappka.` so web logout cleanup removes it (AGENTS.md).
export const DELIVERED_NOTIFICATIONS_STORAGE_KEY =
  "lappka.notifications.delivered.v1";
export const MAX_TRACKED_NOTIFICATION_IDS = 200;

export function parseDeliveredNotificationIds(raw: string | null): string[] {
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((item): item is string => typeof item === "string" && item !== "")
      .slice(-MAX_TRACKED_NOTIFICATION_IDS);
  } catch {
    return [];
  }
}

export function serializeDeliveredNotificationIds(
  ids: readonly string[],
): string {
  return JSON.stringify(ids.slice(-MAX_TRACKED_NOTIFICATION_IDS));
}

export function filterUndeliveredNotifications(
  items: readonly DueDealNotification[],
  deliveredIds: ReadonlySet<string>,
): DueDealNotification[] {
  const seen = new Set<string>();
  const fresh: DueDealNotification[] = [];

  for (const item of items) {
    if (!item.id || deliveredIds.has(item.id) || seen.has(item.id)) {
      continue;
    }
    seen.add(item.id);
    fresh.push(item);
  }

  return fresh;
}

export function appendDeliveredNotificationIds(
  existing: readonly string[],
  added: readonly string[],
  maxSize = MAX_TRACKED_NOTIFICATION_IDS,
): string[] {
  const next = [...existing];
  const set = new Set(existing);

  for (const id of added) {
    if (!id || set.has(id)) {
      continue;
    }
    set.add(id);
    next.push(id);
  }

  return next.length > maxSize ? next.slice(next.length - maxSize) : next;
}

export function buildDealNotificationContent(
  item: DueDealNotification,
): LocalDealNotificationContent {
  return {
    title: item.isEarlyAccess
      ? notificationsMessages.info.earlyDealTitle
      : notificationsMessages.info.standardDealTitle,
    body: notificationsMessages.info.dealBody(
      item.dealTitle,
      item.locationName,
    ),
    data: {
      dealId: item.dealId,
      notificationId: item.id,
    },
  };
}

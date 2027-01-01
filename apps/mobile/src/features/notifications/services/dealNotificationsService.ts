import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";

import type { DueDealNotification } from "../types";

type DueNotificationRow =
  Database["public"]["Functions"]["list_due_deal_notifications"]["Returns"][number];

export function mapDueDealNotificationRow(
  row: DueNotificationRow,
): DueDealNotification {
  return {
    id: row.id,
    dealId: row.deal_id,
    categoryId: row.category_id,
    dealTitle: row.deal_title,
    locationName: row.location_name,
    isEarlyAccess: row.is_early_access,
    deliverAt: row.deliver_at,
  };
}

export async function fetchDueDealNotifications(
  limit = 20,
): Promise<DueDealNotification[]> {
  const { data, error } = await supabase.rpc("list_due_deal_notifications", {
    p_limit: limit,
  });

  if (error) {
    console.error(
      "[dealNotificationsService] Failed to fetch due notifications:",
      error.message,
    );
    return [];
  }

  return (data ?? []).map(mapDueDealNotificationRow);
}

export async function acknowledgeDealNotifications(
  notificationIds: readonly string[],
): Promise<void> {
  if (notificationIds.length === 0) {
    return;
  }

  const { error } = await supabase.rpc("acknowledge_deal_notifications", {
    p_notification_ids: [...notificationIds],
  });

  if (error) {
    console.error(
      "[dealNotificationsService] Failed to acknowledge notifications:",
      error.message,
    );
  }
}

export async function registerDevicePushToken(
  token: string,
  platform: "android" | "ios" | "web",
): Promise<void> {
  const { error } = await supabase.rpc("register_push_token", {
    p_token: token,
    p_platform: platform,
  });

  if (error) {
    console.error(
      "[dealNotificationsService] Failed to register push token:",
      error.message,
    );
  }
}

export async function unregisterDevicePushToken(token: string): Promise<void> {
  const { error } = await supabase.rpc("unregister_push_token", {
    p_token: token,
  });

  if (error) {
    console.error(
      "[dealNotificationsService] Failed to unregister push token:",
      error.message,
    );
  }
}

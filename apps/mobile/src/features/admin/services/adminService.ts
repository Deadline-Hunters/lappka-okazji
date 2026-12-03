import {
  clearLiveDealsCache,
  resolveDealImageUrl,
} from "@/features/deals/services/dealSubmissionService";
import { supabase } from "@/lib/supabase";

import type {
  AdminUserItem,
  ModerationDealItem,
  ModerationFilter,
  ModerationStatus,
  UserFilter,
} from "../types";

export function mapAdminError(
  error: { code?: string; message?: string },
  fallback: string,
): Error {
  const msg = (error.message ?? "").toLowerCase();

  if (error.code === "42501") {
    if (msg.includes("cannot ban an admin")) {
      return new Error("Nie można zablokować innego administratora.");
    }
    return new Error("Brak uprawnień administratora.");
  }
  if (msg.includes("cannot change your own ban")) {
    return new Error("Nie możesz zablokować własnego konta.");
  }
  if (error.code === "22023" || error.code === "23503") {
    return new Error("Nieprawidłowe dane operacji.");
  }

  return new Error(fallback);
}

export async function listModerationDeals(
  filter: ModerationFilter,
): Promise<ModerationDealItem[]> {
  const { data, error } = await supabase.rpc("admin_list_moderation_deals", {
    p_filter: filter,
    p_limit: 50,
    p_offset: 0,
  });

  if (error) {
    console.error("[adminService] listModerationDeals failed:", error.message);
    throw mapAdminError(error, "Nie udało się pobrać kolejki zgłoszeń.");
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description ?? null,
    price: row.price ?? null,
    oldPrice: row.old_price ?? null,
    discountLabel: row.discount_label ?? null,
    couponCode: row.coupon_code ?? null,
    imageUrl: resolveDealImageUrl(row.image_url),
    validUntil: row.valid_until ?? null,
    moderationStatus: row.moderation_status,
    rejectionReason: row.rejection_reason ?? null,
    confirmations: row.confirmations,
    denials: row.denials,
    createdAt: row.created_at,
    moderatedAt: row.moderated_at ?? null,
    locationName: row.location_name,
    locationAddress: row.location_address ?? null,
    categoryId: row.category_id,
    categoryLabel: row.category_label,
    categoryEmoji: row.category_emoji,
    authorId: row.author_id ?? null,
    authorUsername: row.author_username ?? null,
    authorIsBanned: Boolean(row.author_is_banned),
    reportsCount: row.reports_count ?? 0,
    reportReasons: row.report_reasons ?? [],
  }));
}

export async function moderateDeal(
  dealId: string,
  decision: "approve" | "reject",
  reason?: string,
): Promise<ModerationStatus> {
  const { data, error } = await supabase.rpc("admin_moderate_deal", {
    p_deal_id: dealId,
    p_decision: decision,
    p_reason: reason?.trim() || undefined,
  });

  if (error) {
    console.error("[adminService] moderateDeal failed:", error.message);
    throw mapAdminError(error, "Nie udało się zapisać decyzji moderacji.");
  }

  clearLiveDealsCache();
  return data;
}

export async function listUsers(
  query: string,
  filter: UserFilter,
): Promise<AdminUserItem[]> {
  const { data, error } = await supabase.rpc("admin_list_users", {
    p_query: query.trim() || undefined,
    p_filter: filter,
    p_limit: 50,
    p_offset: 0,
  });

  if (error) {
    console.error("[adminService] listUsers failed:", error.message);
    throw mapAdminError(error, "Nie udało się pobrać listy użytkowników.");
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    username: row.username ?? "bez_nazwy",
    isAdmin: row.is_admin,
    isVerified: row.is_verified,
    isBanned: row.is_banned,
    banReason: row.ban_reason ?? null,
    bannedAt: row.banned_at ?? null,
    lappsyBalance: row.lappsy_balance,
    createdAt: row.created_at,
    dealsCount: row.deals_count ?? 0,
  }));
}

export async function setUserBan(
  userId: string,
  isBanned: boolean,
  reason?: string,
): Promise<void> {
  const { error } = await supabase.rpc("admin_set_user_ban", {
    p_user_id: userId,
    p_is_banned: isBanned,
    p_reason: isBanned ? reason?.trim() || undefined : undefined,
  });

  if (error) {
    console.error("[adminService] setUserBan failed:", error.message);
    throw mapAdminError(
      error,
      isBanned
        ? "Nie udało się zablokować użytkownika."
        : "Nie udało się odblokować użytkownika.",
    );
  }
}

export async function setUserVerified(
  userId: string,
  isVerified: boolean,
): Promise<void> {
  const { error } = await supabase.rpc("admin_set_user_verified", {
    p_user_id: userId,
    p_is_verified: isVerified,
  });

  if (error) {
    console.error("[adminService] setUserVerified failed:", error.message);
    throw mapAdminError(error, "Nie udało się zmienić statusu weryfikacji.");
  }
}

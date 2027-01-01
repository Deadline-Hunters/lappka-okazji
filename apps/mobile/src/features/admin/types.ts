import type { Database } from "@/lib/database.types";

export type ModerationStatus = Database["public"]["Enums"]["moderation_status"];

export type AdminSection = "moderation" | "coupons" | "brands" | "users";

export type ModerationFilter =
  "queue" | "needs_approval" | "in_moderation" | "rejected" | "approved";

export type UserFilter = "all" | "banned" | "admins" | "verified";

export const BAN_PRESETS = [
  "Spamowanie fałszywych okazji",
  "Wulgaryzmy lub obraźliwe treści",
  "Celowe wprowadzanie w błąd",
] as const;

export interface AdminUserItem {
  id: string;
  username: string;
  isAdmin: boolean;
  isVerified: boolean;
  netVotes: number;
  isBanned: boolean;
  banReason: string | null;
  bannedAt: string | null;
  lappsyBalance: number;
  createdAt: string;
  dealsCount: number;
}

export interface AdminCategoryOption {
  id: string;
  label: string;
  emoji: string;
}

export interface AdminBrand {
  id: string;
  name: string;
  logoUrl: string;
  logoBackground: string | null;
  createdAt: string;
}

export interface AdminCoupon {
  id: string;
  brandId: string;
  brandName: string;
  brandLogoUrl: string;
  brandLogoBackground: string | null;
  categoryId: string;
  categoryLabel: string;
  categoryEmoji: string;
  title: string;
  description: string | null;
  price: number | null;
  oldPrice: number | null;
  discountLabel: string | null;
  validUntil: string | null;
  code: string | null;
  qrCode: string | null;
  totalQuantity: number;
  claimedCount: number;
  createdAt: string;
}

export interface UpsertBrandInput {
  id?: string;
  name: string;
  logoUrl: string;
  logoBackground?: string | null;
}

export interface UpsertCouponInput {
  id?: string;
  brandId: string;
  categoryId: string;
  title: string;
  description?: string | null;
  price?: number | null;
  oldPrice?: number | null;
  discountLabel?: string | null;
  validUntil?: string | null;
  code?: string | null;
  qrCode?: string | null;
  totalQuantity: number;
}

export interface ModerationDealItem {
  id: string;
  title: string;
  description: string | null;
  price: number | null;
  oldPrice: number | null;
  discountLabel: string | null;
  couponCode: string | null;
  imageUrl?: string;
  validUntil: string | null;
  moderationStatus: ModerationStatus;
  rejectionReason: string | null;
  confirmations: number;
  denials: number;
  createdAt: string;
  moderatedAt: string | null;
  locationName: string;
  locationAddress: string | null;
  categoryId: string;
  categoryLabel: string;
  categoryEmoji: string;
  authorId: string | null;
  authorUsername: string | null;
  authorIsBanned: boolean;
  reportsCount: number;
  reportReasons: string[];
}

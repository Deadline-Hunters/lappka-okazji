import type { DealCategory } from "@/features/deals/types";

/**
 * User submission status.
 *
 * - `active`: approved (or reported but still on the map) and not expired.
 * - `expired`: past `valid_until`.
 * - `in_review`: waiting for moderation, hidden from the map.
 * - `rejected`: rejected by moderation.
 */
export type SubmissionStatus = "active" | "expired" | "in_review" | "rejected";

/**
 * User profile data transfer object (DTO).
 *
 * Holds only non-sensitive fields. First name, last name and email are
 * personal data and are not part of this DTO.
 */
export interface UserProfileDto {
  id: string;
  // Public username only. First name, last name and email are personal data
  // (KAN-35): they are masked and shown only by `PersonalDataCard`.
  username: string;
  isAdmin: boolean;
  isVerified: boolean;
  netVotes: number;
  isBanned: boolean;
  banReason?: string | null;
  createdAt?: string;
}

/**
 * User activity statistics (DTO).
 */
export interface ProfileStatsDto {
  submissionsCount: number;
  confirmationsCount: number;
  lappsyBalance: number | null;
}

/**
 * Single user submission data transfer object (DTO).
 */
export interface MySubmissionDto {
  id: string;
  title: string;
  storeName: string;
  address?: string | null;
  category: DealCategory | string;
  // `null` = no price given (e.g. "-30%" or "2+1"), `0` = "Gratis".
  price: number | null;
  oldPrice?: number | null;
  discountLabel?: string | null;
  createdAt: string;
  // `null` = the offer has no end date.
  validUntil: string | null;
  status: SubmissionStatus;
  confirmationsCount: number;
}

/**
 * Top-level DTO with the profile card data. Submissions are loaded in pages
 * by `MySubmissionsList` (see `MySubmissionsPageDto`).
 */
export interface ProfileDto {
  user: UserProfileDto;
  stats: ProfileStatsDto;
}

/**
 * One page of "Moje zgłoszenia", newest first.
 */
export interface MySubmissionsPageDto {
  items: MySubmissionDto[];
  // `true` when older submissions exist after this page.
  hasMore: boolean;
}

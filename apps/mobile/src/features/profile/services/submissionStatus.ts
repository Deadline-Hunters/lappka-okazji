import type { SubmissionStatus } from "../types";

// Mirrors `Database["public"]["Enums"]["moderation_status"]`. Kept as a plain
// union so this file has no `@/` imports and runs under `node --test`.
export type ModerationStatus =
  "pending" | "approved" | "rejected" | "in_moderation" | "needs_approval";

/**
 * Maps a deal's moderation status and end date to the status shown in
 * "Moje zgłoszenia".
 *
 * Moderation wins over expiry: a rejected deal stays "rejected" after its end
 * date. `in_moderation` deals are still on the map, so they count as active.
 */
export function toSubmissionStatus(
  moderationStatus: ModerationStatus,
  validUntil: string | null,
  now: Date = new Date(),
): SubmissionStatus {
  if (moderationStatus === "rejected") {
    return "rejected";
  }
  if (moderationStatus === "pending" || moderationStatus === "needs_approval") {
    return "in_review";
  }
  if (validUntil != null) {
    const end = new Date(validUntil).getTime();
    if (!Number.isNaN(end) && end <= now.getTime()) {
      return "expired";
    }
  }
  return "active";
}

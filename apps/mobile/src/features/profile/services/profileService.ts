import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";
import { commonMessages, profileMessages } from "@/messages";

import type {
  MySubmissionDto,
  MySubmissionsPageDto,
  ProfileDto,
  ProfileStatsDto,
  UserProfileDto,
} from "../types";
import { toSubmissionStatus } from "./submissionStatus";

type DealRow = Database["public"]["Tables"]["deals"]["Row"];
type LocationRow = Database["public"]["Tables"]["locations"]["Row"];

type SubmissionRow = Pick<
  DealRow,
  | "id"
  | "title"
  | "category_id"
  | "price"
  | "old_price"
  | "discount_label"
  | "created_at"
  | "valid_until"
  | "moderation_status"
  | "confirmations"
> & {
  locations: Pick<LocationRow, "name" | "address"> | null;
};

// Only non-sensitive columns. First name, last name and email are personal
// data and are not loaded with the profile.
const PROFILE_SELECT =
  "id, username, is_admin, is_verified, net_votes, is_banned, ban_reason, created_at";

const SUBMISSION_SELECT = `
  id,
  title,
  category_id,
  price,
  old_price,
  discount_label,
  created_at,
  valid_until,
  moderation_status,
  confirmations,
  locations!deals_location_id_fkey ( name, address )
`;

// "Moje zgłoszenia" loads the history in pages of this size, newest first.
// The total count comes from the stats RPC.
export const SUBMISSIONS_PAGE_SIZE = 10;

export interface IProfileService {
  getProfile(): Promise<ProfileDto>;
  getSubmissionsPage(offset: number): Promise<MySubmissionsPageDto>;
}

/**
 * Loads the signed-in user's profile from Supabase.
 *
 * Row Level Security limits `profiles` to the owner's row, and the stats RPC
 * works on `auth.uid()`. Deals are visible to everyone once approved, so
 * submissions are filtered by `created_by` explicitly.
 */
export class ProfileService implements IProfileService {
  async getProfile(): Promise<ProfileDto> {
    const userId = await getSignedInUserId();

    const [user, stats] = await Promise.all([fetchUser(userId), fetchStats()]);

    return { user, stats };
  }

  /**
   * One page of the user's own submissions in every status, newest first.
   * `offset` is the number of submissions already loaded.
   */
  async getSubmissionsPage(offset: number): Promise<MySubmissionsPageDto> {
    const userId = await getSignedInUserId();
    return fetchSubmissionsPage(userId, offset);
  }
}

async function getSignedInUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (error || !userId) {
    throw new Error(profileMessages.errors.authRequired);
  }
  return userId;
}

async function fetchUser(userId: string): Promise<UserProfileDto> {
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_SELECT)
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("[profileService] Failed to load profile:", error.message);
    throw new Error(profileMessages.errors.loadFailed);
  }
  if (!data) {
    throw new Error(profileMessages.errors.notFound);
  }

  return {
    id: data.id,
    username: data.username ?? "",
    isAdmin: data.is_admin,
    isVerified: data.is_verified,
    netVotes: data.net_votes ?? 0,
    isBanned: data.is_banned,
    banReason: data.ban_reason,
    createdAt: data.created_at,
  };
}

async function fetchStats(): Promise<ProfileStatsDto> {
  const { data, error } = await supabase
    .rpc("get_my_profile_stats")
    .maybeSingle();

  if (error) {
    console.error("[profileService] Failed to load stats:", error.message);
    throw new Error(profileMessages.errors.loadFailed);
  }

  return {
    submissionsCount: data?.submissions_count ?? 0,
    confirmationsCount: data?.confirmations_count ?? 0,
    lappsyBalance: data?.lappsy_balance ?? null,
  };
}

async function fetchSubmissionsPage(
  userId: string,
  offset: number,
): Promise<MySubmissionsPageDto> {
  // `range` is inclusive, so this asks for one row more than a page. That row
  // only tells whether an older page exists and is not returned.
  const { data, error } = await supabase
    .from("deals")
    .select(SUBMISSION_SELECT)
    .eq("created_by", userId)
    .order("created_at", { ascending: false })
    // Deals created in the same instant keep a stable order across pages.
    .order("id", { ascending: false })
    .range(offset, offset + SUBMISSIONS_PAGE_SIZE)
    // `locations` is a many-to-one foreign key, so PostgREST returns a single
    // object per deal. The generated types cannot infer that shape.
    .overrideTypes<SubmissionRow[], { merge: false }>();

  if (error) {
    console.error(
      "[profileService] Failed to load submissions:",
      error.message,
    );
    throw new Error(profileMessages.errors.loadFailed);
  }

  const now = new Date();
  const rows = data ?? [];
  const items = rows
    .slice(0, SUBMISSIONS_PAGE_SIZE)
    .map((row): MySubmissionDto => ({
      id: row.id,
      title: row.title,
      storeName: row.locations?.name ?? commonMessages.states.unknownStore,
      address: row.locations?.address ?? null,
      category: row.category_id,
      price: row.price,
      oldPrice: row.old_price,
      discountLabel: row.discount_label,
      createdAt: row.created_at,
      validUntil: row.valid_until,
      status: toSubmissionStatus(row.moderation_status, row.valid_until, now),
      confirmationsCount: row.confirmations,
    }));

  return { items, hasMore: rows.length > SUBMISSIONS_PAGE_SIZE };
}

export const profileService = new ProfileService();

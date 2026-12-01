import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";

import type {
  MySubmissionDto,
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
const PROFILE_SELECT = "id, username, is_verified, created_at";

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

// The newest live submissions only. The total count comes from the stats RPC.
const SUBMISSIONS_LIMIT = 10;

// Deals that are on the map: approved or flagged but still visible
// (`in_moderation`, see `toSubmissionStatus`).
const LIVE_MODERATION_STATUSES = ["approved", "in_moderation"] as const;

const LOAD_ERROR = "Nie udało się pobrać profilu. Sprawdź połączenie.";

export interface IProfileService {
  getProfile(): Promise<ProfileDto>;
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

    const [user, stats, submissions] = await Promise.all([
      fetchUser(userId),
      fetchStats(),
      fetchSubmissions(userId),
    ]);

    return { user, stats, submissions };
  }
}

async function getSignedInUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (error || !userId) {
    throw new Error("Zaloguj się, aby zobaczyć swój profil.");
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
    throw new Error(LOAD_ERROR);
  }
  if (!data) {
    throw new Error("Nie znaleziono profilu użytkownika.");
  }

  return {
    id: data.id,
    username: data.username ?? "",
    isVerified: data.is_verified,
    createdAt: data.created_at,
  };
}

async function fetchStats(): Promise<ProfileStatsDto> {
  const { data, error } = await supabase
    .rpc("get_my_profile_stats")
    .maybeSingle();

  if (error) {
    console.error("[profileService] Failed to load stats:", error.message);
    throw new Error(LOAD_ERROR);
  }

  return {
    submissionsCount: data?.submissions_count ?? 0,
    confirmationsCount: data?.confirmations_count ?? 0,
    lappsyBalance: data?.lappsy_balance ?? null,
  };
}

async function fetchSubmissions(userId: string): Promise<MySubmissionDto[]> {
  const now = new Date();
  const { data, error } = await supabase
    .from("deals")
    .select(SUBMISSION_SELECT)
    .eq("created_by", userId)
    .in("moderation_status", [...LIVE_MODERATION_STATUSES])
    .or(`valid_until.is.null,valid_until.gt.${now.toISOString()}`)
    .order("created_at", { ascending: false })
    .limit(SUBMISSIONS_LIMIT)
    // `locations` is a many-to-one foreign key, so PostgREST returns a single
    // object per deal. The generated types cannot infer that shape.
    .overrideTypes<SubmissionRow[], { merge: false }>();

  if (error) {
    console.error(
      "[profileService] Failed to load submissions:",
      error.message,
    );
    throw new Error(LOAD_ERROR);
  }

  return (data ?? []).map((row): MySubmissionDto => ({
    id: row.id,
    title: row.title,
    storeName: row.locations?.name ?? "Nieznany sklep",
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
}

export const profileService = new ProfileService();

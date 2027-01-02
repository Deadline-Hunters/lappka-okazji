import { resolveDealImageUrl } from "@/features/deals/services/dealImageService";
import { clearLiveDealsCache } from "@/features/deals/services/dealsCache";
import { supabase } from "@/lib/supabase";
import { adminMessages } from "@/messages";

import {
  createAdminClient,
  mapAdminError as mapAdminClientError,
  type AdminCouponRow,
  type DbError,
} from "./adminClient";

export function mapAdminError(error: DbError, fallback: string): Error {
  return mapAdminClientError(error, fallback, adminMessages.errors);
}

const adminClient = createAdminClient({
  errors: adminMessages.errors,
  resolveImageUrl: resolveDealImageUrl,
  onDealModerated: clearLiveDealsCache,
  listModerationDealsRpc: (args) =>
    supabase.rpc("admin_list_moderation_deals", args),
  moderateDealRpc: (args) => supabase.rpc("admin_moderate_deal", args),
  listUsersRpc: (args) => supabase.rpc("admin_list_users", args),
  setUserBanRpc: (args) => supabase.rpc("admin_set_user_ban", args),
  setUserVerifiedRpc: (args) => supabase.rpc("admin_set_user_verified", args),
  listCategoriesQuery: () =>
    supabase.from("categories").select("id, label, emoji").order("label"),
  listBrandsQuery: () =>
    supabase
      .from("brands")
      .select("id, name, logo_url, logo_background, created_at")
      .order("name"),
  upsertBrandQuery: (id, payload) =>
    (id
      ? supabase.from("brands").update(payload).eq("id", id)
      : supabase.from("brands").insert(payload)
    )
      .select("id")
      .single(),
  deleteBrandQuery: (brandId) =>
    supabase.from("brands").delete().eq("id", brandId),
  listCouponsQuery: () =>
    supabase
      .rpc("admin_list_coupons")
      .overrideTypes<AdminCouponRow[], { merge: false }>() as PromiseLike<{
      data: AdminCouponRow[] | null;
      error: DbError | null;
    }>,
  upsertCouponQuery: (id, payload) =>
    (id
      ? supabase.from("coupons").update(payload).eq("id", id)
      : supabase.from("coupons").insert(payload)
    )
      .select("id")
      .single(),
  deleteCouponQuery: (couponId) =>
    supabase.from("coupons").delete().eq("id", couponId),
});

export const {
  listModerationDeals,
  moderateDeal,
  listUsers,
  setUserBan,
  setUserVerified,
  listCategories,
  listBrands,
  upsertBrand,
  deleteBrand,
  listCoupons,
  upsertCoupon,
  deleteCoupon,
} = adminClient;

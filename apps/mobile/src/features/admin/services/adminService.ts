import { markCouponsStale } from "@/features/coupons/services/couponService";
import { resolveDealImageUrl } from "@/features/deals/services/dealImageService";
import { clearLiveDealsCache } from "@/features/deals/services/dealsCache";
import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";

import type {
  AdminBrand,
  AdminCategoryOption,
  AdminCoupon,
  AdminUserItem,
  ModerationDealItem,
  ModerationFilter,
  ModerationStatus,
  UpsertBrandInput,
  UpsertCouponInput,
  UserFilter,
} from "../types";

type BrandRow = Database["public"]["Tables"]["brands"]["Row"];
type CategoryRow = Database["public"]["Tables"]["categories"]["Row"];
type AdminCouponRow = Database["public"]["Tables"]["coupons"]["Row"] & {
  brands: Pick<BrandRow, "name" | "logo_url" | "logo_background">;
  categories: Pick<CategoryRow, "emoji" | "label">;
};

const ADMIN_COUPON_SELECT = `
  id,
  brand_id,
  category_id,
  title,
  description,
  price,
  old_price,
  discount_label,
  valid_until,
  code,
  qr_code,
  created_at,
  brands!coupons_brand_id_fkey ( name, logo_url, logo_background ),
  categories!coupons_category_id_fkey ( emoji, label )
`;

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
  if (error.code === "23505") {
    return new Error("Taki wpis już istnieje w bazie.");
  }
  if (error.code === "23503") {
    if (msg.includes("coupons_brand_id_fkey")) {
      return new Error(
        "Nie można usunąć marki, ponieważ ma przypisane kupony. Usuń najpierw kupony tej marki.",
      );
    }
    return new Error(
      "Wybrany rekord nie istnieje lub jest powiązany z innymi danymi.",
    );
  }
  if (error.code === "23514" && msg.includes("coupons_check")) {
    return new Error(
      "Stara cena wymaga podania aktualnej ceny i musi być od niej wyższa.",
    );
  }
  if (msg.includes("a reason is required when rejecting a deal")) {
    return new Error("Podaj powód odrzucenia okazji.");
  }
  if (error.code === "22023") {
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

export async function listCategories(): Promise<AdminCategoryOption[]> {
  const { data, error } = await supabase
    .from("categories")
    .select("id, label, emoji")
    .order("label");

  if (error) {
    console.error("[adminService] listCategories failed:", error.message);
    throw new Error("Nie udało się pobrać listy kategorii.");
  }

  return data ?? [];
}

export async function listBrands(): Promise<AdminBrand[]> {
  const { data, error } = await supabase
    .from("brands")
    .select("id, name, logo_url, logo_background, created_at")
    .order("name");

  if (error) {
    console.error("[adminService] listBrands failed:", error.message);
    throw mapAdminError(error, "Nie udało się pobrać listy marek.");
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    logoUrl: row.logo_url,
    logoBackground: row.logo_background,
    createdAt: row.created_at,
  }));
}

export async function upsertBrand(input: UpsertBrandInput): Promise<string> {
  const payload = {
    name: input.name.trim(),
    logo_url: input.logoUrl.trim(),
    logo_background: input.logoBackground?.trim() || null,
  };

  const query = input.id
    ? supabase.from("brands").update(payload).eq("id", input.id)
    : supabase.from("brands").insert(payload);

  const { data, error } = await query.select("id").single();

  if (error) {
    console.error("[adminService] upsertBrand failed:", error.message);
    throw mapAdminError(error, "Nie udało się zapisać marki.");
  }

  markCouponsStale();
  return data.id;
}

export async function deleteBrand(brandId: string): Promise<void> {
  const { error } = await supabase.from("brands").delete().eq("id", brandId);

  if (error) {
    console.error("[adminService] deleteBrand failed:", error.message);
    throw mapAdminError(error, "Nie udało się usunąć marki.");
  }
}

export async function listCoupons(): Promise<AdminCoupon[]> {
  const { data, error } = await supabase
    .from("coupons")
    .select(ADMIN_COUPON_SELECT)
    .order("created_at", { ascending: false })
    .overrideTypes<AdminCouponRow[], { merge: false }>();

  if (error) {
    console.error("[adminService] listCoupons failed:", error.message);
    throw mapAdminError(error, "Nie udało się pobrać listy kuponów.");
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    brandId: row.brand_id,
    brandName: row.brands.name,
    brandLogoUrl: row.brands.logo_url,
    brandLogoBackground: row.brands.logo_background,
    categoryId: row.category_id,
    categoryLabel: row.categories.label,
    categoryEmoji: row.categories.emoji,
    title: row.title,
    description: row.description,
    price: row.price,
    oldPrice: row.old_price,
    discountLabel: row.discount_label,
    validUntil: row.valid_until,
    code: row.code,
    qrCode: row.qr_code,
    createdAt: row.created_at,
  }));
}

export async function upsertCoupon(input: UpsertCouponInput): Promise<string> {
  const payload = {
    brand_id: input.brandId,
    category_id: input.categoryId,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    price: input.price ?? null,
    old_price: input.oldPrice ?? null,
    discount_label: input.discountLabel?.trim() || null,
    valid_until: input.validUntil ?? null,
    code: input.code?.trim() || null,
    qr_code: input.qrCode?.trim() || null,
  };

  const query = input.id
    ? supabase.from("coupons").update(payload).eq("id", input.id)
    : supabase.from("coupons").insert(payload);

  const { data, error } = await query.select("id").single();

  if (error) {
    console.error("[adminService] upsertCoupon failed:", error.message);
    throw mapAdminError(error, "Nie udało się zapisać kuponu.");
  }

  markCouponsStale();
  return data.id;
}

export async function deleteCoupon(couponId: string): Promise<void> {
  const { error } = await supabase.from("coupons").delete().eq("id", couponId);

  if (error) {
    console.error("[adminService] deleteCoupon failed:", error.message);
    throw mapAdminError(error, "Nie udało się usunąć kuponu.");
  }

  markCouponsStale();
}

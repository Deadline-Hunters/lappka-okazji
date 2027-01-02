import type { adminMessages } from "../../../messages/admin";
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

export type AdminErrorMessages = typeof adminMessages.errors;

export type DbError = {
  code?: string;
  message?: string;
};

export type DbResult<T> = {
  data: T | null;
  error: DbError | null;
};

export type ModerationDealRpcRow = {
  id: string;
  title: string;
  description: string | null;
  price: number | null;
  old_price: number | null;
  discount_label: string | null;
  coupon_code: string | null;
  image_url: string | null;
  valid_until: string | null;
  moderation_status: ModerationStatus;
  rejection_reason: string | null;
  confirmations: number;
  denials: number;
  created_at: string;
  moderated_at: string | null;
  location_name: string;
  location_address: string | null;
  category_id: string;
  category_label: string;
  category_emoji: string;
  author_id: string | null;
  author_username: string | null;
  author_is_banned: boolean;
  reports_count: number;
  report_reasons: string[] | null;
};

export type AdminUserRpcRow = {
  id: string;
  username: string | null;
  is_admin: boolean;
  is_verified: boolean;
  net_votes: number;
  is_banned: boolean;
  ban_reason: string | null;
  banned_at: string | null;
  lappsy_balance: number;
  created_at: string;
  deals_count: number;
};

export type AdminBrandRow = {
  id: string;
  name: string;
  logo_url: string;
  logo_background: string | null;
  created_at: string;
};

export type AdminCouponRow = {
  id: string;
  brand_id: string;
  category_id: string;
  title: string;
  description: string | null;
  price: number | null;
  old_price: number | null;
  discount_label: string | null;
  valid_until: string | null;
  code: string | null;
  qr_code: string | null;
  total_quantity: number;
  claimed_count: number;
  created_at: string;
  brands: {
    name: string;
    logo_url: string;
    logo_background: string | null;
  };
  categories: {
    emoji: string;
    label: string;
  };
};

export type AdminClientDeps = {
  errors: AdminErrorMessages;
  resolveImageUrl: (path: string | null | undefined) => string | undefined;
  onDealModerated: () => void;
  listModerationDealsRpc: (args: {
    p_filter: ModerationFilter;
    p_limit: number;
    p_offset: number;
  }) => PromiseLike<DbResult<ModerationDealRpcRow[]>>;
  moderateDealRpc: (args: {
    p_deal_id: string;
    p_decision: "approve" | "reject";
    p_reason?: string;
  }) => PromiseLike<DbResult<ModerationStatus>>;
  listUsersRpc: (args: {
    p_query?: string;
    p_filter: UserFilter;
    p_limit: number;
    p_offset: number;
  }) => PromiseLike<DbResult<AdminUserRpcRow[]>>;
  setUserBanRpc: (args: {
    p_user_id: string;
    p_is_banned: boolean;
    p_reason?: string;
  }) => PromiseLike<DbResult<unknown>>;
  setUserVerifiedRpc: (args: {
    p_user_id: string;
    p_is_verified: boolean;
  }) => PromiseLike<DbResult<unknown>>;
  listCategoriesQuery: () => PromiseLike<DbResult<AdminCategoryOption[]>>;
  listBrandsQuery: () => PromiseLike<DbResult<AdminBrandRow[]>>;
  upsertBrandQuery: (
    id: string | undefined,
    payload: {
      name: string;
      logo_url: string;
      logo_background: string | null;
    },
  ) => PromiseLike<DbResult<{ id: string }>>;
  deleteBrandQuery: (brandId: string) => PromiseLike<DbResult<unknown>>;
  listCouponsQuery: () => PromiseLike<DbResult<AdminCouponRow[]>>;
  upsertCouponQuery: (
    id: string | undefined,
    payload: {
      brand_id: string;
      category_id: string;
      title: string;
      description: string | null;
      price: number | null;
      old_price: number | null;
      discount_label: string | null;
      valid_until: string | null;
      code: string | null;
      qr_code: string | null;
      total_quantity: number;
    },
  ) => PromiseLike<DbResult<{ id: string }>>;
  deleteCouponQuery: (couponId: string) => PromiseLike<DbResult<unknown>>;
};

export function mapAdminError(
  error: DbError,
  fallback: string,
  errors: AdminErrorMessages,
): Error {
  const msg = (error.message ?? "").toLowerCase();

  if (error.code === "42501") {
    if (msg.includes("cannot ban an admin")) {
      return new Error(errors.cannotBanAdmin);
    }
    return new Error(errors.noAdminPermission);
  }
  if (msg.includes("cannot change your own ban")) {
    return new Error(errors.cannotBanSelf);
  }
  if (error.code === "23505") {
    return new Error(errors.duplicateEntry);
  }
  if (error.code === "23503") {
    if (msg.includes("coupons_brand_id_fkey")) {
      return new Error(errors.brandHasCoupons);
    }
    return new Error(errors.foreignKeyViolation);
  }
  if (
    error.code === "23514" &&
    (msg.includes("coupons_claimed_count_check") ||
      msg.includes("coupons_total_quantity_check"))
  ) {
    return new Error(errors.invalidCouponQuantity);
  }
  if (error.code === "23514" && msg.includes("coupons_check")) {
    return new Error(errors.invalidOldPrice);
  }
  if (msg.includes("a reason is required when rejecting a deal")) {
    return new Error(errors.rejectReasonRequired);
  }
  if (error.code === "22023") {
    return new Error(errors.invalidOperationData);
  }

  return new Error(fallback);
}

async function runAdminRequest<T>(
  action: string,
  fallback: string,
  errors: AdminErrorMessages,
  execute: () => PromiseLike<DbResult<T>>,
): Promise<T | null> {
  let result: DbResult<T>;
  try {
    result = await execute();
  } catch (err) {
    console.error(`[adminService] ${action} failed:`, err);
    throw new Error(fallback);
  }

  if (result.error) {
    console.error(`[adminService] ${action} failed:`, result.error.message);
    throw mapAdminError(result.error, fallback, errors);
  }

  return result.data;
}

export function createAdminClient(deps: AdminClientDeps) {
  const { errors } = deps;

  return {
    async listModerationDeals(
      filter: ModerationFilter,
    ): Promise<ModerationDealItem[]> {
      const data = await runAdminRequest(
        "listModerationDeals",
        errors.loadModerationFailed,
        errors,
        () =>
          deps.listModerationDealsRpc({
            p_filter: filter,
            p_limit: 50,
            p_offset: 0,
          }),
      );

      return (data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description ?? null,
        price: row.price ?? null,
        oldPrice: row.old_price ?? null,
        discountLabel: row.discount_label ?? null,
        couponCode: row.coupon_code ?? null,
        imageUrl: deps.resolveImageUrl(row.image_url),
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
    },

    async moderateDeal(
      dealId: string,
      decision: "approve" | "reject",
      reason?: string,
    ): Promise<ModerationStatus> {
      const data = await runAdminRequest(
        "moderateDeal",
        errors.moderateDealFailed,
        errors,
        () =>
          deps.moderateDealRpc({
            p_deal_id: dealId,
            p_decision: decision,
            p_reason: reason?.trim() || undefined,
          }),
      );

      if (!data) {
        throw new Error(errors.moderateDealFailed);
      }

      deps.onDealModerated();
      return data;
    },

    async listUsers(
      query: string,
      filter: UserFilter,
    ): Promise<AdminUserItem[]> {
      const data = await runAdminRequest(
        "listUsers",
        errors.loadUsersFailed,
        errors,
        () =>
          deps.listUsersRpc({
            p_query: query.trim() || undefined,
            p_filter: filter,
            p_limit: 50,
            p_offset: 0,
          }),
      );

      return (data ?? []).map((row) => ({
        id: row.id,
        username: row.username ?? "bez_nazwy",
        isAdmin: row.is_admin,
        isVerified: row.is_verified,
        netVotes: row.net_votes ?? 0,
        isBanned: row.is_banned,
        banReason: row.ban_reason ?? null,
        bannedAt: row.banned_at ?? null,
        lappsyBalance: row.lappsy_balance,
        createdAt: row.created_at,
        dealsCount: row.deals_count ?? 0,
      }));
    },

    async setUserBan(
      userId: string,
      isBanned: boolean,
      reason?: string,
    ): Promise<void> {
      await runAdminRequest(
        "setUserBan",
        isBanned ? errors.banUserFailed : errors.unbanUserFailed,
        errors,
        () =>
          deps.setUserBanRpc({
            p_user_id: userId,
            p_is_banned: isBanned,
            p_reason: isBanned ? reason?.trim() || undefined : undefined,
          }),
      );
    },

    async setUserVerified(userId: string, isVerified: boolean): Promise<void> {
      await runAdminRequest(
        "setUserVerified",
        errors.toggleVerifiedFailed,
        errors,
        () =>
          deps.setUserVerifiedRpc({
            p_user_id: userId,
            p_is_verified: isVerified,
          }),
      );
      deps.onDealModerated();
    },

    async listCategories(): Promise<AdminCategoryOption[]> {
      const data = await runAdminRequest(
        "listCategories",
        errors.loadCategoriesFailed,
        errors,
        deps.listCategoriesQuery,
      );

      return data ?? [];
    },

    async listBrands(): Promise<AdminBrand[]> {
      const data = await runAdminRequest(
        "listBrands",
        errors.loadBrandsFailed,
        errors,
        deps.listBrandsQuery,
      );

      return (data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        logoUrl: row.logo_url,
        logoBackground: row.logo_background,
        createdAt: row.created_at,
      }));
    },

    async upsertBrand(input: UpsertBrandInput): Promise<string> {
      const data = await runAdminRequest(
        "upsertBrand",
        errors.saveBrandFailed,
        errors,
        () =>
          deps.upsertBrandQuery(input.id, {
            name: input.name.trim(),
            logo_url: input.logoUrl.trim(),
            logo_background: input.logoBackground?.trim() || null,
          }),
      );

      if (!data?.id) {
        throw new Error(errors.saveBrandFailed);
      }

      return data.id;
    },

    async deleteBrand(brandId: string): Promise<void> {
      await runAdminRequest(
        "deleteBrand",
        errors.deleteBrandFailed,
        errors,
        () => deps.deleteBrandQuery(brandId),
      );
    },

    async listCoupons(): Promise<AdminCoupon[]> {
      const data = await runAdminRequest(
        "listCoupons",
        errors.loadCouponsFailed,
        errors,
        deps.listCouponsQuery,
      );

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
        totalQuantity: row.total_quantity,
        claimedCount: row.claimed_count,
        createdAt: row.created_at,
      }));
    },

    async upsertCoupon(input: UpsertCouponInput): Promise<string> {
      const data = await runAdminRequest(
        "upsertCoupon",
        errors.saveCouponFailed,
        errors,
        () =>
          deps.upsertCouponQuery(input.id, {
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
            total_quantity: input.totalQuantity,
          }),
      );

      if (!data?.id) {
        throw new Error(errors.saveCouponFailed);
      }

      return data.id;
    },

    async deleteCoupon(couponId: string): Promise<void> {
      await runAdminRequest(
        "deleteCoupon",
        errors.deleteCouponFailed,
        errors,
        () => deps.deleteCouponQuery(couponId),
      );
    },
  };
}

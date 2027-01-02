import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";

import { queryInvalidations, queryKeys } from "../../../lib/query-cache.ts";
import { adminMessages } from "../../../messages/admin.ts";
import { createAdminClient } from "./adminClient.ts";

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: Infinity,
      },
    },
  });
}

function makeModerationRow(overrides = {}) {
  return {
    id: "deal-1",
    title: "Kawa mrożona -50%",
    description: "Opis",
    price: 7.5,
    old_price: 15,
    discount_label: "-50%",
    coupon_code: null,
    image_url: "user-1/photo.jpg",
    valid_until: null,
    moderation_status: "needs_approval",
    rejection_reason: null,
    confirmations: 1,
    denials: 3,
    created_at: "2026-12-10T10:00:00.000Z",
    moderated_at: null,
    location_name: "Żabka",
    location_address: "ul. Floriańska 1",
    category_id: "kawa",
    category_label: "Kawa",
    category_emoji: "☕",
    author_id: "user-2",
    author_username: "ania_nowak",
    author_is_banned: false,
    reports_count: 3,
    report_reasons: ["Nieaktualna cena"],
    ...overrides,
  };
}

function makeHarness(overrides = {}) {
  let liveCacheClears = 0;
  const deps = {
    errors: adminMessages.errors,
    resolveImageUrl: (path) =>
      path ? `https://cdn.example/deal-images/${path}` : undefined,
    onDealModerated: () => {
      liveCacheClears += 1;
    },
    listModerationDealsRpc: async () => ({
      data: [makeModerationRow()],
      error: null,
    }),
    moderateDealRpc: async () => ({ data: "approved", error: null }),
    listUsersRpc: async () => ({ data: [], error: null }),
    setUserBanRpc: async () => ({ data: null, error: null }),
    setUserVerifiedRpc: async () => ({ data: null, error: null }),
    listCategoriesQuery: async () => ({ data: [], error: null }),
    listBrandsQuery: async () => ({ data: [], error: null }),
    upsertBrandQuery: async () => ({ data: { id: "brand-1" }, error: null }),
    deleteBrandQuery: async () => ({ data: null, error: null }),
    listCouponsQuery: async () => ({ data: [], error: null }),
    upsertCouponQuery: async () => ({ data: { id: "coupon-1" }, error: null }),
    deleteCouponQuery: async () => ({ data: null, error: null }),
    ...overrides,
  };

  return {
    client: createAdminClient(deps),
    getLiveCacheClears: () => liveCacheClears,
  };
}

test("loads moderation deals, moderates a deal, and invalidates admin & coupon caches", async () => {
  let serverDeals = [makeModerationRow()];
  const { client, getLiveCacheClears } = makeHarness({
    listModerationDealsRpc: async () => ({ data: serverDeals, error: null }),
    moderateDealRpc: async ({ p_decision }) => {
      serverDeals = [];
      return {
        data: p_decision === "approve" ? "approved" : "rejected",
        error: null,
      };
    },
  });

  const qc = makeQueryClient();
  qc.setQueryData(queryKeys.coupons.all, [{ id: "old-coupon" }]);

  const deals = await qc.fetchQuery({
    queryKey: queryKeys.admin.moderation.list("admin-1", "queue"),
    queryFn: () => client.listModerationDeals("queue"),
  });

  assert.equal(deals.length, 1);
  assert.equal(
    deals[0]?.imageUrl,
    "https://cdn.example/deal-images/user-1/photo.jpg",
  );
  assert.deepEqual(deals[0]?.reportReasons, ["Nieaktualna cena"]);

  const status = await client.moderateDeal("deal-1", "approve");
  assert.equal(status, "approved");
  assert.equal(getLiveCacheClears(), 1);

  await queryInvalidations.moderationChanged(qc);
  assert.equal(
    qc.getQueryState(queryKeys.admin.moderation.list("admin-1", "queue"))
      ?.isInvalidated,
    true,
  );

  const couponId = await client.upsertCoupon({
    brandId: "brand-1",
    categoryId: "kawa",
    title: "Kawa 2 za 1",
    totalQuantity: 100,
  });
  assert.equal(couponId, "coupon-1");

  await queryInvalidations.couponChanged(qc);
  assert.equal(qc.getQueryState(queryKeys.coupons.all)?.isInvalidated, true);

  await client.setUserVerified("user-2", true);
  assert.equal(getLiveCacheClears(), 2);

  qc.clear();
});

test("maps coupon pool check constraint error (23514) to Polish message", async () => {
  const { client } = makeHarness({
    upsertCouponQuery: async () => ({
      data: null,
      error: {
        code: "23514",
        message:
          'new row for relation "coupons" violates check constraint "coupons_claimed_count_check"',
      },
    }),
  });

  await assert.rejects(
    client.upsertCoupon({
      brandId: "brand-1",
      categoryId: "kawa",
      title: "Kawa",
      totalQuantity: 2,
    }),
    (err) => err.message === adminMessages.errors.invalidCouponQuantity,
  );
});

test("handles lost DB connection gracefully on initial load, refresh, and mutations", async () => {
  let failNetwork = true;
  const serverDeals = [makeModerationRow()];

  const { client, getLiveCacheClears } = makeHarness({
    listModerationDealsRpc: async () => {
      if (failNetwork) {
        throw new TypeError("Network request failed");
      }
      return { data: serverDeals, error: null };
    },
    moderateDealRpc: async () => {
      throw new TypeError("Network request failed");
    },
    setUserBanRpc: async () => ({
      data: null,
      error: { code: "42501", message: "cannot ban an admin account" },
    }),
  });

  const qc = makeQueryClient();
  const observer = new QueryObserver(qc, {
    queryKey: queryKeys.admin.moderation.list("admin-1", "queue"),
    queryFn: () => client.listModerationDeals("queue"),
  });
  const unsubscribe = observer.subscribe(() => {});

  // 1. Initial load fails due to lost connection -> clean Polish error, not stuck loading.
  await assert.rejects(
    qc.fetchQuery({
      queryKey: queryKeys.admin.moderation.list("admin-1", "queue"),
      queryFn: () => client.listModerationDeals("queue"),
    }),
    new RegExp(adminMessages.errors.loadModerationFailed),
  );
  assert.equal(observer.getCurrentResult().isPending, false);
  assert.equal(observer.getCurrentResult().isError, true);

  // 2. Connection recovers -> list loads.
  failNetwork = false;
  await observer.refetch();
  assert.equal(observer.getCurrentResult().data?.length, 1);
  assert.equal(observer.getCurrentResult().isError, false);

  // 3. Connection drops again on refresh -> cached data stays visible instead of wiping the list.
  failNetwork = true;
  await observer.refetch();
  assert.equal(observer.getCurrentResult().isError, true);
  assert.equal(observer.getCurrentResult().data?.length, 1);

  // 4. Failed moderation or forbidden ban never clears live deals cache.
  await assert.rejects(
    client.moderateDeal("deal-1", "reject", "Duplikat"),
    new RegExp(adminMessages.errors.moderateDealFailed),
  );
  assert.equal(getLiveCacheClears(), 0);

  await assert.rejects(
    client.setUserBan("admin-2", true, "Test"),
    new RegExp(adminMessages.errors.cannotBanAdmin),
  );

  unsubscribe();
  qc.clear();
});

test("rapid consecutive filter switches keep the latest selection when older requests finish late", async () => {
  const queueDeferred = createDeferred();
  const rejectedDeferred = createDeferred();

  const { client } = makeHarness({
    listModerationDealsRpc: ({ p_filter }) => {
      if (p_filter === "queue") return queueDeferred.promise;
      return rejectedDeferred.promise;
    },
  });

  const qc = makeQueryClient();
  const observer = new QueryObserver(qc, {
    queryKey: queryKeys.admin.moderation.list("admin-1", "queue"),
    queryFn: () => client.listModerationDeals("queue"),
  });
  const unsubscribe = observer.subscribe(() => {});

  // User quickly switches filter to "rejected" while "queue" is still in flight.
  observer.setOptions({
    queryKey: queryKeys.admin.moderation.list("admin-1", "rejected"),
    queryFn: () => client.listModerationDeals("rejected"),
  });

  // Newer "rejected" request resolves first.
  rejectedDeferred.resolve({
    data: [
      makeModerationRow({ id: "rejected-1", moderation_status: "rejected" }),
    ],
    error: null,
  });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(observer.getCurrentResult().data?.[0]?.id, "rejected-1");

  // Stale "queue" request resolves afterwards and must not overwrite "rejected".
  queueDeferred.resolve({
    data: [
      makeModerationRow({
        id: "stale-queue-1",
        moderation_status: "needs_approval",
      }),
    ],
    error: null,
  });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(observer.getCurrentResult().data?.length, 1);
  assert.equal(observer.getCurrentResult().data?.[0]?.id, "rejected-1");

  unsubscribe();
  qc.clear();
});

test("rapid consecutive mutations and invalidations converge to the latest backend state", async () => {
  const firstRefetch = createDeferred();
  const secondRefetch = createDeferred();
  let fetchCount = 0;

  const { client } = makeHarness({
    listModerationDealsRpc: () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return Promise.resolve({
          data: [
            makeModerationRow({ id: "deal-1" }),
            makeModerationRow({ id: "deal-2" }),
          ],
          error: null,
        });
      }
      if (fetchCount === 2) return firstRefetch.promise;
      return secondRefetch.promise;
    },
    moderateDealRpc: async ({ p_decision }) => ({
      data: p_decision === "approve" ? "approved" : "rejected",
      error: null,
    }),
  });

  const qc = makeQueryClient();
  const observer = new QueryObserver(qc, {
    queryKey: queryKeys.admin.moderation.list("admin-1", "queue"),
    queryFn: () => client.listModerationDeals("queue"),
  });
  const unsubscribe = observer.subscribe(() => {});

  await new Promise((r) => setTimeout(r, 0));
  assert.equal(observer.getCurrentResult().data?.length, 2);

  // Two rapid moderation actions trigger two overlapping invalidations.
  await client.moderateDeal("deal-1", "approve");
  const inv1 = queryInvalidations.moderationChanged(qc);

  await client.moderateDeal("deal-2", "reject", "Duplikat");
  const inv2 = queryInvalidations.moderationChanged(qc);

  // Even if the newer fetch resolves before the older refetch settles, latest state wins.
  secondRefetch.resolve({ data: [], error: null });
  firstRefetch.resolve({
    data: [makeModerationRow({ id: "deal-2" })],
    error: null,
  });

  await Promise.all([inv1, inv2]);
  assert.deepEqual(observer.getCurrentResult().data, []);

  unsubscribe();
  qc.clear();
});

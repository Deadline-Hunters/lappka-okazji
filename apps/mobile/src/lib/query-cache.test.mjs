import assert from "node:assert/strict";
import test from "node:test";

import { QueryClient } from "@tanstack/react-query";

import {
  clearQueryCache,
  queryInvalidations,
  queryKeys,
} from "./query-cache.ts";

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

test("private query keys are scoped to the signed-in user", () => {
  assert.notDeepEqual(queryKeys.profile("user-a"), queryKeys.profile("user-b"));
  assert.notDeepEqual(
    queryKeys.submissions("user-a"),
    queryKeys.submissions("user-b"),
  );
  assert.notDeepEqual(
    queryKeys.admin.users.list("user-a", "ola", "all"),
    queryKeys.admin.users.list("user-b", "ola", "all"),
  );
  assert.deepEqual(queryKeys.coupons.all, ["coupons"]);
  assert.notDeepEqual(
    queryKeys.coupons.list("user-a"),
    queryKeys.coupons.list("user-b"),
  );
  assert.deepEqual(queryKeys.coupons.list(undefined), ["coupons", "guest"]);
});

test("brand changes invalidate admin brands, admin coupons and public coupons", async () => {
  const queryClient = createQueryClient();
  const keys = [
    queryKeys.admin.brands.list("admin-a"),
    queryKeys.admin.coupons.list("admin-a"),
    queryKeys.coupons.all,
    queryKeys.admin.categories.list("admin-a"),
  ];
  keys.forEach((key) => queryClient.setQueryData(key, []));

  await queryInvalidations.brandChanged(queryClient);

  assert.equal(queryClient.getQueryState(keys[0])?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(keys[1])?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(keys[2])?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(keys[3])?.isInvalidated, false);
  queryClient.clear();
});

test("coupon changes invalidate admin and public coupon queries", async () => {
  const queryClient = createQueryClient();
  const adminKey = queryKeys.admin.coupons.list("admin-a");
  const publicKey = queryKeys.coupons.all;
  const unrelatedKey = queryKeys.admin.brands.list("admin-a");
  [adminKey, publicKey, unrelatedKey].forEach((key) =>
    queryClient.setQueryData(key, []),
  );

  await queryInvalidations.couponChanged(queryClient);

  assert.equal(queryClient.getQueryState(adminKey)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(publicKey)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(unrelatedKey)?.isInvalidated, false);
  queryClient.clear();
});

test("deal submission invalidates only the submitting user's profile and history", async () => {
  const queryClient = createQueryClient();
  const profileKey = queryKeys.profile("user-a");
  const submissionsKey = queryKeys.submissions("user-a");
  const otherProfileKey = queryKeys.profile("user-b");
  [profileKey, submissionsKey, otherProfileKey].forEach((key) =>
    queryClient.setQueryData(key, {}),
  );

  await queryInvalidations.dealSubmitted(queryClient, "user-a");

  assert.equal(queryClient.getQueryState(profileKey)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(submissionsKey)?.isInvalidated, true);
  assert.equal(
    queryClient.getQueryState(otherProfileKey)?.isInvalidated,
    false,
  );
  queryClient.clear();
});

test("admin refresh invalidates all admin queries and moderation changes only moderation", async () => {
  const queryClient = createQueryClient();
  const brandsKey = queryKeys.admin.brands.list("admin-a");
  const moderationKey = queryKeys.admin.moderation.list("admin-a", "queue");
  const publicKey = queryKeys.coupons.all;
  [brandsKey, moderationKey, publicKey].forEach((key) =>
    queryClient.setQueryData(key, []),
  );

  await queryInvalidations.admin(queryClient);
  assert.equal(queryClient.getQueryState(brandsKey)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(moderationKey)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(publicKey)?.isInvalidated, false);

  queryClient.clear();
  queryClient.setQueryData(moderationKey, []);
  queryClient.setQueryData(brandsKey, []);
  await queryInvalidations.moderationChanged(queryClient);
  assert.equal(queryClient.getQueryState(moderationKey)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(brandsKey)?.isInvalidated, false);
  queryClient.clear();
});

test("ban changes invalidate user and moderation lists; verification invalidates users", async () => {
  const queryClient = createQueryClient();
  const usersKey = queryKeys.admin.users.list("admin-a", "", "all");
  const moderationKey = queryKeys.admin.moderation.list("admin-a", "queue");
  [usersKey, moderationKey].forEach((key) => queryClient.setQueryData(key, []));

  await queryInvalidations.userBanChanged(queryClient);
  assert.equal(queryClient.getQueryState(usersKey)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(moderationKey)?.isInvalidated, true);

  queryClient.clear();
  queryClient.setQueryData(usersKey, []);
  queryClient.setQueryData(moderationKey, []);
  await queryInvalidations.userVerified(queryClient);
  assert.equal(queryClient.getQueryState(usersKey)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(moderationKey)?.isInvalidated, false);
  queryClient.clear();
});

test("logout cache clear removes public and private query data", () => {
  const queryClient = createQueryClient();
  const privateKey = queryKeys.profile("user-a");
  const publicKey = queryKeys.coupons.all;
  queryClient.setQueryData(privateKey, { email: "user@example.com" });
  queryClient.setQueryData(publicKey, []);

  clearQueryCache(queryClient);

  assert.equal(queryClient.getQueryData(privateKey), undefined);
  assert.equal(queryClient.getQueryData(publicKey), undefined);
});

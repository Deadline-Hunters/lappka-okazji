import assert from "node:assert/strict";
import test from "node:test";

import {
  getCouponPoolStatus,
  getGeneralPoolLimit,
  getReservedQuantity,
} from "./couponPool.ts";

test("getReservedQuantity matches SQL ceil(total * 0.10) rule with 0 for total <= 1", () => {
  assert.equal(getReservedQuantity(0), 0);
  assert.equal(getReservedQuantity(1), 0);
  assert.equal(getReservedQuantity(2), 1);
  assert.equal(getReservedQuantity(10), 1);
  assert.equal(getReservedQuantity(11), 2);
  assert.equal(getReservedQuantity(100), 10);
  assert.equal(getReservedQuantity(101), 11);

  assert.equal(getGeneralPoolLimit(100), 90);
  assert.equal(getGeneralPoolLimit(10), 9);
  assert.equal(getGeneralPoolLimit(1), 1);
});

test("getCouponPoolStatus returns general phase while general 90% pool remains", () => {
  assert.deepEqual(
    getCouponPoolStatus({
      totalQuantity: 100,
      claimedCount: 89,
      isClaimedByMe: false,
      isUserVerified: false,
    }),
    {
      remainingTotal: 11,
      remainingGeneral: 1,
      reservedQuantity: 10,
      phase: "general",
      canClaim: true,
    },
  );
});

test("getCouponPoolStatus locks the final 10% for unverified users and allows verified users", () => {
  assert.deepEqual(
    getCouponPoolStatus({
      totalQuantity: 100,
      claimedCount: 90,
      isClaimedByMe: false,
      isUserVerified: false,
    }),
    {
      remainingTotal: 10,
      remainingGeneral: 0,
      reservedQuantity: 10,
      phase: "reserved_verified",
      canClaim: false,
    },
  );

  assert.deepEqual(
    getCouponPoolStatus({
      totalQuantity: 100,
      claimedCount: 90,
      isClaimedByMe: false,
      isUserVerified: true,
    }),
    {
      remainingTotal: 10,
      remainingGeneral: 0,
      reservedQuantity: 10,
      phase: "reserved_verified",
      canClaim: true,
    },
  );
});

test("getCouponPoolStatus handles claimed and sold_out phases", () => {
  assert.equal(
    getCouponPoolStatus({
      totalQuantity: 10,
      claimedCount: 10,
      isClaimedByMe: true,
      isUserVerified: false,
    }).phase,
    "claimed",
  );

  const soldOut = getCouponPoolStatus({
    totalQuantity: 10,
    claimedCount: 10,
    isClaimedByMe: false,
    isUserVerified: true,
  });
  assert.equal(soldOut.phase, "sold_out");
  assert.equal(soldOut.canClaim, false);
  assert.equal(soldOut.remainingTotal, 0);
});

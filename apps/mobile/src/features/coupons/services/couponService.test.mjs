import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const MOCK_KEY = Symbol.for("kan91.couponService.supabase");

globalThis[MOCK_KEY] = {
  rpc: () => {
    throw new Error("Unexpected supabase.rpc() call");
  },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase") {
      return { url: "mock:coupon-supabase", shortCircuit: true };
    }
    if (specifier === "@/messages") {
      return {
        url: new URL("../../../messages/index.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (
      specifier.startsWith("./") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith("/messages/index.ts")
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:coupon-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan91.couponService.supabase");
export const supabase = {
  rpc: (...args) => globalThis[key].rpc(...args),
};`,
      };
    }
    return nextLoad(url, context);
  },
});

const { claimCoupon, fetchCoupons, mapClaimCouponError } =
  await import("./couponService.ts");
const { couponsMessages } = await import("../../../messages/index.ts");

test("fetchCoupons maps list_available_coupons rows including pool counts and masked codes", async () => {
  globalThis[MOCK_KEY] = {
    rpc: async (name) => {
      assert.equal(name, "list_available_coupons");
      return {
        data: [
          {
            id: "c-1",
            brand_name: "Costa",
            brand_logo_url: "",
            brand_logo_background: "#F3EDE3",
            category_label: "Kawa",
            category_emoji: "☕",
            title: "Kawa 2 za 1",
            description: "Opis",
            price: 9,
            old_price: 18,
            discount_label: "-50%",
            valid_until: null,
            total_quantity: 100,
            claimed_count: 90,
            reserved_quantity: 10,
            has_code: true,
            has_qr_code: false,
            is_claimed_by_me: false,
            code: null,
            qr_code: null,
          },
        ],
        error: null,
      };
    },
  };

  const coupons = await fetchCoupons();
  assert.equal(coupons.length, 1);
  assert.deepEqual(coupons[0], {
    id: "c-1",
    brandName: "Costa",
    brandLogoUrl: undefined,
    brandLogoBackground: "#F3EDE3",
    categoryLabel: "☕ Kawa",
    title: "Kawa 2 za 1",
    description: "Opis",
    price: 9,
    oldPrice: 18,
    discountLabel: "-50%",
    validUntil: undefined,
    code: undefined,
    qrCode: undefined,
    totalQuantity: 100,
    claimedCount: 90,
    reservedQuantity: 10,
    hasCode: true,
    hasQrCode: false,
    isClaimedByMe: false,
  });
});

test("claimCoupon calls claim_coupon RPC and returns revealed code and updated pool", async () => {
  globalThis[MOCK_KEY] = {
    rpc: (name, args) => {
      assert.equal(name, "claim_coupon");
      assert.deepEqual(args, { p_coupon_id: "c-1" });
      return {
        maybeSingle: async () => ({
          data: {
            coupon_id: "c-1",
            code: "KAWA50",
            qr_code: null,
            claimed_count: 91,
            total_quantity: 100,
          },
          error: null,
        }),
      };
    },
  };

  const result = await claimCoupon("c-1");
  assert.deepEqual(result, {
    couponId: "c-1",
    code: "KAWA50",
    qrCode: undefined,
    claimedCount: 91,
    totalQuantity: 100,
  });
});

test("mapClaimCouponError maps known DB errors to Polish messages", () => {
  assert.equal(
    mapClaimCouponError({
      code: "42501",
      message: "coupon reserved for verified users",
    }).message,
    couponsMessages.errors.claimReservedForVerified,
  );
  assert.equal(
    mapClaimCouponError({
      code: "22023",
      message: "coupon sold out",
    }).message,
    couponsMessages.errors.claimSoldOut,
  );
  assert.equal(
    mapClaimCouponError({
      code: "22023",
      message: "coupon expired",
    }).message,
    couponsMessages.errors.claimExpired,
  );
  assert.equal(
    mapClaimCouponError({
      code: "42501",
      message: "account is banned",
    }).message,
    couponsMessages.errors.claimAccountBanned,
  );
});

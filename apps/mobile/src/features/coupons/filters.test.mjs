import assert from "node:assert/strict";
import test from "node:test";

import { matchesQuery } from "../../lib/search.ts";
import {
  couponSearchFields,
  isEndingSoon,
  matchesCouponFilter,
} from "./filters.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-13T12:00:00.000Z").getTime();

function coupon(overrides = {}) {
  return {
    id: "coupon-1",
    brandName: "Żabka",
    categoryLabel: "🥪 Jedzenie",
    title: "Kawa za 1 zł",
    ...overrides,
  };
}

function expiresIn(days) {
  return new Date(NOW + days * DAY_MS).toISOString();
}

test("the all chip keeps coupons with and without a code or QR code", () => {
  const coupons = [
    coupon({ id: "plain" }),
    coupon({ id: "code", code: "KAWA10" }),
    coupon({ id: "qr", qrCode: "lappka://coupon/42" }),
  ];

  const visible = coupons.filter((item) =>
    matchesCouponFilter(item, "all", NOW),
  );

  assert.deepEqual(
    visible.map((item) => item.id),
    ["plain", "code", "qr"],
  );
});

test("the code chip keeps only coupons with a text code", () => {
  const coupons = [
    coupon({ id: "plain" }),
    coupon({ id: "empty", code: "" }),
    coupon({ id: "code", code: "KAWA10" }),
  ];

  const visible = coupons.filter((item) =>
    matchesCouponFilter(item, "code", NOW),
  );

  assert.deepEqual(
    visible.map((item) => item.id),
    ["code"],
  );
});

test("the QR chip keeps only coupons with a QR payload", () => {
  const coupons = [
    coupon({ id: "plain" }),
    coupon({ id: "code", code: "KAWA10" }),
    coupon({ id: "qr", qrCode: "lappka://coupon/42" }),
  ];

  const visible = coupons.filter((item) =>
    matchesCouponFilter(item, "qr", NOW),
  );

  assert.deepEqual(
    visible.map((item) => item.id),
    ["qr"],
  );
});

test("code and QR chips match unclaimed coupons via hasCode and hasQrCode", () => {
  const coupons = [
    coupon({ id: "plain", hasCode: false, hasQrCode: false }),
    coupon({ id: "unclaimed-code", hasCode: true, hasQrCode: false }),
    coupon({ id: "unclaimed-qr", hasCode: false, hasQrCode: true }),
  ];

  assert.deepEqual(
    coupons
      .filter((item) => matchesCouponFilter(item, "code", NOW))
      .map((item) => item.id),
    ["unclaimed-code"],
  );
  assert.deepEqual(
    coupons
      .filter((item) => matchesCouponFilter(item, "qr", NOW))
      .map((item) => item.id),
    ["unclaimed-qr"],
  );
});

test("ending soon keeps coupons that expire within a week", () => {
  const coupons = [
    coupon({ id: "soon", validUntil: expiresIn(6) }),
    coupon({ id: "boundary", validUntil: expiresIn(7) }),
    coupon({ id: "just-outside", validUntil: expiresIn(7.00001) }),
    coupon({ id: "later", validUntil: expiresIn(30) }),
    coupon({ id: "expired", validUntil: expiresIn(-1) }),
    coupon({ id: "no-date" }),
  ];

  const visible = coupons.filter((item) =>
    matchesCouponFilter(item, "ending_soon", NOW),
  );

  assert.deepEqual(
    visible.map((item) => item.id),
    ["soon", "boundary"],
  );
});

test("ending soon uses the provided clock", () => {
  const offer = coupon({ validUntil: expiresIn(3) });

  assert.equal(isEndingSoon(offer, NOW), true);
  assert.equal(isEndingSoon(offer, NOW + 4 * DAY_MS), false);
});

test("coupon search ignores Polish diacritics and matches every word", () => {
  const offer = coupon({ title: "Kawa za 1 zł" });

  assert.equal(matchesQuery(couponSearchFields(offer), "zabka kawa"), true);
  assert.equal(matchesQuery(couponSearchFields(offer), "zabka kino"), false);
});

test("coupon search covers text codes and QR payloads", () => {
  const offer = coupon({
    code: "LETO2026",
    qrCode: "lappka://coupon/42",
  });

  assert.equal(matchesQuery(couponSearchFields(offer), "leto"), true);
  assert.equal(matchesQuery(couponSearchFields(offer), "42"), true);
});

test("search and the selected chip narrow the list together", () => {
  const coupons = [
    coupon({ id: "coffee-code", title: "Kawa za 1 zł", code: "KAWA10" }),
    coupon({ id: "coffee-plain", title: "Kawa w promocji" }),
    coupon({ id: "cinema-code", title: "Bilet do kina", code: "KINO2" }),
  ];

  const visible = coupons.filter(
    (item) =>
      matchesQuery(couponSearchFields(item), "kawa") &&
      matchesCouponFilter(item, "code", NOW),
  );

  assert.deepEqual(
    visible.map((item) => item.id),
    ["coffee-code"],
  );
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateDiscountPercent,
  formatMemberSince,
  formatRelativeTime,
  getCategoryMeta,
} from "./formatters.ts";

function localIso(year, month, day, hour = 12, minute = 0, second = 0) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

function withTimezone(t, tz) {
  const hadTz = Object.prototype.hasOwnProperty.call(process.env, "TZ");
  const previousTz = process.env.TZ;
  process.env.TZ = tz;
  t.after(() => {
    if (hadTz) {
      process.env.TZ = previousTz;
    } else {
      delete process.env.TZ;
    }
  });
}

test("formatRelativeTime crosses calendar midnight as Wczoraj even after 2 minutes", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date(2026, 11, 10, 0, 1, 0),
  });
  assert.equal(formatRelativeTime(localIso(2026, 12, 9, 23, 59, 0)), "Wczoraj");
});

test("formatRelativeTime zero-pads early morning hours and minutes on same day", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date(2026, 11, 10, 18, 30, 0),
  });
  assert.equal(
    formatRelativeTime(localIso(2026, 12, 10, 0, 5, 0)),
    "Dziś, 00:05",
  );
});

test("formatRelativeTime treats future timestamps (clock skew) as Dziś", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date(2026, 11, 10, 10, 0, 0),
  });
  assert.equal(
    formatRelativeTime(localIso(2026, 12, 10, 14, 7, 0)),
    "Dziś, 14:07",
  );
  assert.equal(
    formatRelativeTime(localIso(2026, 12, 11, 8, 9, 0)),
    "Dziś, 08:09",
  );
});

test("formatRelativeTime switches from relative days to DD.MM.YYYY after 30 days", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date(2026, 11, 31, 12, 0, 0),
  });
  assert.equal(
    formatRelativeTime(localIso(2026, 12, 1, 9, 0, 0)),
    "30 dni temu",
  );
  assert.equal(
    formatRelativeTime(localIso(2026, 11, 30, 9, 0, 0)),
    "30.11.2026",
  );
  assert.equal(formatRelativeTime(localIso(2026, 1, 5, 9, 0, 0)), "05.01.2026");
});

test("formatRelativeTime handles year rollover, leap day and DST boundaries", async (t) => {
  await t.test("year rollover to Jan 1 is Wczoraj", (sub) => {
    sub.mock.timers.enable({
      apis: ["Date"],
      now: new Date(2027, 0, 1, 1, 0, 0),
    });
    assert.equal(
      formatRelativeTime(localIso(2026, 12, 31, 22, 0, 0)),
      "Wczoraj",
    );
  });

  await t.test("year rollover across 3 days", (sub) => {
    sub.mock.timers.enable({
      apis: ["Date"],
      now: new Date(2027, 0, 2, 12, 0, 0),
    });
    assert.equal(
      formatRelativeTime(localIso(2026, 12, 30, 12, 0, 0)),
      "3 dni temu",
    );
  });

  await t.test("leap day Feb 29 to Mar 1 is Wczoraj", (sub) => {
    sub.mock.timers.enable({
      apis: ["Date"],
      now: new Date(2024, 2, 1, 8, 0, 0),
    });
    assert.equal(
      formatRelativeTime(localIso(2024, 2, 29, 15, 0, 0)),
      "Wczoraj",
    );
  });

  await t.test("DST spring-forward 23h day is Wczoraj", (sub) => {
    withTimezone(sub, "Europe/Warsaw");
    assert.equal(
      (new Date(2026, 2, 30).getTime() - new Date(2026, 2, 29).getTime()) /
        (1000 * 60 * 60),
      23,
    );
    sub.mock.timers.enable({
      apis: ["Date"],
      now: new Date(2026, 2, 30, 12, 0, 0),
    });
    assert.equal(
      formatRelativeTime(localIso(2026, 3, 29, 12, 0, 0)),
      "Wczoraj",
    );
  });

  await t.test("DST fall-back 25h day is Wczoraj", (sub) => {
    withTimezone(sub, "Europe/Warsaw");
    assert.equal(
      (new Date(2026, 9, 26).getTime() - new Date(2026, 9, 25).getTime()) /
        (1000 * 60 * 60),
      25,
    );
    sub.mock.timers.enable({
      apis: ["Date"],
      now: new Date(2026, 9, 26, 12, 0, 0),
    });
    assert.equal(
      formatRelativeTime(localIso(2026, 10, 25, 12, 0, 0)),
      "Wczoraj",
    );
  });
});

test("formatRelativeTime returns empty string for invalid or empty inputs", () => {
  assert.equal(formatRelativeTime(""), "");
  assert.equal(formatRelativeTime("not-a-date"), "");
});

test("formatMemberSince formats all 12 Polish genitive months without leading zero on day", () => {
  const expectedMonths = [
    "stycznia",
    "lutego",
    "marca",
    "kwietnia",
    "maja",
    "czerwca",
    "lipca",
    "sierpnia",
    "września",
    "października",
    "listopada",
    "grudnia",
  ];

  expectedMonths.forEach((monthName, monthIndex) => {
    const iso = localIso(2026, monthIndex + 1, 1, 12, 0, 0);
    assert.equal(formatMemberSince(iso), `1 ${monthName} 2026`);
  });
});

test("formatMemberSince returns null when missing or invalid", () => {
  assert.equal(formatMemberSince(undefined), null);
  assert.equal(formatMemberSince(""), null);
  assert.equal(formatMemberSince("invalid-date"), null);
});

test("calculateDiscountPercent never treats null price as 0 (100% discount)", () => {
  assert.equal(calculateDiscountPercent(null, 100), null);
  assert.equal(calculateDiscountPercent(0, 25), 100);
});

test("calculateDiscountPercent returns null for invalid or non-discounted oldPrice", () => {
  assert.equal(calculateDiscountPercent(10, null), null);
  assert.equal(calculateDiscountPercent(10, undefined), null);
  assert.equal(calculateDiscountPercent(10, 0), null);
  assert.equal(calculateDiscountPercent(0, 0), null);
  assert.equal(calculateDiscountPercent(10, 10), null);
  assert.equal(calculateDiscountPercent(12, 10), null);
});

test("calculateDiscountPercent rounds edge ratios consistently", () => {
  assert.equal(calculateDiscountPercent(1, 3), 67);
  assert.equal(calculateDiscountPercent(2, 3), 33);
  assert.equal(calculateDiscountPercent(9.99, 10), 0);
});

test("getCategoryMeta lets title keywords override broader category", () => {
  assert.equal(
    getCategoryMeta("jedzenie", "Kawa mrożona").iconName,
    "cafe-outline",
  );
  assert.equal(
    getCategoryMeta("jedzenie", "Pizza Margherita").iconName,
    "pizza-outline",
  );
  assert.equal(
    getCategoryMeta("jedzenie", "Deser lodowy").iconName,
    "ice-cream-outline",
  );
  assert.equal(
    getCategoryMeta("jedzenie", "Lody rzemieślnicze").iconName,
    "ice-cream-outline",
  );
});

test("getCategoryMeta is case-insensitive and falls back to pricetag-outline", () => {
  assert.equal(getCategoryMeta("MODA").iconName, "shirt-outline");
  assert.equal(getCategoryMeta("ELEKTRONIKA").iconName, "headset-outline");
  assert.equal(getCategoryMeta("Rozrywka").iconName, "ticket-outline");
  assert.equal(getCategoryMeta("nieznana").iconName, "pricetag-outline");
  assert.equal(getCategoryMeta("", undefined).iconName, "pricetag-outline");
});

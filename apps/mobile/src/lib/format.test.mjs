import assert from "node:assert/strict";
import test from "node:test";

import { formatHunters, formatPrice, formatTimeAgo } from "./format.ts";

test("formatPrice formats PLN with comma decimal separator and 2 decimals", () => {
  assert.equal(formatPrice(0), "0,00 zł");
  assert.equal(formatPrice(9.5), "9,50 zł");
  assert.equal(formatPrice(12.999), "13,00 zł");
  assert.equal(formatPrice(1000), "1000,00 zł");
});

test("formatTimeAgo covers sub-minute, clock skew, minutes, hours, 1 day, and multiple days", (t) => {
  const nowMs = Date.parse("2026-12-10T12:00:00.000Z");

  assert.equal(
    formatTimeAgo(new Date(nowMs).toISOString(), nowMs),
    "przed chwilą",
  );
  assert.equal(
    formatTimeAgo(new Date(nowMs - 59_000).toISOString(), nowMs),
    "przed chwilą",
  );
  assert.equal(
    formatTimeAgo(new Date(nowMs + 120_000).toISOString(), nowMs),
    "przed chwilą",
  );

  assert.equal(
    formatTimeAgo(new Date(nowMs - 60_000).toISOString(), nowMs),
    "1 min temu",
  );
  assert.equal(
    formatTimeAgo(new Date(nowMs - 59 * 60_000).toISOString(), nowMs),
    "59 min temu",
  );

  assert.equal(
    formatTimeAgo(new Date(nowMs - 60 * 60_000).toISOString(), nowMs),
    "1 godz. temu",
  );
  assert.equal(
    formatTimeAgo(new Date(nowMs - 23 * 60 * 60_000).toISOString(), nowMs),
    "23 godz. temu",
  );

  assert.equal(
    formatTimeAgo(new Date(nowMs - 24 * 60 * 60_000).toISOString(), nowMs),
    "1 dzień temu",
  );
  assert.equal(
    formatTimeAgo(new Date(nowMs - 47 * 60 * 60_000).toISOString(), nowMs),
    "1 dzień temu",
  );
  assert.equal(
    formatTimeAgo(new Date(nowMs - 48 * 60 * 60_000).toISOString(), nowMs),
    "2 dni temu",
  );
  assert.equal(
    formatTimeAgo(new Date(nowMs - 30 * 24 * 60 * 60_000).toISOString(), nowMs),
    "30 dni temu",
  );

  t.mock.timers.enable({ apis: ["Date"], now: nowMs });
  assert.equal(
    formatTimeAgo(new Date(nowMs - 5 * 60_000).toISOString()),
    "5 min temu",
  );
});

test("formatHunters distinguishes accusative singular from plural", () => {
  assert.equal(formatHunters(0), "0 łowców");
  assert.equal(formatHunters(1), "1 łowcę");
  assert.equal(formatHunters(2), "2 łowców");
  assert.equal(formatHunters(5), "5 łowców");
  assert.equal(formatHunters(21), "21 łowców");
});

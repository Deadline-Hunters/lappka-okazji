import assert from "node:assert/strict";
import test from "node:test";

import { formatValidity } from "./format.ts";

test("the validity badge pads a single-digit day and month", () => {
  assert.equal(formatValidity("2026-01-05T12:00:00"), "Ważne do 05.01");
});

test("the validity badge shows the expiry day and month", () => {
  assert.equal(formatValidity("2026-12-24T23:59:00"), "Ważne do 24.12");
});

test("missing or invalid dates hide the validity badge", () => {
  assert.equal(formatValidity(), null);
  assert.equal(formatValidity("not-a-date"), null);
});

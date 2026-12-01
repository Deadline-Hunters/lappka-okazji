import assert from "node:assert/strict";
import test from "node:test";

import { toSubmissionStatus } from "./submissionStatus.ts";

const now = new Date("2026-12-01T12:00:00.000Z");
const past = "2026-11-30T12:00:00.000Z";
const future = "2026-12-02T12:00:00.000Z";

test("approved deal before its end date is active", () => {
  assert.equal(toSubmissionStatus("approved", future, now), "active");
});

test("approved deal without an end date is active", () => {
  assert.equal(toSubmissionStatus("approved", null, now), "active");
});

test("reported deal that is still on the map counts as active", () => {
  assert.equal(toSubmissionStatus("in_moderation", future, now), "active");
});

test("approved deal past its end date is expired", () => {
  assert.equal(toSubmissionStatus("approved", past, now), "expired");
  assert.equal(toSubmissionStatus("in_moderation", past, now), "expired");
});

test("deal ending exactly now is expired", () => {
  assert.equal(
    toSubmissionStatus("approved", now.toISOString(), now),
    "expired",
  );
});

test("pending and hidden deals are in review", () => {
  assert.equal(toSubmissionStatus("pending", future, now), "in_review");
  assert.equal(toSubmissionStatus("needs_approval", past, now), "in_review");
});

test("rejected wins over expiry", () => {
  assert.equal(toSubmissionStatus("rejected", past, now), "rejected");
  assert.equal(toSubmissionStatus("rejected", null, now), "rejected");
});

test("unparseable end date does not mark the deal as expired", () => {
  assert.equal(toSubmissionStatus("approved", "not-a-date", now), "active");
});

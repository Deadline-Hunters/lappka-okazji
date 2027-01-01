import assert from "node:assert/strict";
import test from "node:test";

import {
  formatNetVotes,
  getVerificationProgress,
  VERIFICATION_NET_VOTES_THRESHOLD,
} from "./verificationProgress.ts";

test("formatNetVotes prefixes positive values with plus sign", () => {
  assert.equal(formatNetVotes(1000), "+1000");
  assert.equal(formatNetVotes(1), "+1");
  assert.equal(formatNetVotes(0), "0");
  assert.equal(formatNetVotes(-12), "-12");
});

test("getVerificationProgress clamps negative scores and reports full remaining", () => {
  const progress = getVerificationProgress(-25, false);
  assert.deepEqual(progress, {
    threshold: VERIFICATION_NET_VOTES_THRESHOLD,
    netVotes: -25,
    formattedNetVotes: "-25",
    progressRatio: 0,
    remainingVotes: 1025,
    isVerified: false,
    isManualOverride: false,
  });
});

test("getVerificationProgress tracks zero and near-threshold progress", () => {
  assert.deepEqual(getVerificationProgress(0, false), {
    threshold: 1000,
    netVotes: 0,
    formattedNetVotes: "0",
    progressRatio: 0,
    remainingVotes: 1000,
    isVerified: false,
    isManualOverride: false,
  });

  assert.deepEqual(getVerificationProgress(999, false), {
    threshold: 1000,
    netVotes: 999,
    formattedNetVotes: "+999",
    progressRatio: 0.999,
    remainingVotes: 1,
    isVerified: false,
    isManualOverride: false,
  });
});

test("getVerificationProgress marks automatic verification at and above +1000", () => {
  assert.deepEqual(getVerificationProgress(1000, true), {
    threshold: 1000,
    netVotes: 1000,
    formattedNetVotes: "+1000",
    progressRatio: 1,
    remainingVotes: 0,
    isVerified: true,
    isManualOverride: false,
  });

  assert.deepEqual(getVerificationProgress(1450, true), {
    threshold: 1000,
    netVotes: 1450,
    formattedNetVotes: "+1450",
    progressRatio: 1,
    remainingVotes: 0,
    isVerified: true,
    isManualOverride: false,
  });
});

test("getVerificationProgress detects manual admin override in both directions", () => {
  const manualVerified = getVerificationProgress(120, true);
  assert.equal(manualVerified.isVerified, true);
  assert.equal(manualVerified.isManualOverride, true);
  assert.equal(manualVerified.remainingVotes, 880);
  assert.equal(manualVerified.progressRatio, 0.12);

  const manualRevoked = getVerificationProgress(1050, false);
  assert.equal(manualRevoked.isVerified, false);
  assert.equal(manualRevoked.isManualOverride, true);
  assert.equal(manualRevoked.remainingVotes, 0);
  assert.equal(manualRevoked.progressRatio, 1);
});

test("getVerificationProgress normalizes non-finite values to zero", () => {
  const progress = getVerificationProgress(Number.NaN, false);
  assert.equal(progress.netVotes, 0);
  assert.equal(progress.progressRatio, 0);
  assert.equal(progress.remainingVotes, 1000);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  clearLiveDealsCache,
  createDealsCache,
  getLiveDealsState,
  recordSubmittedDeal,
} from "./dealsCache.ts";

const CENTER_A = { latitude: 50.0617, longitude: 19.9373 };
const CENTER_B = { latitude: 50.08, longitude: 19.96 };
const CENTER_A_NEARBY = { latitude: 50.0618, longitude: 19.9374 };
const MIN_REFETCH_DISTANCE_METERS = 300;
const ERROR_MESSAGE = "Failed to load deals";

function approxDistanceMeters(a, b) {
  const latDiff = (a.latitude - b.latitude) * 111_000;
  const lngDiff = (a.longitude - b.longitude) * 71_500;
  return Math.hypot(latDiff, lngDiff);
}

function makeDeal(id, title = `Deal ${id}`, overrides = {}) {
  return {
    id,
    title,
    storeName: "Test Store",
    address: "Test Address",
    category: "inne",
    location: CENTER_A,
    validUntil: null,
    createdAt: "2026-12-08T12:00:00.000Z",
    confirmations: 0,
    denials: 0,
    ...overrides,
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("newer request wins when an older request resolves later", async () => {
  const cache = createDealsCache();
  const deferreds = [];
  const signals = [];
  const loadCalls = [];
  let listenerCalls = 0;

  const unsubscribe = cache.subscribe(() => {
    listenerCalls += 1;
  });

  const load = (center, signal) => {
    const deferred = createDeferred();
    deferreds.push(deferred);
    signals.push(signal);
    loadCalls.push(center);
    return deferred.promise;
  };

  const firstPromise = cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });

  const secondPromise = cache.fetch(CENTER_B, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });

  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, false);

  const dealA = makeDeal("a1", "Stale A");
  const dealB = makeDeal("b1", "Fresh B");

  deferreds[1].resolve([dealB]);
  const secondResult = await secondPromise;
  assert.deepEqual(secondResult, [dealB]);
  assert.deepEqual(cache.getState(), {
    deals: [dealB],
    isLoading: false,
    error: null,
  });

  const notificationsAfterSecond = listenerCalls;
  deferreds[0].resolve([dealA]);
  const firstResult = await firstPromise;

  assert.deepEqual(firstResult, [dealB]);
  assert.equal(listenerCalls, notificationsAfterSecond);
  assert.deepEqual(cache.getState(), {
    deals: [dealB],
    isLoading: false,
    error: null,
  });

  // Confirm lastFetchedCenter stayed CENTER_B (non-forced fetch at CENTER_B hits cache).
  const cachedResult = await cache.fetch(CENTER_B, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });
  assert.deepEqual(cachedResult, [dealB]);
  assert.equal(loadCalls.length, 2);

  unsubscribe();
});

test("older request resolving first does not commit or end loading while newer request is pending", async () => {
  const cache = createDealsCache();
  const deferreds = [];

  const load = () => {
    const deferred = createDeferred();
    deferreds.push(deferred);
    return deferred.promise;
  };

  const firstPromise = cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });

  const secondPromise = cache.fetch(CENTER_B, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });

  const dealA = makeDeal("a1", "Stale A");
  const dealB = makeDeal("b1", "Fresh B");

  deferreds[0].resolve([dealA]);
  const firstResult = await firstPromise;
  assert.deepEqual(firstResult, []);
  assert.deepEqual(cache.getState(), {
    deals: [],
    isLoading: true,
    error: null,
  });

  deferreds[1].resolve([dealB]);
  const secondResult = await secondPromise;
  assert.deepEqual(secondResult, [dealB]);
  assert.deepEqual(cache.getState(), {
    deals: [dealB],
    isLoading: false,
    error: null,
  });
});

test("older request failing does not overwrite newer result or invoke onError", async () => {
  const cache = createDealsCache();
  const deferreds = [];
  const errors = [];

  const load = () => {
    const deferred = createDeferred();
    deferreds.push(deferred);
    return deferred.promise;
  };

  const firstPromise = cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
    onError: (err) => errors.push(err),
  });

  const secondPromise = cache.fetch(CENTER_B, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
    onError: (err) => errors.push(err),
  });

  const dealB = makeDeal("b1", "Fresh B");
  deferreds[1].resolve([dealB]);
  await secondPromise;

  deferreds[0].reject(new Error("aborted or failed late"));
  const firstResult = await firstPromise;

  assert.deepEqual(firstResult, [dealB]);
  assert.deepEqual(errors, []);
  assert.deepEqual(cache.getState(), {
    deals: [dealB],
    isLoading: false,
    error: null,
  });
});

test("forced refresh supersedes an in-flight request for the same center", async () => {
  const cache = createDealsCache();
  const deferreds = [];
  const signals = [];

  const load = (_center, signal) => {
    const deferred = createDeferred();
    deferreds.push(deferred);
    signals.push(signal);
    return deferred.promise;
  };

  const firstPromise = cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });

  const forcedPromise = cache.fetch(CENTER_A, {
    force: true,
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });

  assert.equal(deferreds.length, 2);
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, false);

  const staleDeal = makeDeal("stale", "Stale");
  const freshDeal = makeDeal("fresh", "Fresh");

  deferreds[1].resolve([freshDeal]);
  await forcedPromise;

  deferreds[0].resolve([staleDeal]);
  await firstPromise;

  assert.deepEqual(cache.getState(), {
    deals: [freshDeal],
    isLoading: false,
    error: null,
  });
});

test("concurrent non-forced requests within minRefetchDistanceMeters share the in-flight request", async () => {
  const cache = createDealsCache();
  const deferred = createDeferred();
  let loadCount = 0;

  const load = () => {
    loadCount += 1;
    return deferred.promise;
  };

  const p1 = cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });

  const p2 = cache.fetch(CENTER_A_NEARBY, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
  });

  assert.equal(loadCount, 1);

  const deal = makeDeal("d1");
  deferred.resolve([deal]);

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(r1, [deal]);
  assert.deepEqual(r2, [deal]);
});

test("clear and recordSubmittedDeal invalidate older in-flight requests", async () => {
  const cache = createDealsCache();

  // Case 1: clear() invalidates an in-flight fetch.
  const clearDeferred = createDeferred();
  let clearSignal;
  const clearFetchPromise = cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load: (_center, signal) => {
      clearSignal = signal;
      return clearDeferred.promise;
    },
    errorMessage: ERROR_MESSAGE,
  });

  cache.clear();
  assert.equal(clearSignal.aborted, true);

  clearDeferred.resolve([makeDeal("stale-after-clear")]);
  await clearFetchPromise;

  assert.deepEqual(cache.getState(), {
    deals: [],
    isLoading: true,
    error: null,
  });

  // Case 2: recordSubmittedDeal() invalidates an in-flight fetch.
  const submitDeferred = createDeferred();
  let submitSignal;
  const submitFetchPromise = cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load: (_center, signal) => {
      submitSignal = signal;
      return submitDeferred.promise;
    },
    errorMessage: ERROR_MESSAGE,
  });

  const submittedDeal = makeDeal("submitted", "Just Published");
  cache.recordSubmittedDeal(submittedDeal);
  assert.equal(submitSignal.aborted, true);

  submitDeferred.resolve([makeDeal("stale-before-submit")]);
  await submitFetchPromise;

  assert.deepEqual(cache.getState(), {
    deals: [submittedDeal],
    isLoading: false,
    error: null,
  });
});

test("fetched chain branches with the same deal id are kept separate", async () => {
  const cache = createDealsCache();
  const branchA = makeDeal("chain", "Chain", { locationId: "branch-a" });
  const branchB = makeDeal("chain", "Chain", { locationId: "branch-b" });

  const result = await cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load: async () => [branchA, branchB],
    errorMessage: ERROR_MESSAGE,
  });

  assert.deepEqual(result, [branchA, branchB]);
  assert.deepEqual(cache.getState(), {
    deals: [branchA, branchB],
    isLoading: false,
    error: null,
  });
});

test("recordSubmittedDeal replaces only its own branch", async () => {
  const cache = createDealsCache();
  const branchA = makeDeal("chain", "Chain A", { locationId: "branch-a" });
  const branchB = makeDeal("chain", "Chain B", { locationId: "branch-b" });

  await cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load: async () => [branchA, branchB],
    errorMessage: ERROR_MESSAGE,
  });

  const updatedA = { ...branchA, title: "Updated A" };
  cache.recordSubmittedDeal(updatedA);

  assert.deepEqual(cache.getState(), {
    deals: [updatedA, branchB],
    isLoading: false,
    error: null,
  });
});

test("a submitted custom location yields to the fetched location id", async () => {
  const cache = createDealsCache();
  const optimistic = makeDeal("custom", "Custom", { locationId: undefined });
  const persisted = makeDeal("custom", "Custom", { locationId: "loc-1" });

  cache.recordSubmittedDeal(optimistic);
  assert.deepEqual(cache.getState().deals, [optimistic]);

  await cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load: async () => [persisted],
    errorMessage: ERROR_MESSAGE,
  });

  assert.deepEqual(cache.getState(), {
    deals: [persisted],
    isLoading: false,
    error: null,
  });
});

test("shared singleton helpers record and clear live deals state", () => {
  clearLiveDealsCache();
  const deal = makeDeal("singleton-1", "Singleton Deal");
  recordSubmittedDeal(deal);
  assert.deepEqual(getLiveDealsState(), {
    deals: [deal],
    isLoading: false,
    error: null,
  });

  clearLiveDealsCache();
  assert.deepEqual(getLiveDealsState(), {
    deals: [],
    isLoading: true,
    error: null,
  });
});

test("tracks superseded request count and invokes onSuperseded with diagnostics", async () => {
  const cache = createDealsCache();
  const supersededEvents = [];
  const deferreds = [];

  const load = () => {
    const deferred = createDeferred();
    deferreds.push(deferred);
    return deferred.promise;
  };

  assert.equal(cache.getSupersededCount(), 0);

  // 1. Superseded by a newer fetch (resolves late)
  const p1 = cache.fetch(CENTER_A, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
    onSuperseded: (info) => supersededEvents.push(info),
  });

  // 2. Superseded by a forced refresh (rejects late)
  const p2 = cache.fetch(CENTER_B, {
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
    onSuperseded: (info) => supersededEvents.push(info),
  });

  const p3 = cache.fetch(CENTER_B, {
    force: true,
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters: approxDistanceMeters,
    load,
    errorMessage: ERROR_MESSAGE,
    onSuperseded: (info) => supersededEvents.push(info),
  });

  deferreds[2].resolve([makeDeal("fresh")]);
  await p3;

  deferreds[0].resolve([makeDeal("stale-resolve")]);
  await p1;

  deferreds[1].reject(new Error("aborted"));
  await p2;

  assert.equal(cache.getSupersededCount(), 2);
  assert.deepEqual(supersededEvents, [
    {
      requestId: 1,
      activeRequestId: 3,
      center: CENTER_A,
      aborted: true,
    },
    {
      requestId: 2,
      activeRequestId: 3,
      center: CENTER_B,
      aborted: true,
    },
  ]);

  // 3. Clear resets supersededCount after settled fetches
  cache.clear();
  assert.equal(cache.getSupersededCount(), 0);
});

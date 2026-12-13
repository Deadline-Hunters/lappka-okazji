import assert from "node:assert/strict";
import test from "node:test";

import { discountPercent, isFresh } from "./types.ts";

function makeDeal(overrides = {}) {
  return {
    id: "deal-1",
    title: "Kawa przelewowa",
    storeName: "Kawiarnia",
    address: "Rynek 1",
    category: "kawa",
    location: { latitude: 50.0617, longitude: 19.9373 },
    validUntil: null,
    createdAt: "2026-12-10T12:00:00.000Z",
    confirmations: 0,
    denials: 0,
    ...overrides,
  };
}

test("isFresh enforces strict < 60 minute window, handles clock skew, invalid dates, and default Date.now()", (t) => {
  const nowMs = Date.parse("2026-12-10T13:00:00.000Z");
  const oneHourMs = 60 * 60 * 1000;

  assert.equal(
    isFresh(makeDeal({ createdAt: new Date(nowMs).toISOString() }), nowMs),
    true,
  );
  assert.equal(
    isFresh(
      makeDeal({ createdAt: new Date(nowMs - (oneHourMs - 1)).toISOString() }),
      nowMs,
    ),
    true,
  );
  assert.equal(
    isFresh(
      makeDeal({ createdAt: new Date(nowMs - oneHourMs).toISOString() }),
      nowMs,
    ),
    false,
  );
  assert.equal(
    isFresh(
      makeDeal({
        createdAt: new Date(nowMs - oneHourMs - 60_000).toISOString(),
      }),
      nowMs,
    ),
    false,
  );
  assert.equal(
    isFresh(
      makeDeal({ createdAt: new Date(nowMs + 5 * 60_000).toISOString() }),
      nowMs,
    ),
    true,
  );
  assert.equal(
    isFresh(makeDeal({ createdAt: "not-an-iso-date" }), nowMs),
    false,
  );

  t.mock.timers.enable({ apis: ["Date"], now: nowMs });
  assert.equal(
    isFresh(
      makeDeal({ createdAt: new Date(nowMs - 30 * 60_000).toISOString() }),
    ),
    true,
  );
  assert.equal(
    isFresh(makeDeal({ createdAt: new Date(nowMs - oneHourMs).toISOString() })),
    false,
  );
});

test("discountPercent handles price 0 (Gratis), guards null/undefined price, invalid oldPrice, and rounding", () => {
  assert.equal(discountPercent(makeDeal({ price: 0, oldPrice: 20 })), 100);
  assert.equal(
    discountPercent(makeDeal({ price: undefined, oldPrice: 20 })),
    null,
  );
  assert.equal(discountPercent(makeDeal({ price: null, oldPrice: 20 })), null);
  assert.equal(
    discountPercent(makeDeal({ price: 10, oldPrice: undefined })),
    null,
  );
  assert.equal(discountPercent(makeDeal({ price: 0, oldPrice: 0 })), null);
  assert.equal(discountPercent(makeDeal({ price: 15, oldPrice: 15 })), null);
  assert.equal(discountPercent(makeDeal({ price: 20, oldPrice: 15 })), null);

  assert.equal(discountPercent(makeDeal({ price: 10, oldPrice: 30 })), 67);
  assert.equal(discountPercent(makeDeal({ price: 15, oldPrice: 20 })), 25);
  assert.equal(discountPercent(makeDeal({ price: 9.99, oldPrice: 10 })), 0);
});

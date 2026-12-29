import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const srcUrl = new URL("../../", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromTs = context.parentURL?.endsWith(".ts");
    if (specifier.startsWith("@/") || (fromTs && specifier.startsWith("."))) {
      const base = specifier.startsWith("@/")
        ? new URL(specifier.slice(2), srcUrl)
        : new URL(specifier, context.parentURL);
      for (const candidate of [`${base.href}.ts`, `${base.href}/index.ts`]) {
        if (existsSync(fileURLToPath(candidate))) {
          return { url: candidate, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  DUPLICATE_DEAL_RADIUS_METERS,
  areSimilarDealTitles,
  dealProductTokensMatch,
  findDuplicateDealInList,
  normalizeDealProductTokens,
} = await import("./duplicateDeal.ts");

const BASE_LAT = 50.0617;
const BASE_LNG = 19.9373;
const NOW = Date.parse("2026-12-29T12:00:00.000Z");

function offsetMetersNorth(meters) {
  return {
    latitude: BASE_LAT + meters / 111_195,
    longitude: BASE_LNG,
  };
}

function deal(overrides = {}) {
  return {
    id: "deal-1",
    title: "Kawa mrożona -30%",
    storeName: "Kawiarnia Rynek",
    address: "Rynek Główny 1",
    locationId: "store-1",
    category: "kawa",
    location: { latitude: BASE_LAT, longitude: BASE_LNG },
    price: 9.99,
    validUntil: null,
    createdAt: "2026-12-29T10:00:00.000Z",
    confirmations: 2,
    denials: 0,
    ...overrides,
  };
}

test("normalizeDealProductTokens strips Polish diacritics, prices, discounts and promo words", () => {
  assert.deepEqual(
    normalizeDealProductTokens("Promocja: kawa mrożona -30% za 9,99 zł!"),
    ["kawa", "mrozona"],
  );
  assert.deepEqual(
    normalizeDealProductTokens("Lody rzemieślnicze 500 ml 25% taniej"),
    ["500ml", "lody", "rzemieslnicze"],
  );
  assert.deepEqual(normalizeDealProductTokens("Mleko Łaciate 2%"), [
    "2",
    "laciate",
    "mleko",
  ]);
  assert.deepEqual(normalizeDealProductTokens("Promocja gratis"), [
    "gratis",
    "promocja",
  ]);
});

test("dealProductTokensMatch allows minor Polish inflection while keeping numbers exact", () => {
  assert.equal(dealProductTokensMatch("mrozona", "mrozonej"), true);
  assert.equal(dealProductTokensMatch("czekoladowa", "czekoladowe"), true);
  assert.equal(dealProductTokensMatch("500ml", "500ml"), true);
  assert.equal(dealProductTokensMatch("500ml", "330ml"), false);
  assert.equal(dealProductTokensMatch("kawa", "kasa"), false);
  assert.equal(dealProductTokensMatch("kawa", "kawe"), false);
});

test("areSimilarDealTitles matches same product with different promo phrasing and rejects distinct variants", () => {
  assert.equal(
    areSimilarDealTitles(
      "Kawa mrożona -30%",
      "Promocja: kawa mrożona za 9,99 zł",
    ),
    true,
  );
  assert.equal(
    areSimilarDealTitles(
      "Lody rzemieślnicze Marletto 500 ml",
      "Lody rzemieślnicze Marletto 500ml -33%",
    ),
    true,
  );
  assert.equal(areSimilarDealTitles("Sok jabłkowy", "Sok pomarańczowy"), false);
  assert.equal(
    areSimilarDealTitles("Mleko Łaciate 2%", "Mleko Łaciate 3,2%"),
    false,
  );
  assert.equal(
    areSimilarDealTitles(
      "Sok tłoczony jabłkowy 1l",
      "Sok tłoczony pomarańczowy 1l",
    ),
    false,
  );
});

test("findDuplicateDealInList enforces 10 m radius, ignores expired deals, and matches store/chain/50 m name", () => {
  assert.equal(DUPLICATE_DEAL_RADIUS_METERS, 10);

  const active = deal({
    id: "active-1",
    title: "Kawa mrożona -30%",
    location: offsetMetersNorth(0),
    validUntil: "2026-12-30T23:59:59.000Z",
  });
  const expired = deal({
    id: "expired-1",
    title: "Herbata zimowa -20%",
    location: offsetMetersNorth(0),
    validUntil: "2026-12-28T23:59:59.000Z",
  });
  const chainDeal = deal({
    id: "chain-1",
    title: "Rogaliki maślane -25%",
    locationId: "other-branch",
    brandId: "brand-b",
    location: offsetMetersNorth(500),
  });

  // Inside 10 m with different store name -> duplicate.
  assert.equal(
    findDuplicateDealInList(
      {
        title: "Promocja kawa mrożona za 8 zł",
        location: offsetMetersNorth(9.5),
        storeName: "Inny lokal",
      },
      [active, expired, chainDeal],
      { now: NOW },
    )?.id,
    "active-1",
  );

  // Outside 10 m with different store name -> allowed.
  assert.equal(
    findDuplicateDealInList(
      {
        title: "Promocja kawa mrożona za 8 zł",
        location: offsetMetersNorth(15),
        storeName: "Inny lokal",
      },
      [active, expired, chainDeal],
      { now: NOW },
    ),
    null,
  );

  // Same custom store name within 50 m -> duplicate (mirrors submit_deal 50 m snap).
  assert.equal(
    findDuplicateDealInList(
      {
        title: "Kawa mrożona",
        location: offsetMetersNorth(40),
        storeName: "kawiarnia rynek",
      },
      [active, expired, chainDeal],
      { now: NOW },
    )?.id,
    "active-1",
  );

  // Expired deal is ignored.
  assert.equal(
    findDuplicateDealInList(
      {
        title: "Herbata zimowa",
        location: offsetMetersNorth(0),
        locationId: "store-1",
      },
      [active, expired, chainDeal],
      { now: NOW },
    ),
    null,
  );

  // Active chain deal blocks duplicate chain submission from another branch.
  assert.equal(
    findDuplicateDealInList(
      {
        title: "Rogaliki maślane 25% taniej",
        location: offsetMetersNorth(0),
        locationId: "branch-2",
        chainBrandId: "brand-b",
      },
      [active, expired, chainDeal],
      { now: NOW },
    )?.id,
    "chain-1",
  );
});

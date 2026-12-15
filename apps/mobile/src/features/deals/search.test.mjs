import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/search") {
      return {
        url: new URL("../../lib/search.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (specifier === "./types" && context.parentURL?.endsWith("/search.ts")) {
      return nextResolve("./types.ts", context);
    }
    return nextResolve(specifier, context);
  },
});

const { matchesDealSearch } = await import("./search.ts");
const { matchesQuery, normalizeText } = await import("../../lib/search.ts");

function makeDeal(overrides = {}) {
  return {
    id: "deal-1",
    title: "Świeże pączki z marmoladą",
    description: "Ciepłe wypieki od rana",
    storeName: "Żabka",
    address: "ul. Łódzka 15",
    category: "jedzenie",
    location: { latitude: 50.0617, longitude: 19.9373 },
    validUntil: null,
    createdAt: "2026-12-10T12:00:00.000Z",
    confirmations: 0,
    denials: 0,
    ...overrides,
  };
}

test("normalizeText lowercases and folds all Polish diacritics", () => {
  assert.equal(normalizeText("ąćęłńóśźż"), "acelnoszz");
  assert.equal(normalizeText("ĄĆĘŁŃÓŚŹŻ"), "acelnoszz");
  assert.equal(normalizeText("Zażółć gęślą jaźń"), "zazolc gesla jazn");
});

test("matchesQuery handles blank queries, null/undefined fields, and multi-word matching", () => {
  assert.equal(matchesQuery([null, undefined, "Kawa"], ""), true);
  assert.equal(matchesQuery([null, undefined, "Kawa"], "   \t\n "), true);
  assert.equal(matchesQuery([null, undefined, "Kawa"], "null"), false);
  assert.equal(matchesQuery([null, undefined, "Kawa"], "undefined"), false);
  assert.equal(
    matchesQuery(["Kawa przelewowa", null, "Kraków"], "kawa krakow"),
    true,
  );
  assert.equal(
    matchesQuery(["Kawa przelewowa", "Kraków"], "kawa warszawa"),
    false,
  );
});

test("matchesDealSearch matches across title, description, store, address, and category without diacritics", () => {
  const deal = makeDeal();

  assert.equal(matchesDealSearch(deal, ""), true);
  assert.equal(matchesDealSearch(deal, "   "), true);
  assert.equal(matchesDealSearch(deal, "zabka"), true);
  assert.equal(matchesDealSearch(deal, "lodzka"), true);
  assert.equal(matchesDealSearch(deal, "swieze paczki"), true);
  assert.equal(matchesDealSearch(deal, "zabka jedzenie cieple lodz"), true);
  assert.equal(matchesDealSearch(deal, "zabka jedzenie nieistniejace"), false);

  const serviceDeal = makeDeal({
    title: "Wydruk A4",
    description: undefined,
    storeName: "Punkt Ksero",
    address: "",
    category: "uslugi",
  });
  assert.equal(matchesDealSearch(serviceDeal, "uslugi ksero"), true);
  assert.equal(matchesDealSearch(serviceDeal, "undefined"), false);
});

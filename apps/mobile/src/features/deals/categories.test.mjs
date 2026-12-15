import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "./types" &&
      context.parentURL?.endsWith("/categories.ts")
    ) {
      return nextResolve("./types.ts", context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  categoryFilterOptions,
  categoryFilterSuffix,
  matchesCategory,
  quickCategoryOptions,
} = await import("./categories.ts");
const { CATEGORIES } = await import("./types.ts");

function makeDeal(id, category) {
  return {
    id,
    title: `Deal ${id}`,
    storeName: "Sklep",
    address: "Adres 1",
    category,
    location: { latitude: 50.06, longitude: 19.93 },
    validUntil: null,
    createdAt: "2026-12-10T12:00:00.000Z",
    confirmations: 0,
    denials: 0,
  };
}

test("categoryFilterOptions returns all categories and includes favorites only when hasFavorites is true", () => {
  const withoutFavs = categoryFilterOptions(false);
  assert.deepEqual(
    withoutFavs.map((o) => o.id),
    ["all", ...Object.keys(CATEGORIES)],
  );

  const withFavs = categoryFilterOptions(true);
  assert.deepEqual(
    withFavs.map((o) => o.id),
    ["all", "favorites", ...Object.keys(CATEGORIES)],
  );
  assert.deepEqual(withFavs[1], {
    id: "favorites",
    label: "Ulubione",
    icon: "heart",
  });
});

test("quickCategoryOptions picks top 4 by count with stable ties and prepends non-top selected category", () => {
  assert.deepEqual(
    quickCategoryOptions([], "all", false).map((o) => o.id),
    ["all"],
  );
  assert.deepEqual(
    quickCategoryOptions([], "all", true).map((o) => o.id),
    ["all", "favorites"],
  );

  // Counts: rozrywka=3, kawa=2, uslugi=2, elektronika=1, jedzenie=1, moda=1 (inne=0)
  // Tie between kawa & uslugi -> kawa first; tie between jedzenie, elektronika, moda -> jedzenie first (CATEGORIES order).
  const deals = [
    makeDeal("1", "rozrywka"),
    makeDeal("2", "rozrywka"),
    makeDeal("3", "rozrywka"),
    makeDeal("4", "kawa"),
    makeDeal("5", "kawa"),
    makeDeal("6", "uslugi"),
    makeDeal("7", "uslugi"),
    makeDeal("8", "elektronika"),
    makeDeal("9", "jedzenie"),
    makeDeal("10", "moda"),
  ];

  assert.deepEqual(
    quickCategoryOptions(deals, "all", false).map((o) => o.id),
    ["all", "rozrywka", "kawa", "uslugi", "jedzenie"],
  );

  // Selected already in top 4 -> no duplicate
  assert.deepEqual(
    quickCategoryOptions(deals, "kawa", true).map((o) => o.id),
    ["all", "favorites", "rozrywka", "kawa", "uslugi", "jedzenie"],
  );

  // Selected outside top 4 (5th+ category or 0-deal category) -> prepended after base options
  assert.deepEqual(
    quickCategoryOptions(deals, "moda", false).map((o) => o.id),
    ["all", "moda", "rozrywka", "kawa", "uslugi", "jedzenie"],
  );
  assert.deepEqual(
    quickCategoryOptions(deals, "inne", true).map((o) => o.id),
    ["all", "favorites", "inne", "rozrywka", "kawa", "uslugi", "jedzenie"],
  );
});

test("matchesCategory filters by all, favorites, and individual categories", () => {
  const coffee = makeDeal("1", "kawa");
  const food = makeDeal("2", "jedzenie");

  assert.equal(matchesCategory(coffee, "all", []), true);
  assert.equal(matchesCategory(coffee, "favorites", []), false);
  assert.equal(matchesCategory(coffee, "favorites", ["kawa", "moda"]), true);
  assert.equal(matchesCategory(food, "favorites", ["kawa", "moda"]), false);
  assert.equal(matchesCategory(coffee, "kawa", []), true);
  assert.equal(matchesCategory(food, "kawa", []), false);
});

test("categoryFilterSuffix formats Polish filter suffixes", () => {
  assert.equal(categoryFilterSuffix("all"), "");
  assert.equal(categoryFilterSuffix("favorites"), " w ulubionych kategoriach");
  assert.equal(categoryFilterSuffix("jedzenie"), " w kategorii „Jedzenie”");
  assert.equal(categoryFilterSuffix("uslugi"), " w kategorii „Usługi”");
  assert.equal(categoryFilterSuffix("kawa"), " w kategorii „Kawa”");
});

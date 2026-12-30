// KAN-89: Parity tests ensuring mobile duplicateDeal.ts helpers match
// Postgres `normalize_deal_product_tokens` and `are_similar_deal_titles`.
//
// Run against local Supabase: node --test supabase/tests/duplicate-deal-parity.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createClient } from "@supabase/supabase-js";

const srcUrl = new URL("../../apps/mobile/src/", import.meta.url);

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

const { areSimilarDealTitles, normalizeDealProductTokens } =
  await import("../../apps/mobile/src/features/deals/duplicateDeal.ts");

const cli = fileURLToPath(
  new URL("../../node_modules/.bin/supabase", import.meta.url),
);
const isWindows = process.platform === "win32";
const status = execFileSync(
  isWindows ? `${cli}.cmd` : cli,
  ["status", "--output", "env"],
  {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    shell: isWindows,
  },
);
const config = Object.fromEntries(
  status
    .split("\n")
    .map((line) => line.match(/^([A-Z_]+)="(.*)"$/))
    .filter(Boolean)
    .map((match) => [match[1], match[2]]),
);
const apiUrl = new URL(config.API_URL);
assert.ok(
  ["localhost", "127.0.0.1", "::1"].includes(apiUrl.hostname),
  "Duplicate deal parity tests must run against local Supabase",
);
assert.ok(config.SERVICE_ROLE_KEY, "Missing local SERVICE_ROLE_KEY");

const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TITLES = [
  "Kawa mrożona -30%",
  "Promocja: kawa mrozona za 9,99 zł!",
  "Lody rzemieślnicze Marletto 500 ml",
  "Lody rzemieślnicze Marletto 500ml -33%",
  "Mleko Łaciate 2%",
  "Mleko Łaciate 3,2%",
  "Sok tłoczony jabłkowy 1 l",
  "Sok tłoczony pomarańczowy 1l",
  "Chleb żytni 500 g",
  "Promocja chleb żytni 500g za 4,50 PLN",
  "Piwo bezalkoholowe 4 pak",
  "Czekolada gorzka 100g 20% taniej",
  "Promocja gratis",
  "Pizza z pieca po 20:00 -40%",
  "Kawa 2 za 1 (dowolna wielkość)",
  "Tylko dzisiaj wszystkie kawy mrożone -30%!",
  "Wszystko dzisiaj",
  "Kawa która jest bardzo dobra za 9 zł",
];

const PAIRS = [
  ["Kawa mrożona -30%", "Promocja: kawa mrozona za 9,99 zł!"],
  ["Kawa mrożona -30%", "Kawa mrożona"],
  ["Kawa mrożona -30%", "Kawa mrożonej -20%"],
  [
    "Lody rzemieślnicze Marletto 500 ml",
    "Lody rzemieślnicze Marletto 500ml -33%",
  ],
  ["Lody rzemieślnicze Marletto 500 ml", "Lody rzemieślnicze Marletto 1000ml"],
  ["Mleko Łaciate 2%", "Mleko Łaciate 3,2%"],
  ["Sok tłoczony jabłkowy 1 l", "Sok tłoczony pomarańczowy 1l"],
  ["Sok tłoczony jabłkowy 1l", "Sok tłoczonego jabłkowego 1 l -15%"],
  ["Chleb żytni 500 g", "Promocja chleb żytni 500g za 4,50 PLN"],
  ["Chleb żytni 500 g", "Chleb pszenny 500 g"],
  ["Czekolada gorzka 100g 20% taniej", "Czekolada gorzka 100 g -20%"],
  ["Czekolada gorzka 100g", "Czekolada mleczna 100g"],
  ["Promocja gratis", "Gratis promocja"],
  ["Kawa przelewowa", "Kanapka z szynką"],
  ["Pizza Margherita duża", "Pizza Margherita mała"],
  ["Krem czekoladowa 250g", "Krem czekoladowe 250 g za 12,99 zł"],
  ["Tylko dzisiaj wszystkie kawy mrożone -30%!", "Kawy mrożone bez promocji"],
  ["Wszystko dzisiaj", "Dzisiaj wszystko"],
  ["Kawa która jest bardzo dobra za 9 zł", "Kawa dobra"],
];

test("normalizeDealProductTokens matches Postgres normalize_deal_product_tokens", async () => {
  for (const title of TITLES) {
    const { data, error } = await service.rpc("normalize_deal_product_tokens", {
      p_title: title,
    });
    assert.ifError(error);
    assert.deepEqual(
      normalizeDealProductTokens(title),
      data,
      `Token mismatch for "${title}"`,
    );
  }
});

test("areSimilarDealTitles matches Postgres are_similar_deal_titles", async () => {
  for (const [titleA, titleB] of PAIRS) {
    const { data, error } = await service.rpc("are_similar_deal_titles", {
      p_title_a: titleA,
      p_title_b: titleB,
    });
    assert.ifError(error);
    assert.equal(
      areSimilarDealTitles(titleA, titleB),
      data,
      `Similarity mismatch for ("${titleA}", "${titleB}")`,
    );
  }
});

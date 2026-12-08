import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migrationUrl = new URL(
  "../migrations/20261208145330_squashed_schema.sql",
  import.meta.url,
);
const mobileUrl = new URL(
  "../../apps/mobile/src/features/deals/validation/profanity.ts",
  import.meta.url,
);

test("mobile and database profanity dictionaries contain the same words", () => {
  const migration = readFileSync(migrationUrl, "utf8");
  const mobile = readFileSync(mobileUrl, "utf8");
  const sqlList = migration.match(
    /insert into public\.profanity_words \(word\)\s+select distinct unnest\(\s+string_to_array\(([\s\S]*?),\s*' '\s*\)\s*\)/,
  );
  const mobileList = mobile.match(
    /const POLISH_VULGARISMS_PACKED = \[([\s\S]*?)\]\.join\(" "\);/,
  );
  assert.ok(sqlList, "SQL dictionary was not found");
  assert.ok(mobileList, "Mobile dictionary was not found");

  const sqlWords = [...sqlList[1].matchAll(/'([^']*)'/g)]
    .map((match) => match[1])
    .join("")
    .trim()
    .split(/\s+/);
  const mobileWords = [...mobileList[1].matchAll(/"([^"]*)"/g)]
    .map((match) => match[1])
    .join(" ")
    .trim()
    .split(/\s+/);

  assert.ok(sqlWords.length > 1, "SQL dictionary is empty");
  assert.ok(mobileWords.length > 1, "Mobile dictionary is empty");
  assert.deepEqual(
    [...new Set(sqlWords)].sort(),
    [...new Set(mobileWords)].sort(),
  );
});

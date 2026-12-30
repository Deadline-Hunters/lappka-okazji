import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const srcUrl = new URL("../", import.meta.url);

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

const { POLISH_STOP_WORDS, isPolishStopWord } =
  await import("./polish-stopwords.ts");

test("POLISH_STOP_WORDS contains normalized unique entries", () => {
  assert.ok(POLISH_STOP_WORDS.size > 200);
  for (const word of POLISH_STOP_WORDS) {
    assert.equal(word, word.toLowerCase());
    assert.equal(/[ąćęłńóśźż]/.test(word), false, `unnormalized: ${word}`);
  }
});

test("isPolishStopWord normalizes diacritics and case and rejects product words", () => {
  for (const word of [
    "Żeby",
    "totobą",
    "zł",
    "ponieważ",
    "DZISIAJ",
    "wszystkie",
    "tylko",
  ]) {
    assert.equal(isPolishStopWord(word), true, `expected stopword: ${word}`);
  }

  for (const word of ["kawa", "mleko", "marletto", "chleb", "pizza"]) {
    assert.equal(isPolishStopWord(word), false, `unexpected stopword: ${word}`);
  }
});

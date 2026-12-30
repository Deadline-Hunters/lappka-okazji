// KAN-89: Ensures mobile `POLISH_STOP_WORDS` matches Postgres `public.polish_stopwords`.
//
// Run against local Supabase: node --test supabase/tests/polish-stopwords.test.mjs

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

const { POLISH_STOP_WORDS } =
  await import("../../apps/mobile/src/lib/polish-stopwords.ts");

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
  "Stopwords parity tests must run against local Supabase",
);
assert.ok(config.SERVICE_ROLE_KEY, "Missing local SERVICE_ROLE_KEY");

const service = createClient(apiUrl.href, config.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

test("mobile and database Polish stopwords dictionaries contain the exact same words", async () => {
  const { data, error } = await service.from("polish_stopwords").select("word");
  assert.ifError(error);

  const sqlWords = data.map((row) => row.word).sort();
  const mobileWords = [...POLISH_STOP_WORDS].sort();

  assert.ok(sqlWords.length > 200, "SQL stopwords table is unexpectedly small");
  assert.deepEqual(mobileWords, sqlWords);
});

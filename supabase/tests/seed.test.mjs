import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("seed creates and restores profiles, links deal images, and can be run repeatedly", () => {
  const seed = readFileSync(new URL("../seed.sql", import.meta.url), "utf8");
  const sql = `
    BEGIN;
    DELETE FROM auth.users WHERE id IN (
      '11111111-1111-1111-1111-111111111111',
      '11111111-1111-1111-1111-111111111112',
      '11111111-1111-1111-1111-111111111113',
      '11111111-1111-1111-1111-111111111114'
    );
    ${seed}
    ${seed}
    DELETE FROM public.profiles
    WHERE id = '11111111-1111-1111-1111-111111111111';
    ${seed}
    DO $test$
    DECLARE
      with_image_count integer;
      without_image_count integer;
      missing_objects integer;
    BEGIN
      IF (SELECT count(*) FROM public.profiles
          WHERE id IN (
            '11111111-1111-1111-1111-111111111111',
            '11111111-1111-1111-1111-111111111112',
            '11111111-1111-1111-1111-111111111113',
            '11111111-1111-1111-1111-111111111114'
          )
          AND first_name IS NOT NULL AND last_name IS NOT NULL
          AND age IS NOT NULL AND terms_accepted AND terms_accepted_at IS NOT NULL) <> 4
      THEN
        RAISE EXCEPTION 'Seeded profiles are missing required registration details';
      END IF;

      SELECT count(*) FILTER (WHERE image_url IS NOT NULL),
             count(*) FILTER (WHERE image_url IS NULL)
      INTO with_image_count, without_image_count
      FROM public.deals
      WHERE id::text LIKE '40000000-%';

      IF with_image_count <> 13 OR without_image_count <> 7 THEN
        RAISE EXCEPTION 'Expected 13 seeded deals with image_url and 7 without, got % and %',
          with_image_count, without_image_count;
      END IF;

      SELECT count(*)
      INTO missing_objects
      FROM public.deals d
      WHERE d.id::text LIKE '40000000-%'
        AND d.image_url IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM storage.objects o
          WHERE o.bucket_id = 'deal-images'
            AND o.name = d.image_url
            AND o.archived_at IS NULL
        );

      IF missing_objects <> 0 THEN
        RAISE EXCEPTION '% seeded deal image(s) are missing in storage.objects deal-images bucket',
          missing_objects;
      END IF;

      IF (SELECT count(*) FROM public.profiles
          WHERE id IN (
            '11111111-1111-1111-1111-111111111111',
            '11111111-1111-1111-1111-111111111112',
            '11111111-1111-1111-1111-111111111114'
          )
          AND is_verified = true) <> 3
        OR (SELECT is_verified FROM public.profiles
            WHERE id = '11111111-1111-1111-1111-111111111113') <> false
      THEN
        RAISE EXCEPTION 'Seeded profiles lost expected is_verified flags after repeated seed run in one transaction';
      END IF;
    END;
    $test$;
    ROLLBACK;
  `;

  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_lappkaOkazji",
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: sql, stdio: ["pipe", "pipe", "pipe"] },
  );
});

test("seeded deal image is served publicly from local Supabase Storage", async () => {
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
    "Seed test must run against local Supabase",
  );

  const imageUrl = new URL(
    "/storage/v1/object/public/deal-images/11111111-1111-1111-1111-111111111111/seed_coffee_cups.jpg",
    apiUrl,
  );
  const response = await fetch(imageUrl);
  assert.equal(response.status, 200);
  const contentType = response.headers.get("content-type") ?? "";
  assert.ok(
    contentType.startsWith("image/jpeg"),
    `Expected image/jpeg content-type, got ${contentType}`,
  );
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.ok(bytes.length > 0, "Expected non-empty seeded image body");
});

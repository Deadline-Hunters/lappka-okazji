import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

test("seed creates and restores profiles and can be run repeatedly", () => {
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

import assert from "node:assert/strict";
import test from "node:test";

import { hasProfanity, isProfanityError } from "./profanity.ts";

test("detects plain, uppercase, diacritic, and punctuated profanity", () => {
  for (const input of [
    "kurwa",
    "KURWA",
    "jebać",
    "(chuj)",
    "Jan kurwa Nowak",
  ]) {
    assert.equal(hasProfanity(input), true, input);
  }
});

test("detects profanity inside underscore- or dot-separated usernames", () => {
  for (const username of ["jan_kurwa", "kamil.chuj", "user_dupa_123"]) {
    assert.equal(hasProfanity(username), true, username);
  }
});

test("detects leetspeak and repeated-character obfuscation", () => {
  for (const obfuscated of ["kurw4", "dup@", "kuuuurwa", "chuuuuj"]) {
    assert.equal(hasProfanity(obfuscated), true, obfuscated);
  }
});

test("ignores benign names, usernames, and ordinary words", () => {
  for (const benign of [
    null,
    undefined,
    "",
    "Kamil",
    "Kowalski",
    "Wiśniewski",
    "Anna-Maria",
    "Kamil_PK",
    "sukienka",
    "kuchnia",
  ]) {
    assert.equal(hasProfanity(benign), false, String(benign));
  }
});

test("isProfanityError matches database prohibited words error", () => {
  assert.equal(isProfanityError("content contains prohibited words"), true);
  assert.equal(
    isProfanityError("ERROR: Content Contains Prohibited Words"),
    true,
  );
  assert.equal(isProfanityError("invalid credentials"), false);
  assert.equal(isProfanityError(null), false);
  assert.equal(isProfanityError(undefined), false);
});

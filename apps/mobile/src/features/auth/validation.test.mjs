import assert from "node:assert/strict";
import test from "node:test";

import { isValidAge, isValidEmail, isValidPassword } from "./validation.ts";

test("validates email addresses after trimming whitespace", () => {
  assert.equal(isValidEmail(" user@example.com "), true);
  for (const email of ["", "user", "user@example", "user @example.com"]) {
    assert.equal(isValidEmail(email), false, email);
  }
});

test("enforces the configured minimum password length", () => {
  assert.equal(isValidPassword("12345"), false);
  assert.equal(isValidPassword("123456"), true);
});

test("validates ages from 1 to 120", () => {
  assert.equal(isValidAge("18"), true);
  assert.equal(isValidAge(" 42 "), true);
  for (const age of ["", "0", "121", "18.5", "-1", "abc"]) {
    assert.equal(isValidAge(age), false, age);
  }
});

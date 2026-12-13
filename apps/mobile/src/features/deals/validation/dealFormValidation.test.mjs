import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/profanity") {
      return {
        url: new URL("../../../lib/profanity.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (specifier === "@/messages") {
      return {
        url: new URL("../../../messages/index.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (
      specifier.startsWith("./") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith("/messages/index.ts")
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  INITIAL_FORM_DATA,
  getCalculatedExpirationDate,
  parseCustomDays,
  validateAll,
  validateStep1,
  validateStep2,
  validateStep3,
} = await import("./dealFormValidation.ts");
const { dealsMessages } = await import("../../../messages/index.ts");

function withTimezone(t, tz) {
  const hadTz = Object.prototype.hasOwnProperty.call(process.env, "TZ");
  const previousTz = process.env.TZ;
  process.env.TZ = tz;
  t.after(() => {
    if (hadTz) {
      process.env.TZ = previousTz;
    } else {
      delete process.env.TZ;
    }
  });
}

function makeValidFormData(overrides = {}) {
  return {
    title: "Kawa przelewowa 2 za 1",
    category: "kawa",
    imageUri: "file:///deal.jpg",
    offerMode: "price",
    price: 9.99,
    discountPercentage: undefined,
    location: { latitude: 50.0617, longitude: 19.9373 },
    selectedStoreId: null,
    storeName: "Kawiarnia Rynek",
    storeAddress: "Rynek Główny 1",
    expirationType: "tomorrow",
    customDays: "3",
    description: "Promocja ważna przy zamówieniu na miejscu.",
    ...overrides,
  };
}

test("parseCustomDays accepts integers in 1..365 with whitespace and leading zeros", () => {
  assert.equal(parseCustomDays("1"), 1);
  assert.equal(parseCustomDays("3"), 3);
  assert.equal(parseCustomDays("365"), 365);
  assert.equal(parseCustomDays("  14  "), 14);
  assert.equal(parseCustomDays("007"), 7);
});

test("parseCustomDays rejects out-of-range, non-integer, signed, and blank strings", () => {
  for (const raw of [
    undefined,
    "",
    "   ",
    "0",
    "-1",
    "366",
    "1.5",
    "1e2",
    "+5",
    "12d",
    "999999",
  ]) {
    assert.equal(
      parseCustomDays(raw),
      null,
      `Expected null for ${String(raw)}`,
    );
  }
});

test("getCalculatedExpirationDate returns null for none regardless of customDays", () => {
  assert.equal(getCalculatedExpirationDate("none", "14"), null);
  assert.equal(getCalculatedExpirationDate("none", "invalid"), null);
});

test("getCalculatedExpirationDate computes local end-of-day across normal, leap, year rollover, and DST boundaries", async (t) => {
  withTimezone(t, "Europe/Warsaw");

  await t.test("today sets 23:59:59.999 on the current calendar day", (sub) => {
    sub.mock.timers.enable({
      apis: ["Date"],
      now: new Date(2026, 4, 15, 8, 12, 30, 50),
    });

    const result = getCalculatedExpirationDate("today", "3");
    assert.ok(result instanceof Date);
    assert.equal(result.getFullYear(), 2026);
    assert.equal(result.getMonth(), 4);
    assert.equal(result.getDate(), 15);
    assert.equal(result.getHours(), 23);
    assert.equal(result.getMinutes(), 59);
    assert.equal(result.getSeconds(), 59);
    assert.equal(result.getMilliseconds(), 999);
  });

  await t.test("tomorrow crosses year rollover cleanly", (sub) => {
    sub.mock.timers.enable({
      apis: ["Date"],
      now: new Date(2026, 11, 31, 22, 0, 0),
    });

    const result = getCalculatedExpirationDate("tomorrow", "3");
    assert.equal(result.getFullYear(), 2027);
    assert.equal(result.getMonth(), 0);
    assert.equal(result.getDate(), 1);
    assert.equal(result.getHours(), 23);
    assert.equal(result.getMinutes(), 59);
    assert.equal(result.getSeconds(), 59);
    assert.equal(result.getMilliseconds(), 999);
  });

  await t.test("tomorrow crosses leap day Feb 28 -> Feb 29", (sub) => {
    sub.mock.timers.enable({
      apis: ["Date"],
      now: new Date(2028, 1, 28, 10, 0, 0),
    });

    const result = getCalculatedExpirationDate("tomorrow", "3");
    assert.equal(result.getFullYear(), 2028);
    assert.equal(result.getMonth(), 1);
    assert.equal(result.getDate(), 29);
    assert.equal(result.getHours(), 23);
  });

  await t.test(
    "tomorrow preserves 23:59:59.999 across Europe/Warsaw DST spring-forward",
    (sub) => {
      sub.mock.timers.enable({
        apis: ["Date"],
        now: new Date(2026, 2, 28, 12, 0, 0),
      });

      const result = getCalculatedExpirationDate("tomorrow", "3");
      assert.equal(result.getFullYear(), 2026);
      assert.equal(result.getMonth(), 2);
      assert.equal(result.getDate(), 29);
      assert.equal(result.getHours(), 23);
      assert.equal(result.getMinutes(), 59);
      assert.equal(result.getSeconds(), 59);
      assert.equal(result.getMilliseconds(), 999);
    },
  );

  await t.test(
    "tomorrow preserves 23:59:59.999 across Europe/Warsaw DST fall-back",
    (sub) => {
      sub.mock.timers.enable({
        apis: ["Date"],
        now: new Date(2026, 9, 24, 12, 0, 0),
      });

      const result = getCalculatedExpirationDate("tomorrow", "3");
      assert.equal(result.getFullYear(), 2026);
      assert.equal(result.getMonth(), 9);
      assert.equal(result.getDate(), 25);
      assert.equal(result.getHours(), 23);
      assert.equal(result.getMinutes(), 59);
      assert.equal(result.getSeconds(), 59);
      assert.equal(result.getMilliseconds(), 999);
    },
  );

  await t.test(
    "custom adds 1, 30, 365 days and falls back to 3 days on invalid input",
    (sub) => {
      sub.mock.timers.enable({
        apis: ["Date"],
        now: new Date(2026, 0, 1, 14, 0, 0),
      });

      const plus1 = getCalculatedExpirationDate("custom", "1");
      assert.equal(plus1.getFullYear(), 2026);
      assert.equal(plus1.getMonth(), 0);
      assert.equal(plus1.getDate(), 2);
      assert.equal(plus1.getHours(), 23);

      const plus30 = getCalculatedExpirationDate("custom", "30");
      assert.equal(plus30.getFullYear(), 2026);
      assert.equal(plus30.getMonth(), 0);
      assert.equal(plus30.getDate(), 31);

      const plus365 = getCalculatedExpirationDate("custom", "365");
      assert.equal(plus365.getFullYear(), 2027);
      assert.equal(plus365.getMonth(), 0);
      assert.equal(plus365.getDate(), 1);

      for (const invalid of ["", "0", "999", "abc"]) {
        const fallback = getCalculatedExpirationDate("custom", invalid);
        assert.equal(fallback.getFullYear(), 2026);
        assert.equal(fallback.getMonth(), 0);
        assert.equal(fallback.getDate(), 4);
        assert.equal(fallback.getHours(), 23);
      }
    },
  );
});

test("validateStep1 checks title required, length bounds, profanity, and benign Polish text", () => {
  assert.deepEqual(validateStep1({ category: "kawa" }), {
    isValid: false,
    errors: { title: dealsMessages.validation.titleRequired },
  });
  assert.equal(
    validateStep1({ title: "   \t  ", category: "kawa" }).errors.title,
    dealsMessages.validation.titleRequired,
  );
  assert.equal(
    validateStep1({ title: "  ab  ", category: "kawa" }).errors.title,
    dealsMessages.validation.titleTooShort,
  );
  assert.equal(
    validateStep1({ title: "  abc  ", category: "kawa" }).isValid,
    true,
  );
  assert.equal(
    validateStep1({ title: `  ${"a".repeat(120)}  `, category: "kawa" })
      .isValid,
    true,
  );
  assert.equal(
    validateStep1({ title: "a".repeat(121), category: "kawa" }).errors.title,
    dealsMessages.validation.titleTooLong,
  );
  assert.equal(
    validateStep1({ title: "Kawa kurwa tanio", category: "kawa" }).errors.title,
    dealsMessages.validation.profanity,
  );
  assert.equal(
    validateStep1({ title: "Kawa kurw4 tanio", category: "kawa" }).errors.title,
    dealsMessages.validation.profanity,
  );
  assert.equal(
    validateStep1({ title: "Sukienka w kuchni", category: "moda" }).isValid,
    true,
  );
});

test("validateStep1 requires category and validates price/discount modes independently", () => {
  assert.equal(
    validateStep1({ title: "Kawa", category: null }).errors.category,
    dealsMessages.validation.categoryRequired,
  );
  assert.equal(
    validateStep1({ title: "Kawa" }).errors.category,
    dealsMessages.validation.categoryRequired,
  );

  // Price mode (default and explicit)
  assert.deepEqual(
    validateStep1({
      title: "Kawa gratis",
      category: "kawa",
      price: 0,
      discountPercentage: 999,
    }),
    { isValid: true, errors: {} },
  );
  assert.equal(
    validateStep1({
      title: "Kawa",
      category: "kawa",
      offerMode: "price",
      price: undefined,
    }).isValid,
    true,
  );
  assert.equal(
    validateStep1({
      title: "Kawa",
      category: "kawa",
      offerMode: "price",
      price: 0.01,
    }).isValid,
    true,
  );
  assert.equal(
    validateStep1({
      title: "Kawa",
      category: "kawa",
      offerMode: "price",
      price: 999999.99,
    }).isValid,
    true,
  );
  for (const invalidNegative of [-0.01, Number.NaN, -Infinity]) {
    assert.equal(
      validateStep1({
        title: "Kawa",
        category: "kawa",
        offerMode: "price",
        price: invalidNegative,
      }).errors.price,
      dealsMessages.validation.priceNegative,
    );
  }
  for (const tooHigh of [1000000, Infinity]) {
    assert.equal(
      validateStep1({
        title: "Kawa",
        category: "kawa",
        offerMode: "price",
        price: tooHigh,
      }).errors.price,
      dealsMessages.validation.priceTooHigh,
    );
  }

  // Discount mode
  assert.deepEqual(
    validateStep1({
      title: "Kawa",
      category: "kawa",
      offerMode: "discount",
      price: -50,
      discountPercentage: undefined,
    }),
    { isValid: true, errors: {} },
  );
  assert.equal(
    validateStep1({
      title: "Kawa",
      category: "kawa",
      offerMode: "discount",
      discountPercentage: 1,
    }).isValid,
    true,
  );
  assert.equal(
    validateStep1({
      title: "Kawa",
      category: "kawa",
      offerMode: "discount",
      discountPercentage: 99,
    }).isValid,
    true,
  );
  for (const badDiscount of [0, -5, 100, 15.5, Number.NaN]) {
    assert.equal(
      validateStep1({
        title: "Kawa",
        category: "kawa",
        offerMode: "discount",
        discountPercentage: badDiscount,
      }).errors.discountPercentage,
      dealsMessages.validation.discountRange,
    );
  }
});

test("validateStep2 validates coordinates, store name bounds, address bounds, and manual profanity rules", () => {
  for (const badLoc of [
    null,
    undefined,
    { latitude: -90.0001, longitude: 0 },
    { latitude: 90.0001, longitude: 0 },
    { latitude: 0, longitude: -180.0001 },
    { latitude: 0, longitude: 180.0001 },
  ]) {
    assert.equal(
      validateStep2({ location: badLoc, storeName: "Lidl" }).errors.location,
      dealsMessages.validation.locationInvalid,
    );
  }

  for (const boundaryLoc of [
    { latitude: -90, longitude: -180 },
    { latitude: 90, longitude: 180 },
    { latitude: 0, longitude: 0 },
  ]) {
    assert.equal(
      validateStep2({ location: boundaryLoc, storeName: "AB" }).isValid,
      true,
    );
  }

  assert.equal(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      storeName: "   ",
    }).errors.storeName,
    dealsMessages.validation.storeNameRequired,
  );
  assert.equal(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      storeName: " A ",
    }).errors.storeName,
    dealsMessages.validation.storeNameTooShort,
  );
  assert.equal(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      storeName: "a".repeat(120),
    }).isValid,
    true,
  );
  assert.equal(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      storeName: "a".repeat(121),
    }).errors.storeName,
    dealsMessages.validation.storeNameTooLong,
  );

  // Manual entry runs profanity check on storeName and storeAddress
  assert.equal(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      selectedStoreId: null,
      storeName: "Sklep kurwa",
      storeAddress: "ul. Chuj 1",
    }).errors.storeName,
    dealsMessages.validation.profanity,
  );
  assert.equal(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      selectedStoreId: null,
      storeName: "Sklep kurwa",
      storeAddress: "ul. Chuj 1",
    }).errors.storeAddress,
    dealsMessages.validation.profanity,
  );

  // Selected pre-existing store skips profanity check on storeName & storeAddress
  assert.deepEqual(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      selectedStoreId: "store-uuid-1",
      storeName: "Sklep kurwa",
      storeAddress: "ul. Chuj 1",
    }),
    { isValid: true, errors: {} },
  );

  // Store address length boundaries (still checked even when selectedStoreId is set)
  assert.equal(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      storeName: "Lidl",
      storeAddress: "a".repeat(200),
    }).isValid,
    true,
  );
  assert.equal(
    validateStep2({
      location: { latitude: 50, longitude: 19 },
      storeName: "Lidl",
      storeAddress: "a".repeat(201),
    }).errors.storeAddress,
    dealsMessages.validation.storeAddressTooLong,
  );
});

test("validateStep3 validates expiration types, boundary clock, description length, and profanity", (t) => {
  withTimezone(t, "Europe/Warsaw");

  // At 23:59:59.998 today is still in the future; at 23:59:59.999 expDate <= Date.now()
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date(2026, 11, 10, 23, 59, 59, 998),
  });
  assert.deepEqual(validateStep3({}), { isValid: true, errors: {} });

  t.mock.timers.setTime(new Date(2026, 11, 10, 23, 59, 59, 999).getTime());
  assert.equal(
    validateStep3({ expirationType: "today" }).errors.validUntil,
    dealsMessages.validation.validUntilPast,
  );
  assert.equal(validateStep3({ expirationType: "tomorrow" }).isValid, true);

  assert.equal(
    validateStep3({ expirationType: "none", customDays: "invalid" }).isValid,
    true,
  );

  for (const badDays of ["", "0", "366", "abc"]) {
    assert.equal(
      validateStep3({ expirationType: "custom", customDays: badDays }).errors
        .validUntil,
      dealsMessages.validation.customDaysInvalid,
    );
  }
  assert.equal(
    validateStep3({ expirationType: "custom", customDays: "1" }).isValid,
    true,
  );
  assert.equal(
    validateStep3({ expirationType: "custom", customDays: "365" }).isValid,
    true,
  );

  assert.equal(
    validateStep3({ expirationType: "none", description: "   " }).isValid,
    true,
  );
  assert.equal(
    validateStep3({
      expirationType: "none",
      description: "a".repeat(1000),
    }).isValid,
    true,
  );
  assert.equal(
    validateStep3({
      expirationType: "none",
      description: "a".repeat(1001),
    }).errors.description,
    dealsMessages.validation.descriptionTooLong,
  );
  assert.equal(
    validateStep3({
      expirationType: "none",
      description: "Promocja kurwa świetna",
    }).errors.description,
    dealsMessages.validation.profanity,
  );
});

test("validateAll aggregates errors across all steps and passes for complete valid DealFormData", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date(2026, 11, 10, 12, 0, 0),
  });

  const initialResult = validateAll(INITIAL_FORM_DATA);
  assert.equal(initialResult.isValid, false);
  assert.deepEqual(Object.keys(initialResult.errors).sort(), [
    "category",
    "location",
    "storeName",
    "title",
  ]);

  const multiStepInvalid = makeValidFormData({
    title: "ab",
    category: null,
    price: -1,
    location: null,
    storeName: "",
    expirationType: "custom",
    customDays: "0",
    description: "x".repeat(1001),
  });
  const combined = validateAll(multiStepInvalid);
  assert.equal(combined.isValid, false);
  assert.equal(combined.errors.title, dealsMessages.validation.titleTooShort);
  assert.equal(
    combined.errors.category,
    dealsMessages.validation.categoryRequired,
  );
  assert.equal(combined.errors.price, dealsMessages.validation.priceNegative);
  assert.equal(
    combined.errors.location,
    dealsMessages.validation.locationInvalid,
  );
  assert.equal(
    combined.errors.storeName,
    dealsMessages.validation.storeNameRequired,
  );
  assert.equal(
    combined.errors.validUntil,
    dealsMessages.validation.customDaysInvalid,
  );
  assert.equal(
    combined.errors.description,
    dealsMessages.validation.descriptionTooLong,
  );

  assert.deepEqual(validateAll(makeValidFormData()), {
    isValid: true,
    errors: {},
  });
});

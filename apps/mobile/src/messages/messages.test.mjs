import assert from "node:assert/strict";
import test from "node:test";

import { adminMessages } from "./admin.ts";
import { authMessages } from "./auth.ts";
import { commonMessages } from "./common.ts";
import { couponsMessages } from "./coupons.ts";
import { dealsMessages } from "./deals.ts";
import { mapMessages } from "./map.ts";
import { notificationsMessages } from "./notifications.ts";
import { preferencesMessages } from "./preferences.ts";
import { profileMessages } from "./profile.ts";
import { sessionMessages } from "./session.ts";

const MESSAGE_MODULES = {
  adminMessages,
  authMessages,
  commonMessages,
  couponsMessages,
  dealsMessages,
  mapMessages,
  notificationsMessages,
  preferencesMessages,
  profileMessages,
  sessionMessages,
};

function assertNonEmptyStringLeaves(value, path) {
  if (typeof value === "string") {
    assert.ok(value.trim().length > 0, `${path} must be a non-empty string`);
    return;
  }

  if (typeof value === "function") {
    return;
  }

  assert.equal(
    typeof value,
    "object",
    `${path} must be a string, function, or plain object`,
  );
  assert.notEqual(value, null, `${path} must not be null`);

  for (const [key, child] of Object.entries(value)) {
    assertNonEmptyStringLeaves(child, `${path}.${key}`);
  }
}

test("all message modules contain only non-empty strings or formatter functions", () => {
  for (const [moduleName, messages] of Object.entries(MESSAGE_MODULES)) {
    assertNonEmptyStringLeaves(messages, moduleName);
  }
});

test("parameterized message formatters produce expected Polish strings", () => {
  assert.equal(
    commonMessages.info.copiedCode("LAPPKA20"),
    "Skopiowano kod LAPPKA20",
  );
  assert.equal(
    couponsMessages.info.remainingPool(9, 100),
    "Pozostało 9 z 100 szt.",
  );
  assert.equal(
    adminMessages.validation.couponQuantityBelowClaimed(5),
    "Pula nie może być mniejsza niż liczba już odebranych kuponów (5).",
  );

  assert.equal(
    dealsMessages.info.shareMessage(
      "Kawa 2+1",
      " (9,99 zł)",
      "Kawiarnia",
      "ul. Floriańska 1",
    ),
    "Kawa 2+1 (9,99 zł) w Kawiarnia, ul. Floriańska 1 – znalezione w Łappce Okazji!",
  );
  assert.equal(
    dealsMessages.states.emptySearchMessage("kawa"),
    "Nie znaleziono ofert pasujących do „kawa”. Spróbuj użyć innych słów kluczowych lub zmienić filtry.",
  );
  assert.equal(
    dealsMessages.info.authorAccessibility("ania_nowak"),
    "Dodane przez @ania_nowak",
  );
  assert.equal(
    dealsMessages.info.verifiedAuthorAccessibility("Kamil_PK"),
    "Dodane przez zatwierdzonego użytkownika @Kamil_PK",
  );
  assert.equal(
    dealsMessages.errors.duplicateDealWithTitle("Kawa Latte"),
    "Podobna okazja („Kawa Latte”) jest już aktywna w tym miejscu.",
  );

  assert.equal(
    mapMessages.errors.tapToRetry("Błąd połączenia."),
    "Błąd połączenia. Dotknij, aby odświeżyć.",
  );
  assert.equal(
    mapMessages.states.emptySearch("kawa", " w kategorii Kawa"),
    "Brak okazji pasujących do „kawa” w kategorii Kawa.",
  );
  assert.equal(
    mapMessages.states.emptyCategory(" w kategorii Kawa"),
    "Brak okazji w kategorii Kawa.",
  );
  assert.equal(
    mapMessages.info.groupedDealsLabel(1, 4),
    "Ta sama promocja · 1 z 4",
  );

  assert.equal(
    profileMessages.info.accountBannedWithReason("spam"),
    "Powód: spam. Możesz przeglądać okazje, ale dodawanie i głosowanie jest wyłączone.",
  );
  assert.equal(
    profileMessages.info.verificationProgressCount("+120", 1000),
    "+120 / +1000 głosów netto",
  );
  assert.equal(
    profileMessages.info.verificationRemaining(880),
    "Brakuje jeszcze 880 głosów netto na Twoich okazjach.",
  );

  assert.equal(adminMessages.info.userUnbanned("jan"), "Odblokowano @jan");
  assert.equal(adminMessages.info.userBanned("jan"), "Zablokowano @jan");
  assert.equal(adminMessages.info.userVerified("jan"), "Zweryfikowano @jan");
  assert.equal(
    adminMessages.info.userUnverified("jan"),
    "Cofnięto weryfikację @jan",
  );
  assert.equal(
    adminMessages.dialogs.deleteBrandMessage("Costa"),
    "Marka „Costa” zostanie usunięta.",
  );
  assert.equal(
    adminMessages.dialogs.deleteCouponMessage("2 za 1"),
    "Kupon „2 za 1” zostanie trwale usunięty.",
  );
  assert.equal(
    adminMessages.dialogs.rejectDealSubtitle("Pizza"),
    "Okazja „Pizza” zostanie ukryta dla użytkowników.",
  );
  assert.equal(
    adminMessages.dialogs.banAuthorSubtitle("jan"),
    "Konto @jan straci możliwość dodawania okazji, głosowania i zgłaszania.",
  );
  assert.equal(
    adminMessages.dialogs.banUserSubtitle("jan"),
    "Konto @jan nie będzie mogło dodawać okazji, głosować ani zgłaszać ofert.",
  );

  assert.equal(
    notificationsMessages.info.dealBody("Kawa -50%", "Żabka"),
    "Kawa -50% • Żabka",
  );
});

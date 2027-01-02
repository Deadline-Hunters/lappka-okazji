export const adminMessages = {
  errors: {
    cannotBanAdmin: "Nie można zablokować innego administratora.",
    noAdminPermission: "Brak uprawnień administratora.",
    cannotBanSelf: "Nie możesz zablokować własnego konta.",
    duplicateEntry: "Taki wpis już istnieje w bazie.",
    brandHasCoupons:
      "Nie można usunąć marki, ponieważ ma przypisane kupony. Usuń najpierw kupony tej marki.",
    foreignKeyViolation:
      "Wybrany rekord nie istnieje lub jest powiązany z innymi danymi.",
    invalidOldPrice:
      "Stara cena wymaga podania aktualnej ceny i musi być od niej wyższa.",
    invalidCouponQuantity:
      "Pula kuponów musi wynosić co najmniej 1 i nie może być mniejsza niż liczba już odebranych sztuk.",
    rejectReasonRequired: "Podaj powód odrzucenia okazji.",
    invalidOperationData: "Nieprawidłowe dane operacji.",
    loadModerationFailed: "Nie udało się pobrać kolejki zgłoszeń.",
    moderateDealFailed: "Nie udało się zapisać decyzji moderacji.",
    approveDealFallback: "Nie udało się zatwierdzić.",
    rejectDealFallback: "Nie udało się odrzucić okazji.",
    loadUsersFailed: "Nie udało się pobrać listy użytkowników.",
    banUserFailed: "Nie udało się zablokować użytkownika.",
    unbanUserFailed: "Nie udało się odblokować użytkownika.",
    banAccountFallback: "Nie udało się zablokować konta.",
    unbanAccountFallback: "Nie udało się odblokować konta.",
    toggleVerifiedFailed: "Nie udało się zmienić statusu weryfikacji.",
    toggleVerifiedFallback: "Nie udało się zmienić weryfikacji.",
    loadCategoriesFailed: "Nie udało się pobrać listy kategorii.",
    loadBrandsFailed: "Nie udało się pobrać listy marek.",
    saveBrandFailed: "Nie udało się zapisać marki.",
    deleteBrandFailed: "Nie udało się usunąć marki.",
    loadCouponsFailed: "Nie udało się pobrać listy kuponów.",
    saveCouponFailed: "Nie udało się zapisać kuponu.",
    deleteCouponFailed: "Nie udało się usunąć kuponu.",
    openPanelTitle: "Nie udało się otworzyć panelu",
    loginRequiredTitle: "Wymagane logowanie",
    loginRequiredMessage: "Zaloguj się na konto administratora.",
    accessDeniedTitle: "Brak dostępu",
    accessDeniedMessage:
      "Ten ekran jest dostępny wyłącznie dla aktywnych kont administratorów.",
    loadModerationTitle: "Błąd ładowania zgłoszeń",
    loadUsersTitle: "Błąd ładowania użytkowników",
  },
  validation: {
    reasonRequired: "Podaj powód przed zatwierdzeniem.",
    brandNameLength: "Nazwa marki musi mieć od 2 do 80 znaków.",
    brandLogoUrlInvalid:
      "Adres logo musi zaczynać się od http:// lub https://.",
    brandColorInvalid: "Kolor tła musi być w formacie hex, np. #161B2E.",
    couponBrandRequired: "Wybierz markę (dodaj markę, jeśli lista jest pusta).",
    couponCategoryRequired: "Wybierz kategorię.",
    couponTitleLength: "Tytuł kuponu musi mieć od 3 do 120 znaków.",
    couponPriceInvalid: "Podaj poprawną cenę (0 lub większą).",
    couponOldPriceInvalid: "Podaj poprawną starą cenę.",
    couponOldPriceTooLow:
      "Stara cena wymaga podania nowej ceny i musi być wyższa.",
    couponQuantityInvalid: "Podaj poprawną liczbę sztuk (co najmniej 1).",
    couponQuantityBelowClaimed: (claimed: number) =>
      `Pula nie może być mniejsza niż liczba już odebranych kuponów (${claimed}).`,
    couponDateInvalid: "Podaj poprawną datę ważności w formacie RRRR-MM-DD.",
  },
  info: {
    brandDeleted: "Usunięto markę",
    brandUpdated: "Zaktualizowano markę",
    brandCreated: "Dodano nową markę",
    couponDeleted: "Usunięto kupon",
    couponUpdated: "Zaktualizowano kupon",
    couponCreated: "Dodano nowy kupon",
    dealApproved: "Zatwierdzono okazję",
    dealRejected: "Odrzucono okazję",
    authorBanned: "Zablokowano autora okazji",
    userUnbanned: (username: string) => `Odblokowano @${username}`,
    userBanned: (username: string) => `Zablokowano @${username}`,
    userVerified: (username: string) => `Zweryfikowano @${username}`,
    userUnverified: (username: string) => `Cofnięto weryfikację @${username}`,
  },
  dialogs: {
    deleteBrandTitle: "Usunąć markę?",
    deleteBrandMessage: (name: string) => `Marka „${name}” zostanie usunięta.`,
    deleteCouponTitle: "Usunąć kupon?",
    deleteCouponMessage: (title: string) =>
      `Kupon „${title}” zostanie trwale usunięty.`,
    rejectDealSubtitle: (title: string) =>
      `Okazja „${title}” zostanie ukryta dla użytkowników.`,
    banAuthorSubtitle: (username: string) =>
      `Konto @${username} straci możliwość dodawania okazji, głosowania i zgłaszania.`,
    banUserSubtitle: (username: string) =>
      `Konto @${username} nie będzie mogło dodawać okazji, głosować ani zgłaszać ofert.`,
  },
  states: {
    checkingPermissions: "Sprawdzanie uprawnień...",
    loadingBrands: "Ładowanie marek...",
    emptyBrandsTitle: "Brak marek",
    emptyBrandsMessage: "Dodaj markę, aby przypisywać do niej kupony i okazje.",
    loadingCoupons: "Ładowanie kuponów...",
    emptyCouponsTitle: "Brak kuponów",
    emptyCouponsMessage: "Dodaj pierwszy kupon partnerski przyciskiem powyżej.",
    loadingModeration: "Ładowanie zgłoszeń...",
    emptyModerationTitle: "Brak okazji w tym widoku",
    emptyModerationMessage:
      "Wszystkie zgłoszenia z wybranego filtra zostały już sprawdzone.",
    loadingUsers: "Ładowanie użytkowników...",
    emptyUsersTitle: "Brak pasujących kont",
    emptyUsersMessage:
      "Zmień wyszukiwanie lub filtr, aby zobaczyć inne profile.",
    noBrandsHint: "Brak marek. Najpierw utwórz markę w zakładce „Marki”.",
  },
} as const;

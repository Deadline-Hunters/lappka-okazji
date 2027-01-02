export const profileMessages = {
  errors: {
    loadFailed: "Nie udało się pobrać profilu. Sprawdź połączenie.",
    loadTitle: "Nie udało się załadować profilu",
    authRequired: "Zaloguj się, aby zobaczyć swój profil.",
    notFound: "Nie znaleziono profilu użytkownika.",
    submissionsLoadTitle: "Nie udało się pobrać zgłoszeń",
    submissionsLoadMoreTitle: "Nie udało się pobrać starszych zgłoszeń",
    personalDataLoadFailed: "Nie udało się pobrać danych osobowych.",
    passwordCheckFailed: "Nie udało się sprawdzić hasła. Spróbuj ponownie.",
    tooManyPasswordAttempts:
      "Zbyt wiele nieudanych prób. Spróbuj ponownie za 15 minut.",
  },
  validation: {
    passwordRequired: "Wpisz hasło.",
    invalidPassword: "Nieprawidłowe hasło.",
  },
  info: {
    personalDataAutoHide: "Dane ukryją się automatycznie za minutę.",
    accountBannedTitle: "Konto zablokowane",
    accountBannedWithReason: (reason: string) =>
      `Powód: ${reason}. Możesz przeglądać okazje, ale dodawanie i głosowanie jest wyłączone.`,
    accountBannedDefault:
      "Twoje konto zostało zablokowane. Możesz przeglądać okazje, ale dodawanie i głosowanie jest wyłączone.",
    verificationTitleVerified: "Zatwierdzony użytkownik",
    verificationTitleProgress: "Status zatwierdzonego użytkownika",
    verificationProgressCount: (formattedNetVotes: string, threshold: number) =>
      `${formattedNetVotes} / +${threshold} głosów netto`,
    verificationRemaining: (remaining: number) =>
      `Brakuje jeszcze ${remaining} głosów netto na Twoich okazjach.`,
    verificationBenefits:
      "Masz dostęp do 10% zarezerwowanej puli kuponów oraz powiadomień o okazjach z ulubionych kategorii o 20 min wcześniej.",
    verificationBenefitsLocked:
      "Po zdobyciu +1000 głosów netto otrzymasz checkmark, dostęp do 10% zarezerwowanej puli kuponów i powiadomienia 20 min wcześniej.",
    verificationManualNote:
      "Status został ustawiony ręcznie przez administratora.",
  },
  dialogs: {
    logoutTitle: "Wylogowanie",
    logoutMessage:
      "Czy na pewno chcesz się wylogować? Lokalne dane aplikacji, w tym preferencje, zostaną usunięte.",
    logoutConfirm: "Wyloguj",
  },
  states: {
    loadingProfile: "Ładowanie profilu...",
    loadingSubmissions: "Ładowanie Twoich zgłoszeń...",
    emptySubmissionsTitle: "Brak zgłoszeń",
    emptySubmissionsMessage:
      "Nie dodałeś jeszcze żadnych okazji. Znalazłeś dobrą promocję w okolicy? Podziel się nią z innymi użytkownikami!",
    guestTitle: "Przeglądasz jako gość",
    guestMessage:
      "Konto jest potrzebne, aby dodawać i potwierdzać okazje oraz zbierać Łappsy.",
  },
} as const;

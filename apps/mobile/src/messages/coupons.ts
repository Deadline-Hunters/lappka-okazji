export const couponsMessages = {
  errors: {
    loadTitle: "Nie udało się pobrać kuponów",
    loadFailed:
      "Nie udało się pobrać kuponów. Sprawdź połączenie z internetem i spróbuj ponownie.",
    refreshFailed: "Nie udało się odświeżyć kuponów",
    claimAuthRequired: "Zaloguj się, aby odebrać kupon.",
    claimAccountBanned: "Zablokowane konto nie może odbierać kuponów.",
    claimReservedForVerified:
      "Ostatnie 10% puli jest zarezerwowane dla zatwierdzonych użytkowników (+1000 głosów netto).",
    claimSoldOut: "Wszystkie sztuki tego kuponu zostały już odebrane.",
    claimExpired: "Ten kupon już wygasł.",
    claimNotFound: "Nie znaleziono wybranego kuponu.",
    claimFailed: "Nie udało się odebrać kuponu. Spróbuj ponownie później.",
  },
  info: {
    claimed: "Kupon został odebrany!",
    remainingPool: (remaining: number, total: number) =>
      `Pozostało ${remaining} z ${total} szt.`,
    reservedBadge: "Ostatnie 10% • Tylko dla zatwierdzonych",
    reservedHint:
      "Ostatnie 10% puli tego kuponu mogą odebrać wyłącznie zatwierdzeni użytkownicy (+1000 głosów netto).",
    claimedBadge: "Odebrano",
    soldOutBadge: "Pula wyczerpana",
    claimAction: "Odbierz kupon",
    claimVerifiedAction: "Odbierz z puli dla zatwierdzonych",
    reservedLockedAction: "Zarezerwowane dla zatwierdzonych",
  },
  dialogs: {
    filtersComingSoon:
      "Filtrowanie zaawansowane (kategorie, uczelnie) w przygotowaniu.",
  },
  states: {
    emptyTitle: "Brak kuponów",
    emptyMessage:
      "Nie znaleziono kuponów dla wybranej frazy lub filtra. Spróbuj zmienić wyszukiwanie albo wybrać „Wszystkie”.",
  },
} as const;

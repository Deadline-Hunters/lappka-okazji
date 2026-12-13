export const couponsMessages = {
  errors: {
    loadTitle: "Nie udało się pobrać kuponów",
    loadFailed:
      "Nie udało się pobrać kuponów. Sprawdź połączenie z internetem i spróbuj ponownie.",
    refreshFailed: "Nie udało się odświeżyć kuponów",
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

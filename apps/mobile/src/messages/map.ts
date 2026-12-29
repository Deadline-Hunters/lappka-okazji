export const mapMessages = {
  errors: {
    loadAreaFailed:
      "Nie udało się pobrać okazji z tego obszaru. Sprawdź połączenie.",
    tapToRetry: (error: string) => `${error} Dotknij, aby odświeżyć.`,
    retryAccessibilityLabel: "Spróbuj ponownie pobrać okazje",
  },
  info: {
    zoomIn: "Przybliż mapę, żeby zobaczyć więcej okazji.",
    locationDenied: "Brak zgody na lokalizację - pokazujemy centrum Krakowa.",
    locationUnavailable:
      "Nie udało się ustalić lokalizacji - pokazujemy centrum Krakowa.",
    groupedDealsLabel: (current: number, total: number) =>
      `Ta sama promocja · ${current} z ${total}`,
    previousGroupedDealAccessibilityLabel: "Poprzednia okazja w tym miejscu",
    nextGroupedDealAccessibilityLabel: "Następna okazja w tym miejscu",
  },
  states: {
    loadingDeals: "Wczytywanie okazji…",
    loadingDealsAccessibilityLabel: "Wczytywanie okazji",
    emptySearch: (query: string, inCategory: string) =>
      `Brak okazji pasujących do „${query}”${inCategory}.`,
    emptyCategory: (inCategory: string) => `Brak okazji${inCategory}.`,
  },
} as const;

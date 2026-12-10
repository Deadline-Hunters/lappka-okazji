export const sessionMessages = {
  errors: {
    resetTitle: "Nie udało się zresetować sesji",
    logoutTitle: "Nie udało się zakończyć wylogowania",
    cleanupFailed:
      "Nie udało się wyczyścić sesji lub danych lokalnych. Spróbuj ponownie.",
    serverLogoutWarningTitle: "Wylogowano na tym urządzeniu",
    serverLogoutWarning:
      "Nie udało się potwierdzić wylogowania na serwerze. Sesje na serwerze mogą być nadal aktywne.",
    loadTitle: "Nie udało się wczytać sesji",
    loadMessage:
      "Sprawdź połączenie i spróbuj ponownie. Jeśli problem nie ustępuje, zresetuj sesję, aby zalogować się ponownie. Lokalne dane konta zostaną usunięte.",
  },
  dialogs: {
    accountRequiredTitle: "Ta akcja wymaga konta",
    accountRequiredMessage:
      "Zaloguj się, aby głosować, dodawać okazje i zbierać Łappsy.",
  },
  states: {
    loadingSession: "Ładowanie sesji...",
    loggingOut: "Wylogowywanie...",
  },
} as const;

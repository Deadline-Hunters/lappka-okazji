export const commonMessages = {
  actions: {
    retry: "Spróbuj ponownie",
    cancel: "Anuluj",
    delete: "Usuń",
    ok: "OK",
    back: "Wróć",
    signIn: "Zaloguj się",
  },
  errors: {
    checkInternet: "Sprawdź połączenie z internetem i spróbuj ponownie.",
    loadTitle: "Błąd ładowania",
  },
  info: {
    copiedCode: (code: string) => `Skopiowano kod ${code}`,
  },
  dialogs: {
    filtersTitle: "Filtry",
  },
  states: {
    loadingDefault: "Ładowanie",
    notProvided: "Nie podano",
    unknownStore: "Nieznany sklep",
  },
} as const;

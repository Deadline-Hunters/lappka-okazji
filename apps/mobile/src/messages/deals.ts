const PROFANITY_MESSAGE =
  "Treść zawiera niedozwolone słowa. Zmień ją przed opublikowaniem okazji.";

export const dealsMessages = {
  errors: {
    loadNearbyFailed:
      "Nie udało się pobrać okazji z okolicy. Sprawdź połączenie i spróbuj ponownie.",
    loadNearbyTitle: "Nie udało się pobrać okazji",
    refreshFailed: "Nie udało się odświeżyć okazji",
    loadDetailsFailed:
      "Nie udało się pobrać szczegółów okazji. Sprawdź połączenie i spróbuj ponownie.",
    loadDetailsFallback: "Nie udało się pobrać szczegółów okazji.",
    loadDetailsTitle: "Nie udało się pobrać okazji",
    notFoundTitle: "Nie znaleziono okazji",
    notFoundMessage: "Ta okazja mogła wygasnąć lub zostać usunięta.",
    accountBanned:
      "Twoje konto zostało zablokowane i nie może publikować okazji.",
    profanity: PROFANITY_MESSAGE,
    invalidImage: "Nieprawidłowe zdjęcie okazji. Dodaj zdjęcie ponownie.",
    tooManySubmissions:
      "Dodano zbyt wiele okazji w krótkim czasie. Spróbuj ponownie później.",
    authRequiredForPublish: "Zaloguj się ponownie, aby opublikować okazję.",
    invalidSubmissionData:
      "Nieprawidłowe dane okazji. Sprawdź pola formularza i spróbuj ponownie.",
    publishFailed:
      "Nie udało się opublikować okazji. Spróbuj ponownie później.",
    duplicateDeal: "Podobna okazja w tym miejscu jest już aktywna na mapie.",
    duplicateDealWithTitle: (title: string) =>
      `Podobna okazja („${title}”) jest już aktywna w tym miejscu.`,
    imageReadFailed:
      "Nie udało się odczytać wybranego zdjęcia. Wybierz inne zdjęcie.",
    imageTooLarge: "Zdjęcie jest za duże (maksymalny rozmiar to 5 MB).",
    imageUploadFailed:
      "Nie udało się przesłać zdjęcia. Sprawdź połączenie i spróbuj ponownie.",
    galleryErrorTitle: "Błąd galerii",
    galleryErrorMessage:
      "Wystąpił nieoczekiwany problem podczas otwierania galerii zdjęć. Spróbuj ponownie.",
    cameraErrorTitle: "Błąd aparatu",
    cameraErrorMessage:
      "Wystąpił problem podczas uruchamiania aparatu fotograficznego. Spróbuj ponownie.",
    loadNearbyStoresTitle: "Błąd pobierania",
    loadNearbyStoresFailed:
      "Nie udało się pobrać listy pobliskich sklepów. Możesz wskazać punkt ręcznie.",
    openMapsTitle: "Nie udało się otworzyć map",
    openMapsMessage:
      "Sprawdź, czy masz zainstalowaną aplikację z mapami lub przeglądarkę.",
  },
  validation: {
    titleRequired: "Wprowadź tytuł okazji",
    titleTooShort: "Tytuł musi mieć co najmniej 3 znaki",
    titleTooLong: "Tytuł może mieć maksymalnie 120 znaków",
    categoryRequired: "Wybierz kategorię okazji",
    priceNegative: "Cena nie może być ujemna",
    priceTooHigh: "Cena jest zbyt wysoka",
    discountRange: "Podaj zniżkę w zakresie od 1 do 99%",
    locationInvalid: "Wybierz prawidłową lokalizację okazji na mapie",
    storeNameRequired: "Wpisz nazwę sklepu / lokalu lub wybierz punkt z listy",
    storeNameTooShort: "Nazwa sklepu lub lokalu musi mieć co najmniej 2 znaki",
    storeNameTooLong: "Nazwa miejsca może mieć maksymalnie 120 znaków",
    storeAddressTooLong: "Adres może mieć maksymalnie 200 znaków",
    customDaysInvalid: "Podaj poprawną liczbę dni (od 1 do 365)",
    validUntilPast: "Termin ważności nie może być w przeszłości",
    descriptionTooLong: "Wskazówka może mieć maksymalnie 1000 znaków",
    profanity: PROFANITY_MESSAGE,
    checkFormFields: "Sprawdź poprawność pól formularza.",
  },
  info: {
    published: "Okazja została pomyślnie opublikowana!",
    bookmarked: "Zapisano okazję",
    bookmarkRemoved: "Usunięto z zapisanych",
    voteConfirmed: "Dziękujemy za potwierdzenie!",
    voteDenied: "Zgłoszono brak okazji",
    authorAccessibility: (username: string) => `Dodane przez @${username}`,
    verifiedAuthorAccessibility: (username: string) =>
      `Dodane przez zatwierdzonego użytkownika @${username}`,
    gpsDisabledNotice:
      "Dostęp do GPS jest wyłączony. Użyto domyślnego punktu w Krakowie. Możesz przesunąć pinezkę lub wybrać sklep z listy poniżej.",
    shareMessage: (
      title: string,
      priceSuffix: string,
      storeName: string,
      address: string,
    ) =>
      `${title}${priceSuffix} w ${storeName}, ${address} – znalezione w Łappce Okazji!`,
  },
  dialogs: {
    leaveFormTitle: "Opuścić formularz?",
    leaveFormMessage:
      "Wprowadzone dane nie zostały jeszcze opublikowane i zostaną utracone.",
    leaveFormStay: "Zostań",
    leaveFormConfirm: "Opuść",
    galleryPermissionTitle: "Wymagany dostęp do galerii",
    galleryPermissionMessage:
      "Aby wybrać zdjęcie z pamięci urządzenia, zezwól aplikacji na dostęp do zdjęć w ustawieniach systemu.",
    cameraPermissionTitle: "Wymagany dostęp do aparatu",
    cameraPermissionMessage:
      "Aby zrobić zdjęcie okazji, zezwól aplikacji na dostęp do aparatu w ustawieniach systemu.",
    filtersComingSoon:
      "Filtrowanie zaawansowane (kategorie, widełki cenowe) w przygotowaniu.",
    reportTitle: "Zgłoś ofertę",
    reportComingSoon:
      "Zgłaszanie nieprawidłowych lub wygasłych ofert będzie dostępne po podłączeniu bazy danych.",
  },
  states: {
    loadingNearby: "Wczytywanie okazji z okolicy...",
    loadingDetails: "Wczytywanie szczegółów okazji...",
    loadingNearbyStores: "Wyszukiwanie sklepów w okolicy...",
    emptySearchTitle: "Brak okazji",
    emptySearchMessage: (query: string) =>
      `Nie znaleziono ofert pasujących do „${query}”. Spróbuj użyć innych słów kluczowych lub zmienić filtry.`,
    emptyAreaTitle: "Brak aktywnych okazji",
    emptyAreaMessage:
      "W Twojej okolicy nie ma jeszcze dodanych okazji. Bądź pierwszy i podziel się promocją!",
    emptyNearbyStoresTitle: "Brak zapisanych sklepów",
    emptyNearbyStoresMessage:
      "W promieniu 5 km nie ma zarejestrowanych sklepów. Wpisz nazwę sklepu lub lokalu powyżej.",
  },
} as const;

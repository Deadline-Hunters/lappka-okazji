export const notificationsMessages = {
  errors: {
    permissionDenied:
      "Brak zgody na powiadomienia. Możesz włączyć je w ustawieniach telefonu.",
  },
  info: {
    earlyDealTitle: "Nowa okazja (20 min wcześniej ✓)",
    standardDealTitle: "Nowa okazja z ulubionych",
    dealBody: (title: string, locationName: string) =>
      `${title} • ${locationName}`,
    cardTitle: "Powiadomienia o ulubionych okazjach",
    toggleLabel: "Powiadamiaj o nowych okazjach z ulubionych kategorii",
    statusEarly:
      "Jako zatwierdzony użytkownik (+1000 głosów netto) otrzymujesz powiadomienia od razu — 20 min wcześniej niż pozostali.",
    statusStandard:
      "Okazje są widoczne na mapie od razu. Powiadomienia o ulubionych kategoriach przychodzą po 20 minutach (zatwierdzeni użytkownicy dostają je od razu).",
    statusGuest:
      "Zaloguj się, aby zsynchronizować ulubione kategorie i otrzymywać powiadomienia o nowych okazjach.",
    enablePermissionButton: "Włącz powiadomienia w telefonie",
    expoGoNote:
      "W Expo Go powiadomienia działają jako lokalne banery podczas korzystania z aplikacji.",
  },
} as const;

# Łappka Okazji

Aplikacja mobilna, która pokazuje, gdzie w okolicy można teraz coś tanio zjeść, kupić albo zrobić. Okazje nanoszą na mapę sami użytkownicy, a reszta społeczności potwierdza, że są aktualne — podobnie jak ostrzeżenia o zdarzeniach na drodze.

Do tego w jednym miejscu znajdziesz kupony rabatowe marek partnerskich i swoje punkty za aktywność — **Łappsy**.

---

## Zrzuty ekranu

| Mapa | Okazje | Szczegóły okazji |
| :-: | :-: | :-: |
| <img src="docs/screenshots/mapa.jpg" width="220" alt="Mapa okazji" /> | <img src="docs/screenshots/okazje.jpg" width="220" alt="Lista okazji" /> | <img src="docs/screenshots/szczegoly-okazji.jpg" width="220" alt="Szczegóły okazji" /> |
| **Kupony** | **Profil** | **Preferencje** |
| <img src="docs/screenshots/kupony.jpg" width="220" alt="Kupony" /> | <img src="docs/screenshots/profil.jpg" width="220" alt="Profil" /> | <img src="docs/screenshots/preferencje.jpg" width="220" alt="Preferencje" /> |
| **Dodawanie okazji** | **Logowanie** | **Potwierdzenie e-mail** |
| <img src="docs/screenshots/dodawanie-okazji.jpg" width="220" alt="Dodawanie okazji" /> | <img src="docs/screenshots/logowanie.jpg" width="220" alt="Logowanie" /> | <img src="docs/screenshots/potwierdzenie-email.jpg" width="220" alt="Potwierdzenie e-mail" /> |

---

## Co znajdziesz w aplikacji

- **Mapa** — okazje w pobliżu, wyszukiwarka, kategorie i szybkie głosowanie „Potwierdź” / „Nie ma”.
- **Okazje** — lista ofert z sortowaniem po odległości, dacie i rabacie oraz zapisywaniem na później.
- **Szczegóły okazji** — zdjęcie, cena, rabat, lokalizacja i zaufanie społeczności.
- **Dodawanie okazji** — trzykrokowy kreator: zdjęcie i szczegóły, miejsce na mapie, termin ważności i publikacja.
- **Kupony** — kody rabatowe i kody QR do pokazania przy kasie.
- **Profil** — Twoje zgłoszenia, statystyki i saldo Łappsów.
- **Preferencje** — ulubione kategorie, które podpowiadają się na mapie.
- **Konto** — rejestracja i logowanie e-mailem z kodem potwierdzającym, zapamiętana sesja i wylogowanie.
- **Tryb gościa** — przeglądaj bez zakładania konta.

---

## Jak uruchomić

Potrzebujesz **Node.js 24+**, telefonu z Androidem i aplikacji **Expo Go**. Do kont, dodawania okazji i kuponów przyda się też **Docker** z lokalną bazą Supabase.

```bash
git clone https://github.com/Deadline-Hunters/lappka-okazji.git
cd lappka-okazji
npm install
npm run supabase:start
cp apps/mobile/.env.example apps/mobile/.env
```

Po starcie Supabase skopiuj wyświetlony klucz `anon` do `apps/mobile/.env`, a następnie uruchom aplikację:

```bash
npm run mobile
```

Zeskanuj kod QR w Expo Go. Telefon i komputer muszą być w tej samej sieci Wi-Fi.

Chcesz tylko rozejrzeć się po interfejsie? Pomiń Supabase i wybierz **„Kontynuuj jako gość”** na ekranie logowania. W trybie deweloperskim działa też przycisk szybkiego logowania na konto z danych testowych.

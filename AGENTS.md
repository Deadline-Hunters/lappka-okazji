# AGENTS.md: Łappka Okazji mobile app

Context for coding agents working in this repo. The root `CLAUDE.md` imports this file, so Claude Code loads it from the repo root as well.

**Łappka Okazji** is a Polish mobile app for finding local deals ("okazje") on a map. Users report deals and confirm or deny them (Yanosik-style). It also has coupons (which are affiliate brand deals), a profile with submission history, and "Łappsy" reward points. Work is tracked in Jira project **KAN**, and the UI is designed in Figma.

## Stack

- Monorepo with npm workspaces (`apps/*`, `packages/*`). Node >= 24, npm 10. The root `package-lock.json` is the real lock file.
- `apps/mobile`: **Expo SDK 58**, React Native 0.88, React 19.3, **Expo Router** with typed routes, TypeScript `strict`, `@/*` → `apps/mobile/src/*`.
- Backend: **Supabase, run locally** (Docker + Supabase CLI, `supabase/config.toml`). Data, auth users and storage don't sync between developers, so migrations and `seed.sql` must be committed. The schema lives in `supabase/migrations`. After migration history is squashed, run `npm run supabase:reset` to recreate the local database before continuing.
- The client is in `src/lib/supabase.ts`. It reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` from `apps/mobile/.env`, which is gitignored. Never commit or print its values.
- Expo ships breaking changes every SDK release. Before writing code that touches an Expo or React Native API, check the `expo` version in `apps/mobile/package.json` (currently 58), read the matching docs at <https://docs.expo.dev/versions/v58.0.0/>, and for anything else start from <https://docs.expo.dev/llms.txt>. Never answer from memory.

## Commands (from the repo root)

```bash
npm install                 # first time; also installs the husky pre-commit hook
npm run mobile              # expo start in apps/mobile, then scan the QR code with Expo Go (Android)
npm run mobile:web          # quick check in a browser
npm run format              # Prettier --write
npm run format:check        # Prettier --check (CI)
npm run lint                # ESLint
npm run typecheck           # tsc --noEmit for apps/mobile (CI)
npm run supabase:start      # local Supabase (needs Docker)
npm run supabase:stop       # stop local Supabase
npm run supabase:reset      # reapply migrations and seed
npm run db:types            # regenerate database.types.ts from local Supabase
npm run db:types:check      # verify the committed types are current (CI)
cd apps/mobile && npx expo install <pkg>    # add deps, never a bare `npm i`
cd apps/mobile && npx expo install --check  # verify SDK-compatible versions
```

- `apps/mobile/src/lib/database.types.ts` is generated, so never edit it by hand. After changing a migration, run `npm run supabase:start` then `npm run db:types`, and commit the regenerated file.
- `npm run db:types:check` regenerates the types in memory and exits non-zero if the committed file is stale; it never writes to the file. CI runs it before the Supabase tests in `.github/workflows/supabase-tests.yml`.
- CI (`.github/workflows/ci.yml`) runs formatting, lint, type checks and mobile tests on every PR and on pushes to `develop`, `test` and `main`. The Supabase workflow runs the types check and integration tests together when database-related files, dependencies or the workflow change.
- The pre-commit hook runs `lint-staged` (Prettier check on the staged files), `git diff --check --cached`, mobile tests, lint and typecheck. Don't skip it.
- `npm run test:all` runs mobile and Supabase tests; the Supabase tests require local Supabase with seed data (`npm run supabase:start` and `npm run supabase:reset`).
- Run `format`, `lint` and `typecheck` before calling a task done.

## Rules

- **Language:** code in English, UI in Polish. English covers file, route and component names, variables, types, union values and comments. Polish covers everything the user sees: titles, labels, messages, `accessibilityLabel`s, permission strings and mock data. Legacy exception: the `DealCategory` keys (`jedzenie`, `kawa`, …) are Polish.
- **Expo Go only.** The team tests with `npx expo start` and Expo Go on Android. Don't add native modules that Expo Go doesn't ship, because that would force a dev build on everyone. Raise it with the team first. No EAS builds and no CI/CD changes for now.
- **Styling:** colors, spacing, radius and shadows come from `@/theme`, with no stray hex values. Use `StyleSheet.create`. Add new tokens only when Figma needs them, and **never change an existing value**, because that restyles other people's screens.
- **Shared files** affect everyone: `theme/index.ts`, `features/deals/types.ts`, `lib/geo.ts`, `app/(tabs)/_layout.tsx`, `package.json`/lock, `app.json`. List every change to them in the PR.
- **Mobile UX:** handle the keyboard (`keyboardShouldPersistTaps`, dismiss on drag), give every list Polish empty and error states, and keep tap targets at 44 px or more (`IconButton` adds `hitSlop`). Android comes first.
- **Errors & messages:** log with `console.error` and context; keep validation inline and don't show `Alert` popups for failures. Import `Alert` from `@/lib/alert`, not `react-native`: native platforms use the system alert, web uses SweetAlert2, and web alerts support up to two buttons. Put user-facing errors, validation messages, toasts/notices, dialogs, and loading/empty state texts in `src/messages/<domain>.ts` (or `src/messages/common.ts` when shared), grouped into `errors`, `validation`, `info`, `dialogs`, and `states` (re-exported via `@/messages`).
- **Database:** use the typed Supabase client (`createClient<Database>` with `database.types.ts`) and infer RPC/table results. Don't hand-write row types or casts.
- **Native dirs:** `ios/` and `android/` are generated (Continuous Native Generation) and gitignored. Never edit or commit them.

## Project structure

```text
apps/mobile/src/
├── app/          # Expo Router: (tabs)/, auth, add-deal, admin, deals/[id]
├── components/   # shared UI
├── features/     # admin, auth, coupons, deals (with form/), map, preferences, profile
├── lib/          # supabase, auth session, alert, format, geo, search, db types
├── messages/     # user-facing errors, validation, info, dialogs and state texts by domain
└── theme/        # colors, spacing, radius, shadows
```

- A feature lives in `src/features/<feature>/` (screen, `components/`, `types.ts`, `mock*.ts`, services, validation). Route files in `src/app/` are thin re-exports, and no non-route code goes in `src/app/`. Import with `@/`.
- `src/app/(tabs)/_layout.tsx` defines **5 tabs**: `index` = Mapa, `deals` = Okazje, `coupons` = Kupony, `profile` = Profil, `preferences` = Preferencje (favorite categories; KAN-34).
- Use **Expo Router** for all navigation. Routes live in `src/app/`: every file there is a screen, and `_layout.tsx` files define navigators. Import `Link`, `router` and `useLocalSearchParams` from `expo-router`. Docs: <https://docs.expo.dev/router/introduction.md>.

## Product decisions

- **The profile is not a social profile.** It is for points and your own history, so there are no avatars or profile photos, and `UserProfileDto` has no `avatarUrl`.
- There is **no notifications bell** until push notifications exist (KAN-22).

## Where data comes from

- **Real Supabase:** deals (list, map, details, submissions), coupons (with 10% verified-only pool reservation & atomic claims), profile (with live `net_votes` verification progress), preferences (synced for signed-in users, local AsyncStorage cache), favorite-category deal notifications queue, auth accounts.
- **On the device:** guest preferences & notification delivery dedupe cache (AsyncStorage); votes and bookmarks (in-memory `deals-interaction.tsx`, reset on reload).

## Shared UI (`src/components/`)

Check `src/components/` before writing a new button, input, chip or card. Add a shared component only when two views need it.

| Component | Use it for |
| --- | --- |
| `AppHeader` | Tab header with the app name and tab title. Rendered by the tabs layout only, which handles the top safe-area inset; the Mapa tab hides it and floats its search over the map. Screens don't draw their own top bar or add a top inset. |
| `ScreenHeader` | Header of a pushed or standalone screen: title plus optional back arrow (`onBack`) and `left`/`right` slots. |
| `SearchBar` | Every search field. `onFilterPress` shows the "Filtry" button, and `elevated` is for floating over the map. |
| `FilterChips` / `Chip` | A horizontal single-select chip row (`ChipOption<T>`: `id`, `label`, `icon` or `emoji`). `elevated` makes the chips white for use over the map. Use `Chip` for wrapping layouts. |
| `FilterSheet` | Bottom sheet with every filter option. It is opened by `SearchBar`'s "Filtry" button. |
| `SegmentedControl` | 2–3 mutually exclusive modes, e.g. profile tabs or Logowanie/Rejestracja (`tone="primary"`). |
| `Button` | Variants `primary`, `secondary`, `tonal`, `surface`, `dark`; sizes `sm`/`md`/`lg`. Supports `icon` + `iconPosition` and `loading`. |
| `IconButton` | Icon-only actions. `accessibilityLabel` is required. Variants `plain`, `muted` (modal close), `surface` (map controls). |
| `Card` | Surface container. Props `elevation` (`none`/`sm`/`md`/`lg`) and `bordered`. |
| `Badge` | Small label. Tones `highlight`, `accent`, `primary`, `muted`; optional `icon` or `dot`. |
| `PriceTag` | Price, old price and discount label. `0` renders as "Gratis". |
| `TextField` | Labelled input with `icon`, `hint`, `error` and `clearable`. Password fields get a show/hide toggle. |
| `Checkbox` | Labelled checkbox. |
| `EmptyState` / `LoadingState` | Empty, error (`tone="danger"`, optional retry `action`) and loading states. `fill` for whole screens, `card` inside scroll views. |
| `Toast` | Short confirmation, e.g. "Skopiowano kod". |

Helpers:

- `src/lib/format.ts`: `formatPrice`, `formatTimeAgo`, `formatHunters`.
- `src/lib/search.ts`: `normalizeText` and `matchesQuery`. Search ignores Polish diacritics, and every typed word must match.
- `src/lib/geo.ts`: `LatLng`, `DEFAULT_CENTER` (Kraków), `distanceInMeters`, `formatDistance`.
- `features/deals/search.ts`: `matchesDealSearch`, used by the deals list and the map.
- `features/deals/categories.ts`: `CategoryFilter` (`"all"`, `"favorites"` or a category), `categoryFilterOptions` (all, for the sheet), `quickCategoryOptions` ("Wszystkie", "Ulubione" + the 4 categories with the most deals, plus the selected one) and `matchesCategory`.
- `features/deals/useCategoryFilter.ts`: category filter state (used by Mapa). It defaults to "Ulubione" when favorite categories are set in Preferencje (`usePreferences()` from `features/preferences/PreferencesProvider`).
- Server query state uses TanStack Query (`src/lib/query-client.ts` and `src/lib/query-cache.ts`, provider in `src/app/_layout.tsx`) for profile, submission history, coupons and admin lists. Define query keys and mutation invalidations in `query-cache.ts`; include the user ID in private query keys and clear the query client on logout. The deals live store and map viewport cache remain specialized.

**Filter pattern:** chips under the search bar show the most common options, and the search bar's "Filtry" button opens a `FilterSheet` with all of them. A pick from the sheet also gets a chip. Mapa uses this for deal categories. On Okazje and Kupony the "Filtry" button is still a placeholder alert.

`theme/index.ts` holds `colors`, `radius`, `spacing` and `shadows` (`sm` for inputs and chips, `md` for list cards, `lg` for cards over the map). Use the semantic colors: `highlight`/`highlightText` for discount badges, `price` for prices, `neutralDark` for selected chips, `surfaceMuted` for idle chips.

## Map (`features/map/`)

- Requirements: Android, **must run in Expo Go**, OSM data, no API keys or cost.
- Implementation: **MapLibre GL JS + OpenFreeMap** vector tiles inside an **Expo DOM component** (`DealsMap.tsx`, `"use dom"`). maplibre-gl is loaded as UMD 5.x from unpkg with SRI, because Metro breaks its worker and v6 is ESM-only. The npm package is used for types only.
- OSM tile policy: the "© OpenStreetMap contributors" attribution must **never be covered**, which is why the preview card sits above the attribution bar. Don't prefetch tiles or download them for offline use (<https://operations.osmfoundation.org/policies/tiles/>).
- DOM component gotchas:
  - Drive the map through props. Camera moves go through a `CameraTarget` prop with an incrementing `id`.
  - Function props passed to the DOM component must be `async`.
  - Open links with `Linking`.
  - Never set CSS `position` on marker elements.
  - OpenFreeMap "liberty" defaults to English labels, so they are overridden with `name:pl`.
- Ruled out, so don't re-propose them: `react-native-maps` (OSM returns 403 in Expo Go), `expo-maps` (Google only, no Expo Go), native MapLibre RN (needs a dev build), CARTO basemaps (needs a key).
- **Pins load per visible area (KAN-60/61):** `DealsMap` reports its bounds through `onBoundsChange` after load and every `moveend`. `useViewportDeals` debounces (300 ms), pads the area by 50%, cancels outdated requests and calls the `deals_in_bounds` RPC (300 pins, one extra row means "Przybliż mapę…"). It skips the request while the view stays inside a complete loaded area, and reloads the view when the signed-in account changes. Markers are updated by id, so unchanged pins are not redrawn. Deals from the shared live store (e.g. just published) are merged in when they fall inside the loaded area. Test with `node --test apps/mobile/src/features/map/viewportBounds.test.mjs` and `docker exec -i supabase_db_lappkaOkazji psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/deals_in_bounds.sql`.
- **Same-promotion pin grouping (KAN-89):** `pinGrouping.ts` groups visible deals that represent the same promotion (`deal.id` or matching category, normalized title and price/discount) within `15 m` (`PIN_GROUP_RADIUS_METERS`) into one pin with a `×N` badge; tapping opens `DealPreviewCard` without changing zoom and lets the user switch between grouped deals (`1 z N`). When zoomed out below `16` (`CLUSTER_MAX_ZOOM`), `pinCluster.ts` merges `DealPinGroup`s within `64 px` (`CLUSTER_RADIUS_PX`) into InPost-style circular count badges centered on their center of gravity; tapping a cluster flies to its expansion zoom.
- Map code layout: decisions live in pure functions, and hooks and components only wire them up.
  - `MapScreen.tsx` composes `useMapDeals` (viewport pins + live deals, search and category filter, markers), `useMapSelection` (selected pin/group/cluster state), `useMapCamera` / `useFitResults` (camera targets, fitting the camera to results), `useDealFocus` (opening a deal from another screen via `?dealId=…&focusNonce=…`), `MapDealPreview` and `MapNotices`.
  - `DealsMap.tsx` (DOM component) uses `loadMapLibre.ts` (CDN + SRI), `mapStyleSetup.ts`, `mapMarkerSync.ts`, `mapElements.ts` (pin DOM elements) and `mapCss.ts` (pin CSS).
  - Pure helpers: `camera.ts` (targets, MapLibre camera command, when to fit results), `markerDiff.ts` (which pins to redraw), `viewportBounds.ts` (areas, live-deal merge), `pinGrouping.ts` (same-promotion grouping within 15 m), `pinCluster.ts` (zoom-out pixel-space center-of-gravity clustering) and `mapDeals.ts` (filter, markers, focus target). `camera.ts`, `markerDiff.ts` and `viewportBounds.ts` have no runtime imports and run directly under `node --test`; `mapDeals.ts`, `pinGrouping.ts` and `pinCluster.ts` use `registerHooks` in their tests.
- `LogBox.ignoreLogs(["DomWebView.injectJavaScript"])` in the root layout works around an SDK 58 bug. Leave it in.

## Auth & accounts

- Email/password through Supabase. Local email signups require a six-digit confirmation code; view messages in the Mailpit UI at <http://127.0.0.1:54324>. The seeded users are already confirmed. After changing `supabase/config.toml`, restart Supabase with `npm run supabase:stop` and `npm run supabase:start`; a database reset is not needed.
- Registration profiles (KAN-47): the `auth.users` trigger copies optional `first_name`, `last_name` and `username` metadata into a new profile; otherwise it generates a unique username. Existing profiles are not overwritten. Test with `node --test supabase/tests/registration-profile.test.mjs` and `docker exec -i supabase_db_lappkaOkazji psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/registration_profile.sql` against local Supabase.
- Profile profanity filter (KAN-85): `src/lib/profanity.ts` is the shared Polish profanity filter used by deals, registration and profiles, and `public.profiles` (`first_name`, `last_name`, `username`) is independently validated by the `profiles_check_profanity` trigger in Postgres. Test with `node --test supabase/tests/profile-profanity.test.mjs` against local Supabase.
- Dev login shortcut: the auth screen has a `[DEV] Zaloguj` button that signs in as the first seeded user (`kamil.seed@example.com` / `password`, seeded as `is_admin = true`). It needs a running local Supabase (`npm run supabase:reset` loads the seed).
- Session storage: on Android and iOS, the Supabase session is encrypted with AES-GCM in AsyncStorage, with the key in SecureStore. Existing plaintext sessions are migrated on first access; do not remove the old value before the encrypted write succeeds. SecureStore is unavailable on web, so the existing browser storage is retained there. Token auto-refresh follows the native app's foreground state.
- Logout (KAN-48): logout clears the Supabase session, in-memory screen state and local app data, including preferences. Native AsyncStorage is cleared in bulk; on web, only keys prefixed `lappka.` or `lappka:` are removed after Supabase clears its own session keys. New web app data must use one of those prefixes. Persistent session and pending-logout markers keep cleanup retryable after a restart; remove them only after cleanup succeeds. `SIGNED_OUT` also initiates cleanup when it did not originate from the logout button.
- Guest mode (KAN-63): „Kontynuuj jako gość” lets people browse without an account (`isGuest` in `useAuthSession()`). Wrap every action that needs an account (voting, bookmarking, adding deals) with `useRequireAccount()` from `@/lib/auth-session`. An account action opens auth without discarding the guest's current screen; after sign-in or email confirmation, navigation returns there. Update the allowlist in `auth-navigation.ts` when adding routes that can be restored after sign-in.
- Google/Apple sign-in is announced but not implemented.

## Deal submission form (`features/deals/form/`)

- Route `/add-deal`. Guests can open the form, but publishing requires an account.
- Three steps: photo (`expo-image-picker`, camera or library), title, category and optional price; location on the map with GPS, a draggable pin and nearby stores from the `locations_near` RPC; validity date, optional description and a summary.
- A shared Polish profanity filter (`src/lib/profanity.ts`) runs locally before submission.
- Duplicate active promotions are blocked at the same store, within `10 m`, or when already covered by an active store-chain offer: `features/deals/dealTitleSimilarity.ts` (with the shared `src/lib/polish-stopwords.ts` dictionary synced to `public.polish_stopwords`) and `features/deals/duplicateDeal.ts` check local deals in Step 2 and before upload, while Postgres `find_duplicate_deal` and `submit_deal` (SQLSTATE `23505`, `detail` = existing title) enforce the same rules authoritatively before creating custom locations. Expired and rejected deals do not block re-submission. Test with `node --test apps/mobile/src/features/deals/duplicateDeal.test.mjs`, `node --test supabase/tests/polish-stopwords.test.mjs`, `node --test supabase/tests/duplicate-deal-submission.test.mjs`, and `node --test supabase/tests/duplicate-deal-parity.test.mjs`.
- The database independently validates submitted and edited text with its own dictionary. Keep it aligned with the mobile dictionary and run `node --test supabase/tests/profanity-dictionary.test.mjs` after changing either.
- Photos go to the `deal-images` bucket under `${userId}/…` (RLS restricts writes to the owner). The `submit_deal` RPC creates the deal; orphaned photos are cleaned up if the RPC fails.
- **Store chains (KAN-67 storage, KAN-68 display):** `locations.brand_id` links a store to a chain and `deals.brand_id` marks an offer as chain-wide; both are nullable (NULL = standalone store / normal single-store deal). A chain-wide offer is stored once: `deals.brand_id` is set and `deals.location_id` keeps the reporting store, which is always required. `deals_validate_brand_scope` rejects a row whose `brand_id` does not match the reporting store's chain, and clients cannot write `deals.brand_id` directly, so the scope is fixed at creation. `locations_near` returns `brand_id`/`brand_name`, and Step 3 shows the „Dodaj ofertę do wszystkich sklepów w sieci” checkbox only for linked stores. The client sends only `p_apply_to_all_stores`; `submit_deal` derives the brand from the selected store and never accepts a client brand id, and caps chain-wide submissions at 3 per user per 24 hours. `deals_near` and `deals_in_bounds` expand a chain deal into one row per matching branch with an indexed `OR` join (reporting store or any branch of the chain): `location_id`/name/address/coordinates are the displayed branch, while `deal_brand_id`/`deal_brand_name` describe the deal's chain scope (NULL for normal deals, even at a linked store). `Deal.locationId` therefore makes the same deal id appear more than once, so use `dealDisplayKey()` for list keys, map marker ids and local cache keys; votes, bookmarks and details routes still use the real `deal.id`. Details accept an optional `locationId` route param and `fetchDealById` only uses that branch when it belongs to the deal's brand.

## Gotchas

- **Windows line endings:** with `core.autocrlf=true`, files are checked out with CRLF, and Prettier (which expects LF) flags them. The hook then rejects files you edited. Run `npm run format`, or `npx prettier --write <files>`, before committing. To check without rewriting, use `npx prettier --check --end-of-line auto .`.
- **Several clones on one machine:** Metro's cache is shared between clones. If the map fails with `Unable to resolve "../<other-clone>/…/DealsMap.tsx"`, restart with `cd apps/mobile && npx expo start --clear`. `npm run mobile -- --clear` does not forward the flag.
- **Alerts:** import `Alert` from `@/lib/alert`, not `react-native`. Native platforms use the system alert; web uses SweetAlert2. Web alerts support up to two buttons.
- **Email confirmation:** local email signups require a six-digit confirmation code. View messages in the Mailpit UI at `http://127.0.0.1:54324`. After changing `supabase/config.toml`, restart Supabase with `npm run supabase:stop` and `npm run supabase:start`; a database reset is not needed. The seeded users are already confirmed.
- **Registration profiles (KAN-47):** the `auth.users` trigger copies optional `first_name`, `last_name` and `username` metadata into a new profile; otherwise it generates a unique username. Existing profiles are not overwritten. Test with `node --test supabase/tests/registration-profile.test.mjs` and `docker exec -i supabase_db_lappkaOkazji psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/registration_profile.sql` against local Supabase.
- **Seed regression:** run `node --test supabase/tests/seed.test.mjs` against local Supabase to check fresh seeded users, repeat loading, and profile recovery. It temporarily deletes seeded users and related rows inside a rolled-back transaction, so run it when those rows are not in use.
- **Guest mode (KAN-63):** „Kontynuuj jako gość” lets people browse without an account (`isGuest` in `useAuthSession()`). Wrap every action that needs an account (voting, bookmarking, adding deals) with `useRequireAccount()` from `@/lib/auth-session`. An account action opens auth without discarding the guest's current screen; after sign-in or email confirmation, navigation returns there. Update the allowlist in `auth-navigation.ts` when adding routes that can be restored after sign-in.
- **Expo Go can't connect:** turn off your VPN or try `npx expo start --tunnel`.
- **Personal data masking (KAN-35):** `authenticated` can no longer select `profiles.first_name` / `last_name` (column grants; `select("*")` on `profiles` fails with `42501`). Read them through `get_my_personal_data_masked()` (starred, e.g. `K*****`, `k****@e****.com`) or `reveal_my_personal_data(p_password)`, which checks the password in the database and returns `status` = `ok`, `invalid_password` or `too_many_attempts` (5 wrong passwords per 15 minutes). The UI is `PersonalDataCard` in the profile. Never log the reveal request. Test with `node --test supabase/tests/personal-data-masking.test.mjs` against local Supabase.
- **Admin panel (KAN-66):** route `/admin` (linked from `ProfileScreen` for active `is_admin` accounts). `profiles.is_admin`, `is_banned`, `ban_reason`, `banned_at` are readable by the owner via column `SELECT` grants but never client-updatable. Admins review reported/hidden deals (`admin_list_moderation_deals`, `admin_moderate_deal`), manage `brands` and `coupons` via admin RLS policies (listing coupons through `admin_list_coupons`), and manage users (`admin_list_users`, `admin_set_user_ban`, `admin_set_user_verified`). Banned users are blocked by `private.reject_banned_user()` triggers on `deals`, `deal_reports`, and `deal_votes`. Test with `node --test supabase/tests/admin-panel.test.mjs` against local Supabase.
- **Verified users, 10% coupon reservation & early notifications (KAN-91):**
  - Users automatically earn `profiles.is_verified = true` when `profiles.net_votes` (`SUM(confirmations - denials)` across visible deals) reaches `+1000` (`verification_net_votes_threshold()`). `profiles.verified_override` (`NULL` = auto, `true`/`false` = manual admin override) keeps `admin_set_user_verified` authoritative without being overwritten by vote triggers. `deals_near`, `deals_in_bounds`, and `deals` queries expose `author_username` and `author_is_verified` via `SECURITY DEFINER` computed fields so `DealAuthorBadge` renders the checkmark on deal cards, details, and map preview without opening `public.profiles`. Test with `node --test apps/mobile/src/features/profile/utils/verificationProgress.test.mjs`, `node --test supabase/tests/user-verification.test.mjs`, and `node --test supabase/tests/deal-author-verification.test.mjs`.
  - Each coupon has `total_quantity` and `claimed_count` plus `public.coupon_claims`. The last `10%` (`ceil(total * 0.10)`, `0` when `total <= 1`, shared by SQL `coupon_reserved_quantity()` and `features/coupons/couponPool.ts`) is reserved for verified non-banned users. `list_available_coupons()` masks `code`/`qr_code` until claimed; `claim_coupon()` claims atomically with `FOR UPDATE`; direct table `SELECT` on `coupons` is restricted to non-secret columns, so secrets are only readable through `list_available_coupons()` (after claiming) and the admin-only `admin_list_coupons()`, while `coupons_read_anon` / `coupons_read_authenticated` block direct reads of reserved-zone coupons for `anon` and unverified non-claimants. Test with `node --test apps/mobile/src/features/coupons/couponPool.test.mjs`, `node --test apps/mobile/src/features/coupons/services/couponService.test.mjs`, and `node --test supabase/tests/coupon-reservation.test.mjs`.
  - `public.user_preferences` syncs `favorite_categories` and `notifications_enabled` for signed-in users (`upsert_my_preferences`), while `LocalPreferencesService` keeps guest/offline support. Deals stay visible on the map immediately, while `deals_enqueue_favorite_notifications` queues `public.deal_notifications` rows with `deliver_at = now()` for verified subscribers and `now() + interval '20 minutes'` for others (enforced by RLS `deliver_at <= now()`, `list_due_deal_notifications`, `acknowledge_deal_notifications`, and `claim_due_push_notifications` for `service_role`). `DealNotificationsRuntime` presents local OS notifications via `expo-notifications` (`trigger: null`, Android channel `favorite-deals`, dedupe key `lappka.notifications.delivered.v1`) so notifications work in Expo Go on Android, while remote `getExpoPushTokenAsync()` is skipped in Expo Go (`ExecutionEnvironment.StoreClient`) to avoid SDK 58 Android FCM errors. Test with `node --test apps/mobile/src/features/preferences/services/remotePreferencesSync.test.mjs`, `node --test apps/mobile/src/features/notifications/notificationDedupe.test.mjs`, `node --test apps/mobile/src/features/notifications/services/dealNotificationsService.test.mjs`, and `node --test supabase/tests/early-deal-notifications.test.mjs`.
- **Optional deal prices (`null` / `undefined` vs `0`):** in `public.deals`, `price` is nullable (`null` = price not specified, e.g. `-30%` or `2+1`; `0` = `"Gratis"`). Always guard with `price != null` before relational comparisons (`>`, `<`, `<=`, `>=`) or `"Gratis"` fallbacks: in JS, `undefined > 0` evaluates to `false` (so an unguarded `price > 0 ? formatPrice(price) : "Gratis"` wrongly labels missing prices as `"Gratis"`), while `null` coerces to `0` (`null >= 0` and `null <= oldPrice` are `true`, which would miscalculate discounts as `100%`). Prefer `PriceTag` or explicit `price === 0` / `price != null` checks.

## Git

- Long-lived branches are `main`, `test` and `develop`. **PRs target `develop`.**
- Feature branches are named `feature/KAN-<n>-<slug>`. Jira links PRs by the `KAN-<n>` key, so keep it in the branch name and the PR title.
- Commits use Conventional Commits with the ticket as scope, in English, e.g. `feat(KAN-32): map header, search and deal voting`.

## Documentation

- Keep `AGENTS.md` accurate about features, setup, architecture and how to run the project. Update it in the same task when behavior changes, and never describe mocks or plans as done.
- Don't duplicate volatile details (versions, script lists, file inventories); point to `package.json` and the source instead.

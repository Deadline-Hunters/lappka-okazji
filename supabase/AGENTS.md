# AGENTS.md: Supabase backend & database

Context for coding agents working on the Łappka Okazji backend.

**Keep this file up to date in the same task as any backend change.** If you change the schema, RPCs, RLS/security, seed data, local workflow, test commands or gotchas, update this file and never describe mocks or plans as done.

The backend is a **local Supabase stack** (Docker + Supabase CLI, Postgres 17) configured by `supabase/config.toml`. Data, auth users and storage don't sync between developers, so every schema change goes into a committed migration and any seed change into `supabase/seed.sql`. There is no hosted backend used during development.

## Backend overview

### Local stack

- Supabase CLI runs Postgres, PostgREST (`public` schema exposed; `private` is internal only), Auth, Storage and a local SMTP inbox (Mailpit at <http://127.0.0.1:54324>). PostGIS and citext live in the `extensions` schema.
- Auth uses email/password with confirmations enabled (six-digit OTP, Polish template in `supabase/templates/confirmation.html`). Seeded users are already confirmed.
- Storage has one public `deal-images` bucket with image-type/size limits; seeded files live in `supabase/seed-storage/deal-images`.
- The mobile client connects through `apps/mobile/src/lib/supabase.ts` using variables from `apps/mobile/.env` (gitignored). Never commit or print their values.
- `apps/mobile/src/lib/database.types.ts` is generated from the local `public` schema by `scripts/db-types.mjs`. Never edit it by hand.

### Data model (`public`)

All tables have RLS enabled; see [Security model](#security-model).

| Table | Purpose / key points |
| --- | --- |
| `profiles` | One row per `auth.users` id: names, unique case-insensitive username, age, consents, verification, Łappsy balance, admin/ban fields. Owners read/update their own row; names are hidden by column grants and admin/ban fields are never client-updatable. |
| `deals` | User-reported promotions: reporting `location_id`, optional `brand_id` (non-null = chain-wide), category, text, nullable price (`NULL` = unspecified, `0` = "Gratis", discounts), validity, verified `image_url` path, vote counters and moderation state/audit fields. |
| `deal_votes` | One vote per user per deal (`confirm`/`deny`); triggers sync the deal counters. |
| `locations` | Stores/points with PostGIS coordinates, optional `osm_id` and optional chain `brand_id`. Publicly readable. |
| `categories` | Seeded deal categories. Publicly readable. |
| `brands` | Partner/store-chain brands. Publicly readable, admin-writable. |
| `coupons` | Affiliate brand coupons linked to a brand/category. Publicly readable, admin-writable. |
| `bookmarked_deals` | Per-user saved deals; owner-only RLS. |
| `deal_reports` | One report per user per deal; owners can read their own, writes go through `report_deal`. |
| `profanity_words`, `polish_stopwords` | Internal dictionaries mirrored by mobile code; no API access. |
| `personal_data_reveal_attempts` | Rate-limit log for personal-data reveals; no API access. |

Visibility: `approved` and `in_moderation` (reported but still visible) deals are public; `needs_approval`, `pending` and `rejected` deals are hidden from the public map/list but visible to their owner and admins.

### Functions / RPCs

- **Read deals/places:** `deals_near`, `deals_in_bounds`, `locations_near`. They return only visible, non-expired deals and expand a chain-wide deal into one row per matching branch (displayed branch in `location_id`/coordinates, chain scope in `deal_brand_id`/`deal_brand_name`).
- **Deal write path:** `submit_deal` (validates content/profanity/image ownership/rate limits/duplicates, creates a custom location when needed, derives chain scope from the selected store), `find_duplicate_deal`, `report_deal`, plus internal title-matching helpers.
- **Content filtering:** `contains_profanity` uses `profanity_words` and is called by `submit_deal`, the profile trigger and the moderation trigger.
- **Profile:** `get_my_profile_stats`, `get_my_personal_data_masked`, `reveal_my_personal_data` (checks the password in the database and rate-limits attempts).
- **Admin:** `admin_list_moderation_deals`, `admin_moderate_deal`, `admin_list_users`, `admin_set_user_ban`, `admin_set_user_verified`; all check `private.is_admin()`.
- **Private schema:** `private.is_admin()`, `private.is_current_user_banned()`, `private.reject_banned_user()` and masking helpers; not exposed by PostgREST.

### Triggers

- `on_auth_user_created` → `handle_new_user()` creates the profile from signup metadata (generates a unique username when none is supplied) and never overwrites an existing profile.
- Registration-details and profanity triggers validate new/changed profile names, username, age and terms acceptance.
- Triggers maintain `updated_at` and deal vote counters.
- `deals_protect_moderation` blocks client changes to `moderation_status`, validates changed content, and resets material edits to `needs_approval`.
- `deals_validate_brand_scope` enforces that a chain-wide deal's `brand_id` matches its reporting store's chain.
- `*_reject_banned_user` triggers block banned users from writing deals, reports and votes.

### Security model

- RLS is enabled on every `public` table. `anon` can read public catalog data and call public read RPCs; `authenticated` gets owner-scoped policies for profiles, bookmarks, votes and reports plus public-read policies.
- Privileges are explicit: revoke by default and grant only what is needed. New RPCs need an explicit `grant execute` for the roles that call them.
- `SECURITY DEFINER` functions must pin `search_path`; internal helpers belong in `private`. Clients never write deal moderation state, `created_by` or chain scope directly.
- `authenticated` cannot select `profiles.first_name`/`last_name` (`select("*")` on `profiles` fails with `42501`) and cannot update admin/ban columns.
- Storage policies scope `deal-images` writes/deletes/own-folder reads to the user's folder; `deals.image_url` and `submit_deal` only accept verified objects there.

## Commands

```bash
npm run supabase:start      # local Supabase (needs Docker)
npm run supabase:stop       # stop local Supabase
npm run supabase:reset      # reapply migrations and seed
npm run db:types            # regenerate apps/mobile/src/lib/database.types.ts from local Supabase
npm run db:types:check      # verify the committed types are current (CI; never writes)
```

- After changing a migration: `npm run supabase:start` then `npm run db:types`, and commit the regenerated `apps/mobile/src/lib/database.types.ts`.
- `npm run db:types:check` regenerates the types in memory and exits non-zero if the committed file is stale. The Supabase CI workflow runs it before the integration tests when database-related files, dependencies or workflow files change.
- `npm run test:supabase` runs `node --test "supabase/tests/*.test.mjs"` and requires local Supabase with seed data (`npm run supabase:start` and `npm run supabase:reset`). The tests verify they target local Supabase and use keys from `supabase status`.
- SQL tests run directly in the local database container: `docker exec -i supabase_db_lappkaOkazji psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/<file>.sql`. They roll back their changes.
- Migration history was squashed into `20261208145330_squashed_schema.sql`; after a squash or on an existing DB from before the squash, run `npm run supabase:reset`.

## Migrations & database rules

- Add a new timestamped migration under `supabase/migrations/` for every schema/function/policy/grant change; never edit an existing shared migration.
- Keep schema changes, grants/revokes, policies, comments and function privileges together so a fresh `supabase db reset` ends in the intended state.
- New tables need RLS enabled, explicit policies and explicit grants/revokes. Never leave a table without RLS.
- New `SECURITY DEFINER` functions need `set search_path` and revoked default execute privileges. Don't expose internal helpers in `public`.
- Keep the server profanity dictionary aligned with `apps/mobile/src/lib/profanity.ts`, and `public.polish_stopwords` + duplicate-title helpers aligned with `apps/mobile/src/lib/polish-stopwords.ts` and `features/deals/duplicateDeal.ts`. The profanity, stopwords and duplicate-parity tests catch drift.
- Regenerate and commit `database.types.ts` after any schema or function signature change. Mobile code must use the typed client and infer RPC/table results instead of hand-writing row types or casts.
- `supabase/seed.sql` must stay idempotent (re-runnable on top of itself). It defines the dev users (`kamil.seed@example.com`, `anna.seed@example.com`, `piotr.seed@example.com`, `zofia.seed@example.com`, password `password`, confirmed; Kamil is admin) and sample catalog/deal data.

## Feature notes & gotchas

- **Auth & email confirmation:** local signups need a six-digit code; read messages in Mailpit. Seeded users are already confirmed. After changing `supabase/config.toml`, restart Supabase (`npm run supabase:stop` then `npm run supabase:start`); no reset needed.
- **Registration profiles (KAN-47):** the auth trigger copies optional registration metadata into a new profile or generates a unique username; existing profiles are never overwritten. Test with `registration-profile.test.mjs` and `registration_profile.sql`.
- **Profile profanity (KAN-85):** the `profiles_check_profanity` trigger rejects profanity in names/usernames on insert/update. Test with `profile-profanity.test.mjs`.
- **Deal submission & photos (KAN-14):** `submit_deal` validates the image against the `deal-images` bucket and owner folder, checks profanity, enforces per-user rate limits and duplicate rules. Test with `deal-submission.test.mjs`.
- **Duplicate deals (KAN-89):** active duplicates at the same store, within the configured distance, or covered by an active chain-wide offer are blocked; expired/rejected deals don't block. Duplicates raise SQLSTATE `23505` with the existing title in `detail`. Matching uses normalized product tokens and the synced stopwords dictionary. Test with `duplicate-deal-submission.test.mjs`, `duplicate-deal-parity.test.mjs`, `polish-stopwords.test.mjs` and the mobile duplicate-deal tests.
- **Store chains (KAN-67 storage, KAN-68 display):** `locations.brand_id` links a store to a chain and `deals.brand_id` marks a chain-wide offer. A chain-wide deal is stored once at its reporting store and expanded to branches at read time by `deals_near`/`deals_in_bounds`; clients only send `p_apply_to_all_stores` and never set `deals.brand_id`. Test with `deals_in_bounds.sql` and `deals-view.test.mjs`.
- **Map viewport (KAN-60/61):** `deals_in_bounds` returns visible, non-expired deals in the bounding box ordered by distance from the center and lets callers detect truncation by requesting an extra row; it uses the location index for normal boxes and a plain coordinate filter for very wide boxes. Test with `deals_in_bounds.sql` and `deals-view.test.mjs`.
- **Deal reports & moderation:** `report_deal` allows one report per user per deal; early reports flag the deal (`in_moderation`, still visible), enough distinct reports hide it (`needs_approval`) until a moderator acts. Material client edits reset a deal to `needs_approval`. Test with `admin-panel.test.mjs`.
- **Personal data masking (KAN-35):** read names through `get_my_personal_data_masked()` or reveal them with `reveal_my_personal_data(p_password)`, which checks the password in the database and rate-limits wrong attempts; never log the reveal request. Test with `personal-data-masking.test.mjs`.
- **Admin panel (KAN-66):** admins moderate deals, manage brands/coupons via admin RLS policies, and ban/verify users through the `admin_*` RPCs; banned users are blocked by triggers. The mobile route is `/admin`. Test with `admin-panel.test.mjs`.
- **Seed regression:** `seed.test.mjs` checks fresh seeded users, repeat loading and profile recovery. It temporarily deletes seeded users inside a rolled-back transaction, so run it when those rows are not in use.
- **Profanity SQL test:** `profanity.sql` checks `contains_profanity` normalization and benign inputs.
- **Test naming:** node integration tests are `supabase/tests/*.test.mjs` (run with `npm run test:supabase` or `node --test <file>`); SQL tests are `supabase/tests/*.sql` and run in the local DB container.

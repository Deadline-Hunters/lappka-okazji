# Security & privacy findings

### 1. Deal photos are published with original EXIF metadata (including GPS location) — High

**Locations**

- `apps/mobile/src/features/deals/form/Step1Details.tsx` (`launchImageLibraryAsync` / `launchCameraAsync` use `allowsEditing: true`, `quality: 0.8`)
- `apps/mobile/src/features/deals/services/dealImageService.ts` (fetches the returned URI as a blob and uploads it unchanged)
- `supabase/migrations/20261208145330_squashed_schema.sql` (`deal-images` bucket is `public`, serves originals with no metadata stripping)

**Impact**

- On Android, `expo-image-picker`'s crop/compression exporters copy EXIF metadata (`copyExifData` / `ImagePickerConstants.EXIF_TAGS` include GPS tags, altitude, device/artist, timestamps). On iOS, edited/compressed output may also retain EXIF; the web picker returns the original file blob untouched.
- The client uploads the file without stripping metadata, and the public bucket URL serves the original bytes. Anyone with the image URL (and the image URLs are returned by public deal RPCs) can read the submitter's GPS coordinates (often home/work), device model and timestamps, even though the app masks personal data elsewhere.
- The client sends no explicit `exif: false` and does not re-encode/strip metadata before upload; server-side validation checks only path/extension/existence.

**Recommendation**

- Strip EXIF/APP metadata before upload (e.g. re-encode with `expo-image-manipulator` and do not pass through metadata, or strip on the server/storage pipeline via an Edge Function or transform). Verify on both native and web. Until fixed, consider making the bucket private and serving stripped derivatives.

### 2. Public `deals` table exposes moderation metadata and author/administrator UUIDs — Medium

**Locations**

- `supabase/migrations/20261208145330_squashed_schema.sql`:
  - `GRANT SELECT ON TABLE public.deals` to `anon` and `authenticated` (lines ~764–806)
  - `deals_select_approved_or_own` RLS allows `approved` / `in_moderation` rows to everyone
  - `moderated_by`, `moderated_at`, `rejection_reason`, `moderation_status`, `created_by`, `brand_id`, etc. are readable columns
- `supabase/migrations/20261212120000_kan67_store_chains.sql` adds brand/chain columns to the same table

**Impact**

- Although the mobile app selects explicit safe columns, the table-level `SELECT` grant lets any visitor with the anon key query all columns of visible deals directly through PostgREST.
- This leaks `created_by` (user UUIDs) and, for moderated/rejected rows that an author or admin can see, `moderated_by` (admin UUID), `moderated_at`, `rejection_reason` and `moderation_status`. It also exposes internal store-chain scope fields. This enables cross-referencing user activity and identifying administrators, and is broader than the product-visible data contract.

**Recommendation**

- Replace table-level `SELECT` with column-level grants for public columns only, or expose deals through security-barrier RPCs/views that return only product fields. Revoke read access to `created_by`, `moderated_by`, `moderated_at`, `rejection_reason`, `moderation_status`, `brand_id`/chain internals as appropriate from `anon`/`authenticated` (keeping author access to own moderation reason via an RPC if needed).

### 3. Profile registration invariants can be bypassed after signup — Low

**Locations**

- `supabase/migrations/20261208145330_squashed_schema.sql`:
  - `GRANT UPDATE (first_name, last_name, username) ON public.profiles` to `authenticated`
  - `profiles_update_own` RLS allows self-updates
  - `require_profile_registration_details` trigger is `BEFORE INSERT` only
- `supabase/migrations/20261211000000_profile_profanity_filter.sql` covers profanity on update, but not required fields/format

**Impact**

- `require_profile_registration_details` enforces non-empty first/last name, age, terms acceptance on insert, but updates can set `first_name`/`last_name` to empty/whitespace or `NULL`, and `username` to `NULL` (the unique/regex check permits `NULL`). The test suite even documents whitespace-only first names being accepted after update.
- This undermines registration data integrity (display names, future identity/abuse handling) though it only affects the user's own row.

**Recommendation**

- Add a `BEFORE INSERT OR UPDATE` trigger (or extend the existing one) that rejects blank/null names and invalid usernames on update, while allowing `NULL` username only if the column is meant to stay optional (`CHECK` for format on non-null values).

### 4. Banned users can still update their profile, write bookmarks, and manage storage — Low/Medium

**Locations**

- `supabase/migrations/20261208145330_squashed_schema.sql`:
  - `private.reject_banned_user()` triggers exist only on `deals`, `deal_reports`, `deal_votes` (lines ~2815–2825)
  - `bookmarked_deals_insert_own` has no ban check
  - `storage.objects` policies `deal_images_auth_insert` / `deal_images_auth_delete` have no ban check
  - `profiles_update_own` has no ban check

**Impact**

- A banned account can continue to modify its profile, bookmark deals, and upload/delete images in its `deal-images` folder (and thus consume storage and publish public files), even though it cannot submit/vote/report. If bans are meant as a full write lock, this is a partial enforcement gap. Public-URL uploads can be abused for hosting arbitrary content.

**Recommendation**

- Add `private.reject_banned_user()` triggers to `profiles`, `bookmarked_deals`, and enforce the ban check in storage RLS policies (or via a storage metadata trigger / Edge Function). Decide explicitly which actions banned users may still keep (e.g. reading, logout).

### 5. Open image bucket allows unauthenticated-abuse-style storage consumption and orphaned files — Medium/Low

**Locations**

- `supabase/migrations/20261208145330_squashed_schema.sql` (`deal-images` bucket: `public`, 5 MiB limit, MIME list; insert/delete policies only check `bucket_id` and own folder)
- `apps/mobile/src/features/deals/services/dealImageService.ts` (upload + cleanup only on failed submission)
- `apps/mobile/src/features/deals/services/dealSubmissionService.ts` (cleanup only when `submit_deal` fails)
- No deal-delete image cleanup; deleting a row leaves the storage object publicly accessible

**Impact**

- Any authenticated (including newly signed-up or banned) user can upload unlimited 5 MiB objects to their own folder without ever creating a deal; `supabase.storage.upload` accepts any bytes with a valid MIME header (`contentType` is client-supplied), so files are not verified as real images or scanned. Since the bucket is public, uploaded files are publicly served. This enables storage/cost exhaustion and hosting of unwanted content on the project domain.
- When a deal is deleted (or a submission is abandoned after upload), the corresponding `deal-images/...` object is not deleted, so public orphaned images remain indefinitely.

**Recommendation**

- Validate object magic bytes/content type server-side (storage transform/Edge Function or worker), add per-user upload quotas/rate limits, and delete images when deals are deleted (DB trigger or server job). Consider making the bucket private with signed/public-read RPC or CDN, and enforce a "referenced by a deal" cleanup job for orphans. At minimum, restrict uploads during moderation/first-deal flow and add periodic orphan cleanup.

### 6. `report_deal` leaks hidden-deal existence and status to any authenticated user — Low

**Locations**

- `supabase/migrations/20261208145330_squashed_schema.sql` (`report_deal`, lines ~2423–2504)

**Impact**

- `report_deal` is `SECURITY DEFINER` and reads any deal by UUID without checking visibility. It distinguishes:
  - unknown deal (`23503`),
  - own deal (`22023`),
  - existing hidden/rejected/pending/needs-approval deal (inserts a report, returns the current `moderation_status`, including `needs_approval` / `rejected`),
  - visible deal (updates status / returns status).
- An authenticated user with a guessed or leaked UUID can enumerate hidden deal UUIDs and learn whether a deal exists and its moderation state. The UUIDs are not sequential, but `created_by` and other paths may leak them if finding #2 is exploited.

**Recommendation**

- Reject reports for deals the caller cannot see (except possibly own visible deals) with a uniform error/response; do not return `moderation_status` for hidden deals. Alternatively check visibility with the same predicate as the `deals` select policy before acting/returning.

### 7. Report reasons are not filtered and are shown verbatim to admins — Low (observation / defense-in-depth)

**Locations**

- `supabase/migrations/20261208145330_squashed_schema.sql` (`deal_reports.reason` only limited to 500 chars; `report_deal` trims and stores; `admin_list_moderation_deals` returns `report_reasons`)
- `apps/mobile/src/features/admin/services/adminClient.ts` / admin UI renders them as text

**Impact**

- Any authenticated user can submit arbitrary text (including profanity/phishing links) as a report reason, which appears to admins in the moderation UI. React Native escapes text so there is no XSS, but it is a social-engineering/spam surface and inconsistent with the profanity filtering applied elsewhere. Might be acceptable for moderation context; keep as low-priority hardening.

**Recommendation**

- Apply the shared profanity filter (and optionally URL stripping) to `report_deal` reasons, or clearly label reporter-supplied text in the admin UI.

# KAN-67: Store-chain deals — implementation plan

Status: steps 1 and 2 implemented.

Branch: `feat/KAN-67-store-chains`, rebased onto `develop`.

## Goal

Let a user reporting a deal mark it as valid for every store in a chain. Today every deal belongs to exactly one `locations` row, and creating one deal per branch would duplicate the same offer many times. A chain-wide offer is stored once, associated with a `brands` row, and displayed at every branch during step 2.

The work is split into two explicit steps:

1. **Add chain-wide offers** — schema, seed data, form state, the Step 3 checkbox and submission. Step 1 only stores the chain association; it does not yet expand the offer to other branches.
2. **Return and display chain-wide offers at every branch** — update the `deals_near` and `deals_in_bounds` RPCs and the list, map and details views so a chain-wide deal appears at every matching store.

## Confirmed decisions

1. **Reuse `brands` as the store-chain model.** Add an optional `brand_id` to `locations` and an optional `brand_id` to `deals`.
2. **Store one deal row for a chain-wide offer.** `deals.brand_id` points at the chain and `deals.location_id` stays set to the store where the deal was reported.
3. **Set `deals.brand_id` only when the chain-wide checkbox is checked.** An unchecked deal is a normal single-store deal with `brand_id = null`.
4. **Do not trust a client-provided brand id.** `submit_deal` derives the brand from the selected store and only accepts the boolean “apply to all stores” flag.
5. **Display chain-wide deals at every chain location.** This is step 2, not an out-of-scope follow-up.

The request “the locations table should be an optional FK in locations” means: **`deals.location_id` becomes an optional FK to `locations`**. The FK stays, but the column becomes nullable.

## Current code baseline

The plan is based on the current post-rebase code.

- The schema is the squashed `supabase/migrations/20261208145330_squashed_schema.sql`. New database work goes into new timestamped migrations.
- `deals.location_id` is `NOT NULL` and references `locations`.
- `locations` has no chain relation.
- `brands` exists and is already readable by `anon` and `authenticated`; it is currently used by coupons.
- `locations_near()` returns only id, name, address, coordinates and distance, so the form cannot tell whether a selected store belongs to a chain.
- `submit_deal()` always creates one deal tied to one location.
- `deals_near()` feeds the deals list through `dealsService`/`dealsCache`.
- `deals_in_bounds()` feeds the map through `useViewportDeals`.
- `fetchDealById()` reads one deal through `locations!deals_location_id_fkey`, so its location can be nullable after the migration.
- There are no SQL views in the schema. “Views” below means the app’s list, map and details screens; the RPCs are the shared data source.
- The deals services are split: `dealsService.ts`, `dealsCache.ts`, `storeLocationsService.ts`, `dealSubmissionService.ts` and `dealSubmissionFlow.ts`.

## Migration requirements (both steps)

Every schema change needs a new timestamped migration. Migrations must be self-documenting:

- Add SQL block comments explaining what changed and why.
- Add `COMMENT ON COLUMN` for every new column and every column whose nullability or meaning changes.
- Add `COMMENT ON FUNCTION` for changed RPCs and `COMMENT ON TABLE` when a table gains a new purpose.
- Document what `NULL` means and any invariant callers must respect.
- Never edit an already-applied migration.

The `supabase/AGENTS.md` correctness checklist applies: reset the local database, inspect the resulting schema, verify function signatures, grants, RLS policies and triggers, then regenerate the database types.

## Documentation updates

Keep `AGENTS.md` accurate in the same step:

- Step 1: document the optional `deals.brand_id`, nullable `deals.location_id`, the chain-wide checkbox and the single-row behaviour.
- Step 2: document that chain-wide deals are returned once per branch and that the list/map/details views display them at every chain location.

Do not describe the feature as done before both steps are implemented.

---

# Step 1 — Add chain-wide offers

Step 1 ends with the database able to store a chain-wide deal and the form able to submit one. A chain deal still appears only at its reporting store until step 2.

## 1.1 Database migration

Create `supabase/migrations/<timestamp>_kan67_store_chains.sql`.

### Columns and constraints

- Add nullable `locations.brand_id uuid` with a FK to `brands(id)`.
  - Use `on delete set null`, so deleting a brand unlinks its stores instead of blocking the delete.
- Add nullable `deals.brand_id uuid` with a FK to `brands(id)`.
  - Use `on delete set null`. A deleted chain degrades to a normal deal at its reporting store.
- Change `deals.location_id` to nullable while keeping its existing FK.
- Add a check constraint so a chain-wide deal always keeps a reporting store:

  ```sql
  alter table public.deals
    add constraint deals_brand_requires_location
    check (brand_id is null or location_id is not null);
  ```

- Add indexes:
  - `locations_brand_id_idx` on `locations(brand_id)`
  - `deals_brand_id_idx` on `deals(brand_id)`

### Migration comments

Add comments that explain:

- `locations.brand_id` associates a store with its chain; `NULL` means a standalone store.
- `deals.brand_id` means the deal applies to the whole chain; `NULL` means a normal single-store deal.
- `deals.location_id` is the reporting store when present, and is nullable so a deal can exist without a single store.
- A chain-wide deal still keeps the reporting store and must not be duplicated per branch.
- `submit_deal(..., p_apply_to_all_stores)` derives the brand server-side.

Example comments to adapt:

```sql
comment on column public.locations.brand_id is
  'Optional store-chain brand. NULL means a standalone location.';

comment on column public.deals.brand_id is
  'Optional store-chain brand. Non-null means the deal applies to the whole chain; NULL means a normal single-store deal.';

comment on column public.deals.location_id is
  'Optional reporting/source location. Chain-wide deals keep the store where the deal was reported; NULL means no single store is associated.';
```

### Moderation trigger

Update `protect_deal_moderation()` so `brand_id` is part of the tuple that resets a moderated deal to `needs_approval`. Changing the chain scope is a material change, like changing the title, description, location or price.

### `locations_near()`

Recreate the function to return:

- all existing fields,
- `brand_id uuid`,
- `brand_name text`.

Join `brands` through `locations.brand_id`. Custom locations and unlinked stores return `null` for both fields. The return type changes, so the old function must be dropped before recreating it, then the execute grants must be restored for `anon`, `authenticated`, `postgres` and `service_role`.

### `submit_deal()`

Add a parameter such as:

```sql
p_apply_to_all_stores boolean default false
```

Append it at the end of the argument list so the existing argument order stays readable. Behavior:

- `false` or `null`: behave as today and insert `brand_id = null`.
- `true`:
  - require a selected `p_location_id`,
  - verify the location exists,
  - verify `locations.brand_id is not null`,
  - derive the deal’s `brand_id` from the selected location server-side.
- Never accept a brand id from the client.
- Keep all existing validation: authentication, title, profanity, image ownership, coordinates, rate limit, etc.
- Insert the derived `brand_id` into `deals`.
- Drop the old function signature and restore execute grants for `authenticated`, `postgres` and `service_role`.
- Add a `COMMENT ON FUNCTION` describing the flag and the single-row behavior.

### Client permissions

Do not add write policies or update grants for the new columns. Deals are still created through `submit_deal`; locations are still read-only for clients. `deals.brand_id` must not be writable directly by `authenticated`.

## 1.2 Seed data

Extend `supabase/seed.sql` so the feature is testable locally:

- Add store-chain brands for seeded chains that do not have one yet, for example Żabka, Biedronka and Media Expert.
- Reuse existing brands where they already match seeded locations: Empik, Rossmann, Decathlon, Multikino and Fit Fabric.
- Link matching seeded `locations` rows through `locations.brand_id`.
- Add a second branch for at least two chains (for example Żabka and Empik) so step 2 can be tested with more than one matching store.
- Mark at least one existing seeded deal as chain-wide by setting `deals.brand_id`, and update the seed’s `on conflict` block to keep the new column current.
- Keep the seed idempotent.

Local-only stores such as “Ksero Pod Palmą”, “Piekarnia Pawlak” and “Pizzeria Trattoria” remain unlinked.

## 1.3 Generated types

- Run `npm run db:types` after applying the migration.
- Commit the regenerated `apps/mobile/src/lib/database.types.ts`; never edit it by hand.

## 1.4 Store data and form state

`apps/mobile/src/features/deals/services/storeLocationsService.ts`

- Add `brandId?: string` and `brandName?: string` to `StoreLocation`.
- Map the new `locations_near` fields.

`apps/mobile/src/features/deals/validation/dealFormValidation.ts`

- Add to `DealFormData`:
  - `selectedStoreBrandId: string | null`
  - `selectedStoreBrandName: string | null`
  - `applyToAllChainStores: boolean`
- Initialize the brand fields to `null` and the checkbox to `false`.
- Add a validation guard so a checked chain-wide offer requires a selected store with a brand. Keep the checkbox hidden when there is no brand, so this guard is a safety net rather than a visible error in normal use.

`apps/mobile/src/features/deals/form/Step2Location.tsx`

- When selecting an existing store, save its `brandId` and `brandName`.
- When moving the pin, tapping the map or using “Moja lokalizacja”, clear the brand fields and reset `applyToAllChainStores` to `false`.
- If the user changes from a chain store to another store, reset the checkbox before applying the new store.

`apps/mobile/src/features/deals/form/Step3Publish.tsx`

- Import the shared `Checkbox` component.
- Show the checkbox only when the selected store has a brand id.
- Default to unchecked.
- Suggested Polish copy:
  - Label: `Dodaj ofertę do wszystkich sklepów w sieci`
  - Hint: `Oferta będzie dotyczyć wszystkich lokalizacji sieci {brandName}.`
- Add the choice to the summary card, for example `Zasięg: cała sieć {brandName}` or `Zasięg: tylko ten sklep`.
- Do not show chain options for custom locations or unlinked stores.

`apps/mobile/src/features/deals/form/AddDealScreen.tsx`

- Confirm that changing the location through Step 2 resets the checkbox through the form state update.
- Include the new checkbox in the dirty-state check if needed.

## 1.5 Submission

`apps/mobile/src/features/deals/services/dealSubmissionFlow.ts`

- Add `p_apply_to_all_stores?: boolean` to `SubmitDealRpcArgs`.
- Keep the submission flow and orphan-image cleanup unchanged.

`apps/mobile/src/features/deals/services/dealSubmissionService.ts`

- Pass `p_apply_to_all_stores: formData.applyToAllChainStores` to `submit_deal`.
- Do not send a brand id; the server derives it.
- For the optimistic deal, use the selected store id as `locationId` when available. Step 1 can leave the rest of the optimistic object unchanged.
- No per-store fan-out and no change to the existing rate limit.

Update the relevant service tests if they assert the exact RPC arguments.

## 1.6 Step 1 verification

1. `npm run supabase:reset`
2. `npm run db:types`
3. `npm run format`
4. `npm run lint`
5. `npm run typecheck`
6. `npm run db:types:check`
7. Relevant tests:
   - `node --test apps/mobile/src/features/deals/services/dealSubmissionFlow.test.mjs`
   - `node --test supabase/tests/seed.test.mjs`
8. Manual checks:
   - Submit a normal deal from a chain store with the checkbox unchecked. Confirm `brand_id = null` and the selected `location_id`.
   - Submit a chain-wide deal from the same store with the checkbox checked. Confirm one row only, `brand_id` set and `location_id` still the reporting store.
   - Confirm the checkbox is hidden for unlinked and custom locations.
   - Confirm changing the location resets the checkbox.
   - Confirm the existing map and list still load deals.

---

# Step 2 — Return and display chain deals at every branch

Step 2 is implemented. It makes a chain-wide deal visible at every store in the chain while keeping one deal row in the database.

## 2.1 RPC changes

Both display RPCs were updated in the existing `supabase/migrations/20261212120000_kan67_store_chains.sql`. The step 1 migration was extended in place instead of adding a follow-up migration.

- `public.deals_near(...)`
- `public.deals_in_bounds(...)`

Both return types change, so drop the old functions before recreating them and restore execute grants for `anon`, `authenticated`, `postgres` and `service_role`.

### Returned columns

Add to both return tables:

- `brand_id uuid`
- `brand_name text`

Keep `location_id`, `location_name`, `address`, `latitude` and `longitude` meaning **the branch being displayed**, not necessarily the reporting store.

### Row expansion

Replace the current `join public.locations l on l.id = d.location_id` with a join that resolves every applicable branch:

```sql
join public.locations l on (
  l.id = d.location_id
  or (d.brand_id is not null and l.brand_id = d.brand_id)
)
```

The `OR` produces one row per applicable branch:

- Normal deals (`brand_id is null`) still match only their reporting location.
- Chain-wide deals match every location with the same `brand_id`, including the reporting store.
- A chain deal must not be duplicated for the same branch. The single `OR` join is enough; do not add a second `join`/`unnest` that can multiply rows.

In `deals_in_bounds`, keep the existing in-bounds `locs` CTE and use the same join so only branches inside the viewport are returned. In `deals_near`, apply the radius to the displayed branch location.

Add `COMMENT ON FUNCTION` for both RPCs explaining that a chain-wide deal yields one row per matching branch and that `location_id` is the displayed branch.

### Ordering and limits

- Keep ordering by distance from the requested center.
- Remember that limits now count branch rows, not distinct deals. A chain deal can use several rows in the result.
- Ensure results are deterministic when distances tie, e.g. order by distance then `d.id` then `l.id`.

### Admin and profile queries

The admin moderation query and profile submissions query already left/optionally join locations. Since a chain deal keeps a reporting store, they keep working. Use `left join` where needed so a future deal with `location_id = null` does not hide the row.

## 2.2 App data model

`apps/mobile/src/features/deals/types.ts`

Add to `Deal` (`locationId` already existed from step 1):

- `locationId?: string` — the displayed branch.
- `brandId?: string`
- `brandName?: string`

Add the display-key helper in `types.ts`:

```ts
export function dealDisplayKey(deal: {
  id: string;
  locationId?: string;
}): string {
  return `${deal.id}:${deal.locationId ?? "own"}`;
}
```

The same deal id can now appear multiple times (one per branch), so `deal.id` alone is no longer unique in lists, caches and map markers. Bookmarks, votes and the details route still use `deal.id`.

`apps/mobile/src/features/deals/services/dealsService.ts`

- Extend `DealsNearRow` through the regenerated types.
- Map `location_id`, `brand_id` and `brand_name` in `mapDealRow` / `mapDealsNearRow`.
- Extend `DEAL_BY_ID_SELECT` with the brand relation and add brand fields to `DealByIdRow`.
- Keep `fetchDealById()` tolerant of a nullable `locations` relation. If there is no location at all, keep the current “not found” behavior and log it.
- Add an optional `locationId` argument to `fetchDealById()` and `useDealById()` so details can show the branch the user tapped:
  - fetch the deal and its reporting location as today,
  - if `locationId` is provided, load that location and use it only when it belongs to the same brand (or is the reporting location),
  - otherwise fall back to the reporting location.
- Keep the direct-select fallback working for deals opened by id from a link.

`apps/mobile/src/features/deals/services/dealsCache.ts`

- Key session-submitted deals and merged live deals by `dealDisplayKey`, not by `deal.id`, so branch instances are preserved.
- `recordSubmittedDeal()` should store the optimistic deal under its display key.
- Keep vote/bookmark state keyed by the real deal id.

`apps/mobile/src/features/map/viewportBounds.ts`

- Update `mergeDealsInArea()` to dedupe by display key instead of `deal.id`.
- The file intentionally has no `@/` imports, so either pass a key function or compute the same `${id}:${locationId ?? "own"}` key locally.
- Update the related tests.

## 2.3 Map

`apps/mobile/src/features/map/mapDeals.ts`

- Use the display key as the `MapMarker.id`.
- Keep the details route target as the real deal id.

`apps/mobile/src/features/map/MapScreen.tsx`

- Track `selectedDealKey` instead of `selectedDealId`, or keep both: the key for the marker/selected card and the deal id for votes/details.
- `handleMarkerPress` must find the deal by display key.
- `onPress` for the preview card navigates to `/deals/[id]` with both `id` and `locationId`.
- `useDealFocus` should prefer a matching `locationId` display key when the route provides one, otherwise select the first deal with that id.

`apps/mobile/src/features/map/DealPreviewCard.tsx`

- Show the branch-specific name and address already mapped into the `Deal`.
- Add a small “cała sieć” / brand label when `brandName` is present.

## 2.4 Deals list

`apps/mobile/src/features/deals/DealsScreen.tsx`

- Use `dealDisplayKey` for `keyExtractor`.
- Keep votes and bookmarks keyed by `deal.id`.
- Pass `locationId` to the details route.
- The list receives one row per branch from `deals_near`; show those rows so the same chain offer is visible in each nearby branch. Sorting by distance continues to use the displayed branch location.

`apps/mobile/src/features/deals/components/DealCard.tsx` and `DealHeroCard.tsx`

- Show the branch name/address as today.
- Add a chain badge or label when `brandName` is present, e.g. `Sieć {brandName}` or `Cała sieć`.

## 2.5 Deal details

`apps/mobile/src/features/deals/DealDetailsScreen.tsx`

- Read the optional `locationId` route param.
- Pass it to `useDealById`.
- Show a chain badge when `brandName` is present.
- Keep the location card and “navigate” action on the displayed branch.
- Share text should use the displayed branch name/address.
- If a chain deal has no branch data, show the brand and a neutral location fallback instead of crashing.

`apps/mobile/src/features/deals/components/DealLocationCard.tsx`

- Make it clear when the offer applies to the whole chain, not only this branch.

## 2.6 Profile and admin

- `useMySubmissions` / `profileService` already tolerate a nullable related location. Keep that behavior and optionally add the chain label to `SubmissionCard`.
- Keep the admin moderation list joining the reporting location. Use a `left join` so a null reporting location would not hide the deal.
- No profile or admin display change is required for correctness, but the chain label is useful where a deal title appears.

## 2.7 Step 2 verification

1. `npm run supabase:reset`
2. `npm run db:types`
3. `npm run format`
4. `npm run lint`
5. `npm run typecheck`
6. `npm run db:types:check`
7. Relevant tests:
   - `node --test apps/mobile/src/features/deals/services/dealsCache.test.mjs`
   - `node --test apps/mobile/src/features/map/viewportBounds.test.mjs`
   - `docker exec -i supabase_db_lappkaOkazji psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/deals_in_bounds.sql`
   - extend `supabase/tests/deals_in_bounds.sql` with a chain-deal branch-expansion case
8. Manual checks:
   - A chain-wide seeded deal appears at every seeded branch of that chain on the map, with one pin per branch.
   - A normal deal still appears only at its own store.
   - The list shows the chain offer at each nearby branch and its cards open the correct branch details.
   - Votes and bookmarks still target the real deal id, not the display key.
   - Two copies of the same chain deal do not overwrite each other in the deals cache.
   - The details screen shows the branch the user tapped, plus the chain label.
   - A normal deal with no brand is unchanged.
   - `deals_near` and `deals_in_bounds` return the same columns and still work for anonymous users.

## Likely touched files

Step 1:

- `supabase/migrations/<timestamp>_kan67_store_chains.sql` (new)
- `supabase/seed.sql`
- `apps/mobile/src/lib/database.types.ts` (generated)
- `apps/mobile/src/features/deals/services/storeLocationsService.ts`
- `apps/mobile/src/features/deals/services/dealSubmissionService.ts`
- `apps/mobile/src/features/deals/services/dealSubmissionFlow.ts`
- `apps/mobile/src/features/deals/validation/dealFormValidation.ts`
- `apps/mobile/src/features/deals/form/Step2Location.tsx`
- `apps/mobile/src/features/deals/form/Step3Publish.tsx`
- `apps/mobile/src/features/deals/form/AddDealScreen.tsx`
- `apps/mobile/src/features/deals/services/dealSubmissionFlow.test.mjs`
- `AGENTS.md`

Step 2:

- `supabase/migrations/20261212120000_kan67_store_chains.sql` (extended in place)
- `apps/mobile/src/lib/database.types.ts` (generated)
- `apps/mobile/src/features/deals/types.ts`
- `apps/mobile/src/features/deals/services/dealsService.ts`
- `apps/mobile/src/features/deals/services/dealsCache.ts`
- `apps/mobile/src/features/deals/services/dealSubmissionService.ts`
- `apps/mobile/src/features/map/viewportBounds.ts`
- `apps/mobile/src/features/map/mapDeals.ts`
- `apps/mobile/src/features/map/MapScreen.tsx`
- `apps/mobile/src/features/map/useDealFocus.ts`
- `apps/mobile/src/features/map/DealPreviewCard.tsx`
- `apps/mobile/src/features/deals/DealsScreen.tsx`
- `apps/mobile/src/features/deals/DealDetailsScreen.tsx`
- `apps/mobile/src/features/deals/components/DealCard.tsx`
- `apps/mobile/src/features/deals/components/DealHeroCard.tsx`
- `apps/mobile/src/features/deals/components/DealLocationCard.tsx`
- `apps/mobile/src/features/profile/components/SubmissionCard.tsx` (optional chain label)
- `apps/mobile/src/features/deals/services/dealsCache.test.mjs`
- `apps/mobile/src/features/map/viewportBounds.test.mjs`
- `supabase/tests/deals_in_bounds.sql`
- `AGENTS.md`

## Out of scope

- Duplicating deal rows per store in the database.
- Brand logos or chain management UI beyond the existing admin brand screens.
- Admin moderation changes beyond adding `brand_id` to the moderation tuple.
- New client write policies for `locations` or `deals`.

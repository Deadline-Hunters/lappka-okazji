# KAN-67: Store-chain deals — implementation plan

Status: planned, not implemented.

Branch: `feat/KAN-67-store-chains`.

## Goal

Allow a user reporting a deal to mark it as valid for every store in a chain. Currently every deal belongs to exactly one `locations` row. Creating one deal per store would duplicate the same offer many times, so a chain-wide deal is stored once and associated with a `brands` row instead.

For this task, only storing the chain-wide deal correctly is in scope. Displaying a chain-wide deal at every chain location on the map, list and details screens will be done later.

## Confirmed decisions

1. **Reuse `brands` as the store-chain model.** Add an optional `brand_id` to `locations` and an optional `brand_id` to `deals`.
2. **Store one deal row for a chain-wide offer.** Set `deals.brand_id` to the chain and keep `deals.location_id` pointing at the store where the deal was reported.
3. **Set `deals.brand_id` only when the chain-wide checkbox is checked.** An unchecked deal remains a normal single-store deal with `brand_id = null`.

I interpret the request “the locations table should be an optional FK in locations” as: **`deals.location_id` becomes an optional FK to `locations`**. The FK stays, but the column becomes nullable.

## Current state

- `deals.location_id` is `NOT NULL` and references `locations`.
- `locations` has no chain/brand relation.
- `brands` exists, but is currently used only by coupons.
- `locations_near()` returns only id, name, address, coordinates and distance, so the form cannot know whether the selected store belongs to a chain.
- `submit_deal()` always creates one deal tied to one location.
- `deals_near()` and the map/list display are location-based.
- The profile submissions query already tolerates a missing related `locations` row.

## Database changes

Create a new migration, e.g. `supabase/migrations/<timestamp>_kan67_store_chains.sql`.

### Required migration comments

The migration must be self-documenting. Use SQL comments for each block and `COMMENT ON COLUMN` statements for the new/changed columns so the meaning is visible in the database catalog, not only in the migration file. In particular, document:

- Why `locations.brand_id` exists: it associates a store with its chain.
- Why `deals.brand_id` exists: a non-null value means the deal is chain-wide.
- Why `deals.location_id` is nullable: a deal may be reported without a single store, and chain-wide deals keep the reporting store when available.
- That `brand_id = null` means a normal single-store deal.
- How `submit_deal(..., p_apply_to_all_stores)` behaves and validates the selected store.

### Schema

- Add nullable `locations.brand_id uuid` with FK to `brands(id)`.
- Add nullable `deals.brand_id uuid` with FK to `brands(id)`.
- Make `deals.location_id` nullable while keeping its FK.
- Add indexes:
  - `locations_brand_id_idx`
  - `deals_brand_id_idx`
- Do not add new direct write policies. Deals are still created through `submit_deal`, and locations are still read-only for clients.

### Moderation trigger

Update `protect_deal_moderation()` so changes to `deals.brand_id` are included in the tuple that resets a moderated deal to `needs_approval`, just like title, description, location and price changes.

### `locations_near()`

Recreate the function to return:

- existing fields,
- `brand_id uuid`,
- `brand_name text`.

Join `brands` through `locations.brand_id`. A custom location or an unlinked store returns `null` for both fields.

The return type changes, so the old function must be dropped before recreating it, then grants must be restored.

### `submit_deal()`

Add a parameter such as:

```sql
p_apply_to_all_stores boolean default false
```

Behavior:

- If `false`/`null`: behave as today and insert `brand_id = null`.
- If `true`:
  - require a selected `p_location_id`,
  - verify the location exists,
  - verify `locations.brand_id` is not null,
  - derive the deal’s `brand_id` from the selected location server-side.
- Do not trust a client-provided brand id. The server should decide the brand from the selected store.
- Keep all existing validation: authentication, title, profanity, image ownership, coordinates, rate limit, etc.
- Insert the derived `brand_id` into `deals`.
- Drop the old function signatures and restore the execute grants for `authenticated`, `postgres` and `service_role`.

### Seed data

Extend `supabase/seed.sql` so the feature is testable locally:

- Add store-chain brands for seeded chains, e.g. Żabka, Biedronka and Media Expert.
- Reuse existing brands where they already match seeded locations, e.g. Empik, Rossmann, Decathlon, Multikino and Fit Fabric.
- Link the matching seeded `locations` rows through `locations.brand_id`.
- Keep the seed idempotent.

Local-only stores such as “Ksero Pod Palmą”, “Piekarnia Pawlak” and “Pizzeria Trattoria” should remain unlinked.

## Client changes

### Store data

`apps/mobile/src/features/deals/services/storeLocationsService.ts`

- Add `brandId?: string` and `brandName?: string` to `StoreLocation`.
- Map the new `locations_near` fields.

### Form state and validation

`apps/mobile/src/features/deals/validation/dealFormValidation.ts`

- Add to `DealFormData`:
  - `selectedStoreBrandId: string | null`
  - `selectedStoreBrandName: string | null`
  - `applyToAllChainStores: boolean`
- Initialize the brand fields to `null` and the checkbox to `false`.
- Add a validation guard so a checked chain-wide offer requires a selected store with a brand.

### Location step

`apps/mobile/src/features/deals/form/Step2Location.tsx`

- When selecting an existing store, save its `brandId` and `brandName`.
- When moving the pin, tapping the map or using “Moja lokalizacja”, clear the brand fields and reset `applyToAllChainStores` to `false`.
- If the user changes from a chain store to another store, reset the checkbox before the new store is applied.

### Publish step

`apps/mobile/src/features/deals/form/Step3Publish.tsx`

- Import the shared `Checkbox` component.
- Show the checkbox only when the selected store has a `brandId`.
- Default to unchecked.
- Suggested Polish copy:
  - Label: `Dodaj ofertę do wszystkich sklepów w sieci`
  - Optional hint using the brand name: `Oferta będzie dotyczyć wszystkich lokalizacji sieci {brandName}.`
- Add the choice to the summary card, e.g. `Zasięg: cała sieć {brandName}` or `Zasięg: tylko ten sklep`.
- Do not show chain options for custom locations.

### Submission

`apps/mobile/src/features/deals/services/dealSubmissionService.ts`

- Pass `p_apply_to_all_stores: formData.applyToAllChainStores` to `submit_deal`.
- Keep the optimistic deal object unchanged; displaying the chain association is out of scope.
- No per-store fan-out and no change to the existing rate limit.

### Screen state

`apps/mobile/src/features/deals/form/AddDealScreen.tsx`

- No major change expected.
- Confirm that changing the location through Step 2 resets the checkbox through the form state update.
- The existing `isDirty` logic already becomes true when a store is selected.

## Display behavior

Do not implement chain display in this task.

- `deals_near()` can stay location-based for now.
- A chain-wide deal will still appear at its reporting location until a later task adds brand-aware retrieval.
- Existing deals are unaffected because their `brand_id` stays `null`.
- The profile submissions query already handles a nullable related location gracefully.

## Types and documentation

- Regenerate `apps/mobile/src/lib/database.types.ts` with `npm run db:types`.
- Commit the regenerated file; never edit it by hand.
- Update `AGENTS.md` deal-submission documentation with:
  - optional `deals.brand_id`,
  - optional `deals.location_id`,
  - the chain-wide checkbox and single-row behavior,
  - the fact that chain display is not implemented yet.

## Verification

1. `npm run supabase:reset`
2. `npm run db:types`
3. `npm run format`
4. `npm run lint`
5. `npm run typecheck`
6. `npm run db:types:check`
7. Manual checks:
   - Submit a normal deal from a chain store with the checkbox unchecked. Confirm `brand_id = null` and the selected `location_id`.
   - Submit a chain-wide deal from the same store with the checkbox checked. Confirm one row only, `brand_id` set and `location_id` still the reporting store.
   - Confirm the checkbox is hidden for unlinked/custom locations.
   - Confirm changing the location resets the checkbox.
   - Confirm the existing map/list still loads deals.

## Likely touched files

- `supabase/migrations/<timestamp>_kan67_store_chains.sql` (new)
- `supabase/seed.sql`
- `apps/mobile/src/lib/database.types.ts` (generated)
- `apps/mobile/src/features/deals/services/storeLocationsService.ts`
- `apps/mobile/src/features/deals/services/dealSubmissionService.ts`
- `apps/mobile/src/features/deals/validation/dealFormValidation.ts`
- `apps/mobile/src/features/deals/form/Step2Location.tsx`
- `apps/mobile/src/features/deals/form/Step3Publish.tsx`
- `apps/mobile/src/features/deals/form/AddDealScreen.tsx` (only if needed)
- `AGENTS.md`

## Out of scope

- Showing a chain-wide deal at every chain store on the map, list or details screen.
- Brand logos or chain management UI.
- Creating duplicate deal rows per store.
- Admin/moderation changes beyond the existing trigger update.

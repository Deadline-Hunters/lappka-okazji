import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { Database } from "@/lib/database.types";
import { DEFAULT_CENTER, distanceInMeters, type LatLng } from "@/lib/geo";
import { supabase } from "@/lib/supabase";
import { dealsMessages } from "@/messages";

import {
  CATEGORIES,
  dealDisplayKey,
  type Deal,
  type DealCategory,
} from "../types";
import { resolveDealImageUrl } from "./dealImageService";
import {
  dealsCache,
  getLiveDealsState,
  subscribeDeals,
  type LiveDealsState,
} from "./dealsCache";
import { parsePostgisPoint } from "./postgisPoint";

export const DEALS_FETCH_RADIUS_METERS = 20_000;
const DEALS_FETCH_LIMIT = 500;
const MIN_REFETCH_DISTANCE_METERS = 300;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DealsNearRow =
  Database["public"]["Functions"]["deals_near"]["Returns"][number];
type DealRow = Database["public"]["Tables"]["deals"]["Row"];
type LocationRow = Database["public"]["Tables"]["locations"]["Row"];
type BrandRow = Database["public"]["Tables"]["brands"]["Row"];
type DealByIdRow = Pick<
  DealRow,
  | "id"
  | "title"
  | "description"
  | "category_id"
  | "price"
  | "old_price"
  | "discount_label"
  | "coupon_code"
  | "image_url"
  | "valid_until"
  | "created_at"
  | "confirmations"
  | "denials"
  | "location_id"
  | "brand_id"
> & {
  author_username: string | null;
  author_is_verified: boolean | null;
  locations: Pick<LocationRow, "name" | "address" | "location"> | null;
  brands: Pick<BrandRow, "name"> | null;
};

const DEAL_BY_ID_SELECT = `
  id,
  title,
  description,
  category_id,
  price,
  old_price,
  discount_label,
  coupon_code,
  image_url,
  valid_until,
  created_at,
  confirmations,
  denials,
  location_id,
  brand_id,
  author_username,
  author_is_verified,
  locations!deals_location_id_fkey ( name, address, location ),
  brands!deals_brand_id_fkey ( name )
`;

function toDealCategory(categoryId: string): DealCategory {
  return Object.prototype.hasOwnProperty.call(CATEGORIES, categoryId)
    ? (categoryId as DealCategory)
    : "inne";
}

type DealFieldsRow = {
  id: string;
  title: string;
  description: string | null;
  category_id: string;
  price: number | null;
  old_price: number | null;
  discount_label: string | null;
  coupon_code: string | null;
  image_url: string | null;
  valid_until: string | null;
  created_at: string;
  confirmations: number;
  denials: number;
  // Always set: a chain-wide deal is stored once at its reporting store.
  location_id: string;
  brand_id: string | null;
  author_username: string | null;
  author_is_verified: boolean | null;
};

type DealScope = {
  locationId?: string;
  brandName?: string | null;
};

function mapDealRow(
  row: DealFieldsRow,
  store: { name: string; address: string | null; location: LatLng },
  scope: DealScope = {},
): Deal {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    storeName: store.name,
    address: store.address ?? "",
    locationId: scope.locationId ?? row.location_id ?? undefined,
    brandId: row.brand_id ?? undefined,
    brandName: scope.brandName ?? undefined,
    category: toDealCategory(row.category_id),
    location: store.location,
    // `null` in DB means no price was specified; PriceTag checks `price != null` and shows `0` as "Gratis".
    price: row.price ?? undefined,
    oldPrice: row.old_price ?? undefined,
    badgeText: row.discount_label ?? undefined,
    couponCode: row.coupon_code ?? undefined,
    imageUrl: resolveDealImageUrl(row.image_url),
    validUntil: row.valid_until ?? null,
    createdAt: row.created_at,
    confirmations: row.confirmations,
    denials: row.denials,
    authorUsername: row.author_username ?? undefined,
    authorIsVerified: row.author_is_verified ?? undefined,
  };
}

// Also used by the map for `deals_in_bounds` rows, which have the same columns (KAN-61).
export function mapDealsNearRow(row: DealsNearRow): Deal {
  return mapDealRow(
    { ...row, brand_id: row.deal_brand_id },
    {
      name: row.location_name,
      address: row.address,
      location: {
        latitude: row.latitude,
        longitude: row.longitude,
      },
    },
    { locationId: row.location_id, brandName: row.deal_brand_name },
  );
}

/**
 * Fetches approved deals near `center` from Supabase (`deals_near` RPC).
 * Shares a single in-flight request across concurrent callers and skips redundant GPS jitter refetches.
 */
export async function fetchApprovedDeals(
  center: LatLng = DEFAULT_CENTER,
  options?: { force?: boolean },
): Promise<Deal[]> {
  return dealsCache.fetch(center, {
    force: options?.force,
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters,
    errorMessage: dealsMessages.errors.loadNearbyFailed,
    onError: (err) => {
      console.error("[dealsService] Failed to fetch deals_near:", err);
    },
    onSuperseded: (info) => {
      if (__DEV__) {
        console.debug(
          "[dealsService] Ignored superseded deals_near request:",
          info,
        );
      }
    },
    load: async (target, signal) => {
      const { data, error } = await supabase
        .rpc("deals_near", {
          p_latitude: target.latitude,
          p_longitude: target.longitude,
          p_radius_m: DEALS_FETCH_RADIUS_METERS,
          p_include_expired: false,
          p_limit: DEALS_FETCH_LIMIT,
        })
        .abortSignal(signal);

      if (error) {
        throw error;
      }

      return (data ?? []).map(mapDealsNearRow);
    },
  });
}

/**
 * Reads the shared live deals store without fetching anything. The map uses it
 * for deals published in this session and for focusing a deal from another
 * screen (KAN-61).
 */
export function useLiveDealsSnapshot(): readonly Deal[] {
  return useSyncExternalStore(
    subscribeDeals,
    getLiveDealsState,
    getLiveDealsState,
  ).deals;
}

/**
 * Subscribes a screen to live approved deals from Supabase + newly published deals.
 */
export function useLiveDeals(center?: LatLng | null) {
  const state: LiveDealsState = useSyncExternalStore(
    subscribeDeals,
    getLiveDealsState,
    getLiveDealsState,
  );

  const lat = center?.latitude ?? DEFAULT_CENTER.latitude;
  const lng = center?.longitude ?? DEFAULT_CENTER.longitude;

  useEffect(() => {
    void fetchApprovedDeals({ latitude: lat, longitude: lng });
  }, [lat, lng]);

  const refreshDeals = useCallback(
    async (overrideCenter?: LatLng | null): Promise<boolean> => {
      const target = overrideCenter ?? { latitude: lat, longitude: lng };
      await fetchApprovedDeals(target, { force: true });
      return getLiveDealsState().error === null;
    },
    [lat, lng],
  );

  return {
    deals: state.deals,
    isLoading: state.isLoading,
    error: state.error,
    refreshDeals,
  };
}

type DisplayLocation = {
  id: string;
  name: string;
  address: string | null;
  location: LatLng;
  brand_id: string | null;
};

type BranchLocationRow = Pick<
  LocationRow,
  "id" | "name" | "address" | "location" | "brand_id"
>;

/**
 * Loads the branch a chain deal was opened from. The caller only uses it when
 * it belongs to the deal's brand, so a stale or hand-edited `locationId` cannot
 * move a deal to an unrelated store.
 */
async function fetchBranchLocation(
  locationId: string,
  signal?: AbortSignal,
): Promise<DisplayLocation | null> {
  if (!UUID_REGEX.test(locationId)) {
    return null;
  }

  let query = supabase
    .from("locations")
    .select("id, name, address, location, brand_id")
    .eq("id", locationId);

  if (signal) {
    query = query.abortSignal(signal);
  }

  const { data, error } = await query
    .maybeSingle()
    .overrideTypes<BranchLocationRow, { merge: false }>();

  if (error) {
    if (signal?.aborted) {
      throw error;
    }
    console.error("[dealsService] Failed to fetch deal branch:", error);
    return null;
  }

  if (!data) {
    return null;
  }

  const coords = parsePostgisPoint(data.location);
  if (!coords) {
    console.error(
      "[dealsService] Failed to parse deal branch location:",
      data.id,
    );
    return null;
  }

  return {
    id: data.id,
    name: data.name,
    address: data.address,
    location: coords,
    brand_id: data.brand_id,
  };
}

/**
 * Fetches a single deal by ID from Supabase (used when opening details directly
 * or when the deal is outside the cached list).
 */
export async function fetchDealById(
  dealId: string,
  options?: { signal?: AbortSignal; locationId?: string },
): Promise<Deal | null> {
  if (!UUID_REGEX.test(dealId)) {
    return null;
  }

  let query = supabase.from("deals").select(DEAL_BY_ID_SELECT).eq("id", dealId);

  if (options?.signal) {
    query = query.abortSignal(options.signal);
  }

  const { data, error } = await query
    .maybeSingle()
    .overrideTypes<DealByIdRow, { merge: false }>();

  if (error) {
    if (options?.signal?.aborted) {
      if (__DEV__) {
        console.debug("[dealsService] Aborted superseded deal by id request:", {
          dealId,
        });
      }
    } else {
      console.error("[dealsService] Failed to fetch deal by id:", error);
    }
    throw new Error(dealsMessages.errors.loadDetailsFailed);
  }

  if (!data) {
    return null;
  }

  let displayed: DisplayLocation | null = null;

  if (data.locations && data.location_id) {
    const coords = parsePostgisPoint(data.locations.location);
    if (coords) {
      displayed = {
        id: data.location_id,
        name: data.locations.name,
        address: data.locations.address,
        location: coords,
        brand_id: null,
      };
    }
  }

  const requestedBranchId = options?.locationId;
  if (
    requestedBranchId &&
    data.brand_id &&
    requestedBranchId !== data.location_id
  ) {
    const branch = await fetchBranchLocation(
      requestedBranchId,
      options?.signal,
    );
    if (branch && branch.brand_id === data.brand_id) {
      displayed = branch;
    }
  }

  if (!displayed) {
    console.error("[dealsService] Deal has no displayable location:", data.id);
    return null;
  }

  return mapDealRow(
    data,
    {
      name: displayed.name,
      address: displayed.address,
      location: displayed.location,
    },
    {
      locationId: displayed.id,
      brandName: data.brands?.name ?? null,
    },
  );
}

type DealByIdState = {
  dealId: string | null;
  locationId: string | null;
  deal: Deal | null;
  isLoading: boolean;
  error: string | null;
};

function findCachedDeal(
  deals: readonly Deal[],
  dealId: string,
  locationId?: string,
): Deal | null {
  if (locationId) {
    const key = dealDisplayKey({ id: dealId, locationId });
    return deals.find((deal) => dealDisplayKey(deal) === key) ?? null;
  }
  return deals.find((deal) => deal.id === dealId) ?? null;
}

/**
 * Returns a single deal by ID, reading from the live cache immediately when
 * available and falling back to a direct Supabase query.
 */
export function useDealById(dealId: string | undefined, locationId?: string) {
  const liveDealsState = useSyncExternalStore(
    subscribeDeals,
    getLiveDealsState,
    getLiveDealsState,
  );
  const cachedDeal = dealId
    ? findCachedDeal(liveDealsState.deals, dealId, locationId)
    : null;

  const [remoteState, setRemoteState] = useState<DealByIdState>({
    dealId: null,
    locationId: null,
    deal: null,
    isLoading: Boolean(dealId && !cachedDeal),
    error: null,
  });
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => {
    setReloadKey((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!dealId || cachedDeal) {
      return;
    }

    let active = true;
    const controller = new AbortController();
    setRemoteState({
      dealId,
      locationId: locationId ?? null,
      deal: null,
      isLoading: true,
      error: null,
    });

    fetchDealById(dealId, { signal: controller.signal, locationId })
      .then((deal) => {
        if (!active || controller.signal.aborted) return;
        setRemoteState({
          dealId,
          locationId: locationId ?? null,
          deal,
          isLoading: false,
          error: null,
        });
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        const message =
          err instanceof Error
            ? err.message
            : dealsMessages.errors.loadDetailsFallback;
        setRemoteState({
          dealId,
          locationId: locationId ?? null,
          deal: null,
          isLoading: false,
          error: message,
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [dealId, locationId, cachedDeal, reloadKey]);

  if (cachedDeal) {
    return {
      deal: cachedDeal,
      isLoading: false,
      error: null,
      reload,
    };
  }

  if (!dealId) {
    return {
      deal: null,
      isLoading: false,
      error: null,
      reload,
    };
  }

  const isCurrentDeal =
    remoteState.dealId === dealId &&
    remoteState.locationId === (locationId ?? null);

  return {
    deal: isCurrentDeal ? remoteState.deal : null,
    isLoading: isCurrentDeal ? remoteState.isLoading : true,
    error: isCurrentDeal ? remoteState.error : null,
    reload,
  };
}

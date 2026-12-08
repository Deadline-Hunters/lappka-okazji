import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { Database } from "@/lib/database.types";
import { DEFAULT_CENTER, distanceInMeters, type LatLng } from "@/lib/geo";
import { supabase } from "@/lib/supabase";

import { CATEGORIES, type Deal, type DealCategory } from "../types";
import {
  getCalculatedExpirationDate,
  type DealFormData,
} from "../validation/dealFormValidation";
import { PROFANITY_ERROR_MESSAGE } from "../validation/profanity";
import {
  createDealsFetchController,
  type LiveDealsState,
} from "./dealsFetchController";
import { parsePostgisPoint } from "./postgisPoint";

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const DEALS_FETCH_RADIUS_METERS = 20_000;
const DEALS_FETCH_LIMIT = 500;
const MIN_REFETCH_DISTANCE_METERS = 300;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DealsNearRow =
  Database["public"]["Functions"]["deals_near"]["Returns"][number];
type DealRow = Database["public"]["Tables"]["deals"]["Row"];
type LocationRow = Database["public"]["Tables"]["locations"]["Row"];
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
> & {
  locations: Pick<LocationRow, "name" | "address" | "location"> | null;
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
  locations!deals_location_id_fkey ( name, address, location )
`;

export type SubmitDealResult = {
  dealId: string;
  imageUrl?: string;
};

const liveDealsController = createDealsFetchController();

/**
 * Clears all in-memory deal caches on logout or session reset (KAN-48).
 */
export function clearLiveDealsCache(): void {
  liveDealsController.clear();
}

function toDealCategory(categoryId: string): DealCategory {
  return Object.prototype.hasOwnProperty.call(CATEGORIES, categoryId)
    ? (categoryId as DealCategory)
    : "inne";
}

export function resolveDealImageUrl(
  imagePathOrUrl: string | null | undefined,
): string | undefined {
  if (!imagePathOrUrl) return undefined;
  if (/^https?:\/\//i.test(imagePathOrUrl)) return imagePathOrUrl;
  return supabase.storage.from("deal-images").getPublicUrl(imagePathOrUrl).data
    .publicUrl;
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
};

function mapDealRow(
  row: DealFieldsRow,
  store: { name: string; address: string | null; location: LatLng },
): Deal {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    storeName: store.name,
    address: store.address ?? "",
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
  };
}

// Also used by the map for `deals_in_bounds` rows, which have the same columns (KAN-61).
export function mapDealsNearRow(row: DealsNearRow): Deal {
  return mapDealRow(row, {
    name: row.location_name,
    address: row.address,
    location: {
      latitude: row.latitude,
      longitude: row.longitude,
    },
  });
}

/**
 * Fetches approved deals near `center` from Supabase (`deals_near` RPC).
 * Shares a single in-flight request across concurrent callers and skips redundant GPS jitter refetches.
 */
export async function fetchApprovedDeals(
  center: LatLng = DEFAULT_CENTER,
  options?: { force?: boolean },
): Promise<Deal[]> {
  return liveDealsController.fetch(center, {
    force: options?.force,
    minRefetchDistanceMeters: MIN_REFETCH_DISTANCE_METERS,
    distanceInMeters,
    errorMessage:
      "Nie udało się pobrać okazji z okolicy. Sprawdź połączenie i spróbuj ponownie.",
    onError: (err) => {
      console.error("[dealSubmissionService] Failed to fetch deals_near:", err);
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
    liveDealsController.subscribe,
    liveDealsController.getState,
    liveDealsController.getState,
  ).deals;
}

/**
 * Subscribes a screen to live approved deals from Supabase + newly published deals.
 */
export function useLiveDeals(center?: LatLng | null) {
  const state: LiveDealsState = useSyncExternalStore(
    liveDealsController.subscribe,
    liveDealsController.getState,
    liveDealsController.getState,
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
      return liveDealsController.getState().error === null;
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

/**
 * Fetches a single deal by ID from Supabase (used when opening details directly
 * or when the deal is outside the cached list).
 */
export async function fetchDealById(
  dealId: string,
  options?: { signal?: AbortSignal },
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
    if (!options?.signal?.aborted) {
      console.error(
        "[dealSubmissionService] Failed to fetch deal by id:",
        error,
      );
    }
    throw new Error(
      "Nie udało się pobrać szczegółów okazji. Sprawdź połączenie i spróbuj ponownie.",
    );
  }

  if (!data || !data.locations) {
    return null;
  }

  const coords = parsePostgisPoint(data.locations.location);
  if (!coords) {
    console.error(
      "[dealSubmissionService] Failed to parse deal location:",
      data.id,
    );
    return null;
  }

  return mapDealRow(data, {
    name: data.locations.name,
    address: data.locations.address,
    location: coords,
  });
}

type DealByIdState = {
  dealId: string | null;
  deal: Deal | null;
  isLoading: boolean;
  error: string | null;
};

/**
 * Returns a single deal by ID, reading from the live cache immediately when
 * available and falling back to a direct Supabase query.
 */
export function useDealById(dealId: string | undefined) {
  const liveDealsState = useSyncExternalStore(
    liveDealsController.subscribe,
    liveDealsController.getState,
    liveDealsController.getState,
  );
  const cachedDeal = dealId
    ? (liveDealsState.deals.find((item) => item.id === dealId) ?? null)
    : null;

  const [remoteState, setRemoteState] = useState<DealByIdState>({
    dealId: null,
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
    setRemoteState({ dealId, deal: null, isLoading: true, error: null });

    fetchDealById(dealId, { signal: controller.signal })
      .then((deal) => {
        if (!active || controller.signal.aborted) return;
        setRemoteState({ dealId, deal, isLoading: false, error: null });
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        const message =
          err instanceof Error
            ? err.message
            : "Nie udało się pobrać szczegółów okazji.";
        setRemoteState({
          dealId,
          deal: null,
          isLoading: false,
          error: message,
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [dealId, cachedDeal, reloadKey]);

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

  const isCurrentDeal = remoteState.dealId === dealId;

  return {
    deal: isCurrentDeal ? remoteState.deal : null,
    isLoading: isCurrentDeal ? remoteState.isLoading : true,
    error: isCurrentDeal ? remoteState.error : null,
    reload,
  };
}

function resolveImageFormat(
  mimeType: string,
  imageUri: string,
): { extension: "jpg" | "png" | "webp"; contentType: string } {
  const normalizedMime = mimeType.toLowerCase();
  if (normalizedMime === "image/png") {
    return { extension: "png", contentType: "image/png" };
  }
  if (normalizedMime === "image/webp") {
    return { extension: "webp", contentType: "image/webp" };
  }
  if (normalizedMime === "image/jpeg" || normalizedMime === "image/jpg") {
    return { extension: "jpg", contentType: "image/jpeg" };
  }

  const cleanUri = imageUri.split("?")[0]?.toLowerCase() ?? "";
  if (cleanUri.endsWith(".png")) {
    return { extension: "png", contentType: "image/png" };
  }
  if (cleanUri.endsWith(".webp")) {
    return { extension: "webp", contentType: "image/webp" };
  }

  return { extension: "jpg", contentType: "image/jpeg" };
}

function mapSubmissionErrorMessage(code?: string, rawMessage?: string): string {
  const msg = (rawMessage ?? "").toLowerCase();

  if (msg.includes("account is banned")) {
    return "Twoje konto zostało zablokowane i nie może publikować okazji.";
  }
  if (msg.includes("prohibited words")) {
    return PROFANITY_ERROR_MESSAGE;
  }
  if (msg.includes("image_url must reference")) {
    return "Nieprawidłowe zdjęcie okazji. Dodaj zdjęcie ponownie.";
  }
  if (code === "54000" || msg.includes("too many submissions")) {
    return "Dodano zbyt wiele okazji w krótkim czasie. Spróbuj ponownie później.";
  }
  if (code === "28000" || msg.includes("authentication required")) {
    return "Zaloguj się ponownie, aby opublikować okazję.";
  }
  if (code === "22023" || code === "23514") {
    return "Nieprawidłowe dane okazji. Sprawdź pola formularza i spróbuj ponownie.";
  }

  return "Nie udało się opublikować okazji. Spróbuj ponownie później.";
}

/**
 * Uploads an image from a local/web URI to Supabase Storage bucket `deal-images`.
 */
export async function uploadDealImage(
  imageUri: string,
  userId: string,
): Promise<{ path: string; publicUrl: string }> {
  let blob: Blob;
  try {
    const response = await fetch(imageUri);
    blob = await response.blob();
  } catch {
    throw new Error(
      "Nie udało się odczytać wybranego zdjęcia. Wybierz inne zdjęcie.",
    );
  }

  if (blob.size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error("Zdjęcie jest za duże (maksymalny rozmiar to 5 MB).");
  }

  const { extension, contentType } = resolveImageFormat(blob.type, imageUri);
  const randomSuffix = Math.random().toString(36).slice(2, 9);
  const filePath = `${userId}/${Date.now()}_${randomSuffix}.${extension}`;

  const { error: uploadError } = await supabase.storage
    .from("deal-images")
    .upload(filePath, blob, {
      contentType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(
      "Nie udało się przesłać zdjęcia. Sprawdź połączenie i spróbuj ponownie.",
    );
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("deal-images").getPublicUrl(filePath);

  return { path: filePath, publicUrl };
}

/**
 * Removes an uploaded image from `deal-images` if database insertion fails.
 */
export async function deleteDealImage(path: string): Promise<void> {
  try {
    await supabase.storage.from("deal-images").remove([path]);
  } catch (err) {
    console.error("[dealSubmissionService] Failed to cleanup image:", err);
  }
}

/**
 * Publishes a deal to Supabase (`submit_deal` RPC) with instant approval
 * and immediately adds it to the live map/deals state.
 */
export async function submitDeal(
  formData: DealFormData,
  userId: string,
): Promise<SubmitDealResult> {
  let uploadedPath: string | null = null;
  let publicImageUrl: string | undefined;

  try {
    if (formData.imageUri) {
      const uploadResult = await uploadDealImage(formData.imageUri, userId);
      uploadedPath = uploadResult.path;
      publicImageUrl = uploadResult.publicUrl;
    }

    const validUntilDate = getCalculatedExpirationDate(
      formData.expirationType,
      formData.customDays,
    );

    const price = formData.offerMode === "price" ? formData.price : undefined;
    const discountLabel =
      formData.offerMode === "discount" && formData.discountPercentage != null
        ? `-${formData.discountPercentage}%`
        : undefined;

    const { data: dealId, error } = await supabase.rpc("submit_deal", {
      // validateAll() guarantees category, storeName, and location before submission.
      p_category_id: formData.category!,
      p_title: formData.title.trim(),
      p_valid_until: validUntilDate ? validUntilDate.toISOString() : undefined,
      p_price: price,
      p_discount_label: discountLabel,
      p_location_id: formData.selectedStoreId || undefined,
      p_location_name: formData.storeName.trim() || undefined,
      p_location_address: formData.storeAddress.trim() || undefined,
      p_location_latitude: formData.location?.latitude,
      p_location_longitude: formData.location?.longitude,
      p_description: formData.description.trim() || undefined,
      p_image_url: uploadedPath ?? undefined,
    });

    if (error) {
      throw new Error(mapSubmissionErrorMessage(error.code, error.message));
    }

    const dealCoordinates = formData.location ?? DEFAULT_CENTER;
    const optimisticDeal: Deal = {
      id: dealId,
      title: formData.title.trim(),
      description: formData.description.trim() || undefined,
      storeName: formData.storeName.trim(),
      address: formData.storeAddress.trim(),
      category: formData.category!,
      location: dealCoordinates,
      price: price,
      badgeText: discountLabel,
      imageUrl: publicImageUrl,
      validUntil: validUntilDate ? validUntilDate.toISOString() : null,
      createdAt: new Date().toISOString(),
      confirmations: 0,
      denials: 0,
    };

    liveDealsController.recordSubmittedDeal(optimisticDeal);

    void fetchApprovedDeals(dealCoordinates, { force: true });

    return {
      dealId,
      imageUrl: publicImageUrl,
    };
  } catch (error) {
    if (uploadedPath) {
      await deleteDealImage(uploadedPath);
    }
    throw error;
  }
}

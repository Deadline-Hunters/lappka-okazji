import { useCallback, useEffect, useSyncExternalStore } from "react";

import type { Database } from "@/lib/database.types";
import { DEFAULT_CENTER, distanceInMeters, type LatLng } from "@/lib/geo";
import { supabase } from "@/lib/supabase";

import { CATEGORIES, type Deal, type DealCategory } from "../types";
import {
  getCalculatedExpirationDate,
  type DealFormData,
} from "../validation/dealFormValidation";
import { PROFANITY_ERROR_MESSAGE } from "../validation/profanity";

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const DEALS_FETCH_RADIUS_METERS = 20_000;
const DEALS_FETCH_LIMIT = 500;
const MIN_REFETCH_DISTANCE_METERS = 300;
// DealPreviewCard expects a valid ISO string for `validUntil`; DB stores real `null` for "Nie dotyczy".
const NO_EXPIRATION_FALLBACK_ISO = new Date(
  2099,
  11,
  31,
  23,
  59,
  59,
  999,
).toISOString();

type DealsNearRow =
  Database["public"]["Functions"]["deals_near"]["Returns"][number];

export type SubmitDealResult = {
  dealId: string;
  imageUrl?: string;
};

type LiveDealsState = {
  deals: Deal[];
  isLoading: boolean;
  error: string | null;
};

let liveState: LiveDealsState = {
  deals: [],
  isLoading: true,
  error: null,
};
let hasLoadedFromDb = false;
let lastFetchedCenter: LatLng | null = null;
let inFlightFetch: Promise<Deal[]> | null = null;
let inFlightTarget: LatLng | null = null;
let storeEpoch = 0;
const sessionSubmittedDeals = new Map<string, Deal>();
const dealsListeners = new Set<() => void>();

function notifyDealsListeners() {
  for (const listener of dealsListeners) {
    listener();
  }
}

function subscribeDeals(listener: () => void) {
  dealsListeners.add(listener);
  return () => {
    dealsListeners.delete(listener);
  };
}

function getLiveDealsState(): LiveDealsState {
  return liveState;
}

/**
 * Clears all in-memory deal caches on logout or session reset (KAN-48).
 */
export function clearLiveDealsCache(): void {
  storeEpoch += 1;
  hasLoadedFromDb = false;
  lastFetchedCenter = null;
  inFlightFetch = null;
  inFlightTarget = null;
  sessionSubmittedDeals.clear();
  liveState = {
    deals: [],
    isLoading: true,
    error: null,
  };
  notifyDealsListeners();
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

// Also used by the map for `deals_in_bounds` rows, which have the same columns (KAN-61).
export function mapDealsNearRow(row: DealsNearRow): Deal {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    storeName: row.location_name,
    address: row.address ?? "",
    category: toDealCategory(row.category_id),
    location: {
      latitude: row.latitude,
      longitude: row.longitude,
    },
    // `null` in DB means no price was specified; PriceTag checks `price != null` and shows `0` as "Gratis".
    price: row.price ?? undefined,
    oldPrice: row.old_price ?? undefined,
    badgeText: row.discount_label ?? undefined,
    couponCode: row.coupon_code ?? undefined,
    imageUrl: resolveDealImageUrl(row.image_url),
    validUntil: row.valid_until || NO_EXPIRATION_FALLBACK_ISO,
    createdAt: row.created_at,
    confirmations: row.confirmations,
    denials: row.denials,
  };
}

function mergeDealsWithSession(baseDeals: readonly Deal[]): Deal[] {
  const byId = new Map<string, Deal>();

  for (const [id, submitted] of sessionSubmittedDeals) {
    byId.set(id, submitted);
  }

  for (const deal of baseDeals) {
    sessionSubmittedDeals.delete(deal.id);
    byId.set(deal.id, deal);
  }

  return Array.from(byId.values());
}

/**
 * Fetches approved deals near `center` from Supabase (`deals_near` RPC).
 * Shares a single in-flight request across concurrent callers and skips redundant GPS jitter refetches.
 */
export async function fetchApprovedDeals(
  center: LatLng = DEFAULT_CENTER,
  options?: { force?: boolean },
): Promise<Deal[]> {
  const force = options?.force ?? false;

  if (
    !force &&
    hasLoadedFromDb &&
    lastFetchedCenter &&
    distanceInMeters(lastFetchedCenter, center) < MIN_REFETCH_DISTANCE_METERS
  ) {
    return liveState.deals;
  }

  if (
    inFlightFetch &&
    inFlightTarget &&
    distanceInMeters(inFlightTarget, center) < MIN_REFETCH_DISTANCE_METERS
  ) {
    return inFlightFetch;
  }

  const fetchEpoch = storeEpoch;
  inFlightTarget = center;

  const request = (async () => {
    const { data, error } = await supabase.rpc("deals_near", {
      p_latitude: center.latitude,
      p_longitude: center.longitude,
      p_radius_m: DEALS_FETCH_RADIUS_METERS,
      p_include_expired: false,
      p_limit: DEALS_FETCH_LIMIT,
    });

    if (fetchEpoch !== storeEpoch) {
      return liveState.deals;
    }

    if (error) {
      console.warn(
        "[dealSubmissionService] Failed to fetch deals_near:",
        error,
      );
      liveState = {
        deals: hasLoadedFromDb ? liveState.deals : mergeDealsWithSession([]),
        isLoading: false,
        error:
          "Nie udało się pobrać okazji z okolicy. Sprawdź połączenie i spróbuj ponownie.",
      };
      notifyDealsListeners();
      return liveState.deals;
    }

    hasLoadedFromDb = true;
    lastFetchedCenter = center;
    const dbDeals = (data ?? []).map(mapDealsNearRow);
    liveState = {
      deals: mergeDealsWithSession(dbDeals),
      isLoading: false,
      error: null,
    };
    notifyDealsListeners();
    return liveState.deals;
  })();

  inFlightFetch = request;
  try {
    return await request;
  } finally {
    if (inFlightFetch === request) {
      inFlightFetch = null;
      inFlightTarget = null;
    }
  }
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
  const state = useSyncExternalStore(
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
    async (overrideCenter?: LatLng | null) => {
      const target = overrideCenter ?? { latitude: lat, longitude: lng };
      return fetchApprovedDeals(target, { force: true });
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
      validUntil: validUntilDate
        ? validUntilDate.toISOString()
        : NO_EXPIRATION_FALLBACK_ISO,
      createdAt: new Date().toISOString(),
      confirmations: 0,
      denials: 0,
    };

    sessionSubmittedDeals.set(dealId, optimisticDeal);
    liveState = {
      deals: [
        optimisticDeal,
        ...liveState.deals.filter((d) => d.id !== dealId),
      ],
      isLoading: false,
      error: null,
    };
    notifyDealsListeners();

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

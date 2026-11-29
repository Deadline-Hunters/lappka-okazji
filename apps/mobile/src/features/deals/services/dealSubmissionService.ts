import { useCallback, useEffect, useSyncExternalStore } from "react";

import type { Database } from "@/lib/database.types";
import { DEFAULT_CENTER, type LatLng } from "@/lib/geo";
import { supabase } from "@/lib/supabase";

import { MOCK_DEALS } from "../mockDeals";
import { CATEGORIES, type Deal, type DealCategory } from "../types";
import { DEFAULT_PIN_LOCATION_NAME } from "../form/Step2Location";
import {
  getCalculatedExpirationDate,
  type DealFormData,
} from "../validation/dealFormValidation";
import { PROFANITY_ERROR_MESSAGE } from "../validation/profanity";

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const DEALS_FETCH_RADIUS_METERS = 20_000;
const DEALS_FETCH_LIMIT = 500;

type DealsNearRow =
  Database["public"]["Functions"]["deals_near"]["Returns"][number];

export type SubmitDealResult = {
  dealId: string;
  imageUrl?: string;
};

// Shared live store for deals loaded from Supabase + optimistic newly published deals
let currentDealsSnapshot: Deal[] = MOCK_DEALS;
let hasLoadedFromDb = false;
const sessionSubmittedDeals = new Map<string, Deal>();
const reportedDealIds = new Set<string>();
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

function getDealsSnapshot(): Deal[] {
  return currentDealsSnapshot;
}

function toDealCategory(categoryId: string): DealCategory {
  return Object.prototype.hasOwnProperty.call(CATEGORIES, categoryId)
    ? (categoryId as DealCategory)
    : "inne";
}

function resolveDealImageUrl(
  imagePathOrUrl: string | null | undefined,
): string | undefined {
  if (!imagePathOrUrl) return undefined;
  if (/^https?:\/\//i.test(imagePathOrUrl)) return imagePathOrUrl;
  return supabase.storage.from("deal-images").getPublicUrl(imagePathOrUrl).data
    .publicUrl;
}

function mapDealsNearRow(row: DealsNearRow): Deal {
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
    price: (row.price ?? undefined) as unknown as number,
    oldPrice: row.old_price ?? undefined,
    badgeText: row.discount_label ?? undefined,
    couponCode: row.coupon_code ?? undefined,
    imageUrl: resolveDealImageUrl(row.image_url),
    validUntil: row.valid_until,
    createdAt: row.created_at,
    confirmations: row.confirmations,
    denials: row.denials,
  };
}

function mergeDealsWithSession(baseDeals: readonly Deal[]): Deal[] {
  const byId = new Map<string, Deal>();

  for (const [id, submitted] of sessionSubmittedDeals) {
    if (!reportedDealIds.has(id)) {
      byId.set(id, submitted);
    }
  }

  for (const deal of baseDeals) {
    sessionSubmittedDeals.delete(deal.id);
    if (!reportedDealIds.has(deal.id)) {
      byId.set(deal.id, deal);
    }
  }

  return Array.from(byId.values());
}

/**
 * Fetches approved, active deals near `center` from Supabase (`deals_near` RPC)
 * and updates all subscribed screens (`MapScreen`, `DealsScreen`).
 */
export async function fetchApprovedDeals(
  center: LatLng = DEFAULT_CENTER,
): Promise<Deal[]> {
  const { data, error } = await supabase.rpc("deals_near", {
    p_latitude: center.latitude,
    p_longitude: center.longitude,
    p_radius_m: DEALS_FETCH_RADIUS_METERS,
    p_include_expired: false,
    p_limit: DEALS_FETCH_LIMIT,
  });

  if (error) {
    console.warn("[dealSubmissionService] Failed to fetch deals_near:", error);
    if (!hasLoadedFromDb) {
      currentDealsSnapshot = mergeDealsWithSession(MOCK_DEALS);
      notifyDealsListeners();
    }
    return currentDealsSnapshot;
  }

  hasLoadedFromDb = true;
  const dbDeals = (data ?? []).map(mapDealsNearRow);
  currentDealsSnapshot = mergeDealsWithSession(dbDeals);
  notifyDealsListeners();
  return currentDealsSnapshot;
}

/**
 * Subscribes a screen to live approved deals from Supabase + newly published deals.
 */
export function useLiveDeals(center?: LatLng | null) {
  const deals = useSyncExternalStore(
    subscribeDeals,
    getDealsSnapshot,
    getDealsSnapshot,
  );

  const lat = center?.latitude ?? DEFAULT_CENTER.latitude;
  const lng = center?.longitude ?? DEFAULT_CENTER.longitude;

  useEffect(() => {
    void fetchApprovedDeals({ latitude: lat, longitude: lng });
  }, [lat, lng]);

  const refreshDeals = useCallback(
    async (overrideCenter?: LatLng | null) => {
      const target = overrideCenter ?? { latitude: lat, longitude: lng };
      return fetchApprovedDeals(target);
    },
    [lat, lng],
  );

  return { deals, refreshDeals };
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
      formData.customDate,
    );

    const price = formData.offerMode === "price" ? formData.price : undefined;
    const discountLabel =
      formData.offerMode === "discount" && formData.discountPercentage != null
        ? `-${formData.discountPercentage}%`
        : undefined;

    const { data: dealId, error } = await supabase.rpc("submit_deal", {
      // validateAll() guarantees category and location are present before submission.
      p_category_id: formData.category!,
      p_title: formData.title.trim(),
      p_valid_until: validUntilDate.toISOString(),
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
      storeName: formData.storeName.trim() || DEFAULT_PIN_LOCATION_NAME,
      address: formData.storeAddress.trim(),
      category: formData.category!,
      location: dealCoordinates,
      price: price as unknown as number,
      badgeText: discountLabel,
      imageUrl: publicImageUrl,
      validUntil: validUntilDate.toISOString(),
      createdAt: new Date().toISOString(),
      confirmations: 0,
      denials: 0,
    };

    sessionSubmittedDeals.set(dealId, optimisticDeal);
    currentDealsSnapshot = [
      optimisticDeal,
      ...currentDealsSnapshot.filter((d) => d.id !== dealId),
    ];
    notifyDealsListeners();

    void fetchApprovedDeals(dealCoordinates);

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

/**
 * Reports a deal for violating community rules:
 * - 1st–2nd distinct user report moves it to `in_moderation` (stays visible on map).
 * - 3rd+ distinct user report moves it to `needs_approval` and hides it from the map.
 */
export async function reportDeal(
  dealId: string,
  reason?: string,
): Promise<Database["public"]["Enums"]["moderation_status"]> {
  const { data: nextStatus, error } = await supabase.rpc("report_deal", {
    p_deal_id: dealId,
    p_reason: reason?.trim() || undefined,
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (error.code === "54000" || msg.includes("too many reports")) {
      throw new Error(
        "Wysłano zbyt wiele zgłoszeń w krótkim czasie. Spróbuj ponownie później.",
      );
    }
    if (msg.includes("cannot report own deal")) {
      throw new Error("Nie możesz zgłosić własnej okazji.");
    }
    throw new Error("Nie udało się zgłosić okazji. Spróbuj ponownie później.");
  }

  if (
    nextStatus === "needs_approval" ||
    nextStatus === "pending" ||
    nextStatus === "rejected"
  ) {
    reportedDealIds.add(dealId);
    sessionSubmittedDeals.delete(dealId);
    currentDealsSnapshot = currentDealsSnapshot.filter((d) => d.id !== dealId);
    notifyDealsListeners();
  }

  return nextStatus;
}

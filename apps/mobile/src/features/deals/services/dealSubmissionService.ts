import { DEFAULT_CENTER, type LatLng } from "@/lib/geo";
import { queryInvalidations } from "@/lib/query-cache";
import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

import type { Deal, DealCategory } from "../types";
import {
  getCalculatedExpirationDate,
  type DealFormData,
} from "../validation/dealFormValidation";
import { PROFANITY_ERROR_MESSAGE } from "../validation/profanity";
import { deleteDealImage, uploadDealImage } from "./dealImageService";
import { recordSubmittedDeal } from "./dealsCache";
import { fetchApprovedDeals } from "./dealsService";
import {
  executeDealSubmission,
  type SubmitDealRpcArgs,
} from "./dealSubmissionFlow";

export type SubmitDealResult = {
  dealId: string;
  imageUrl?: string;
};

type PreparedDealSubmission = {
  category: DealCategory;
  title: string;
  description?: string;
  storeName: string;
  storeAddress: string;
  locationId?: string;
  chainBrandId?: string;
  chainBrandName?: string;
  dealCoordinates: LatLng;
  price?: number;
  discountLabel?: string;
  validUntilIso: string | null;
  rpcArgs: Omit<SubmitDealRpcArgs, "p_image_url">;
};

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
  if (
    msg.includes("p_apply_to_all_stores requires") ||
    msg.includes("not part of a store chain")
  ) {
    return "Nie można dodać oferty do całej sieci dla wybranego sklepu. Wybierz sklep należący do sieci.";
  }
  if (msg.includes("too many chain-wide submissions")) {
    return "Dodano zbyt wiele ofert sieciowych. Spróbuj ponownie później.";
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
 * Publishes a deal to Supabase (`submit_deal` RPC) with instant approval
 * and immediately adds it to the live map/deals state.
 */
export async function submitDeal(
  formData: DealFormData,
  userId: string,
): Promise<SubmitDealResult> {
  return executeDealSubmission<PreparedDealSubmission>({
    imageUri: formData.imageUri,
    prepareSubmission: () => {
      if (!formData.category) {
        throw new Error(mapSubmissionErrorMessage("22023"));
      }

      const validUntilDate = getCalculatedExpirationDate(
        formData.expirationType,
        formData.customDays,
      );
      const validUntilIso = validUntilDate
        ? validUntilDate.toISOString()
        : null;
      const price = formData.offerMode === "price" ? formData.price : undefined;
      const discountLabel =
        formData.offerMode === "discount" && formData.discountPercentage != null
          ? `-${formData.discountPercentage}%`
          : undefined;
      const title = formData.title.trim();
      const description = formData.description.trim() || undefined;
      const storeName = formData.storeName.trim();
      const storeAddress = formData.storeAddress.trim();
      const locationId = formData.selectedStoreId ?? undefined;
      const chainBrandId = formData.applyToAllChainStores
        ? (formData.selectedStoreBrandId ?? undefined)
        : undefined;
      const chainBrandName = formData.applyToAllChainStores
        ? (formData.selectedStoreBrandName ?? undefined)
        : undefined;
      const dealCoordinates = formData.location ?? DEFAULT_CENTER;

      return {
        category: formData.category,
        title,
        description,
        storeName,
        storeAddress,
        locationId,
        chainBrandId,
        chainBrandName,
        dealCoordinates,
        price,
        discountLabel,
        validUntilIso,
        rpcArgs: {
          p_category_id: formData.category,
          p_title: title,
          p_valid_until: validUntilIso ?? undefined,
          p_price: price,
          p_discount_label: discountLabel,
          p_location_id: formData.selectedStoreId || undefined,
          p_location_name: storeName || undefined,
          p_location_address: storeAddress || undefined,
          p_location_latitude: formData.location?.latitude,
          p_location_longitude: formData.location?.longitude,
          p_description: description,
          p_apply_to_all_stores: formData.applyToAllChainStores,
        },
      };
    },
    uploadImage: (imageUri) => uploadDealImage(imageUri, userId),
    insertDeal: (prepared, imagePath) =>
      supabase.rpc("submit_deal", {
        ...prepared.rpcArgs,
        p_image_url: imagePath,
      }),
    deleteImage: deleteDealImage,
    mapRpcError: mapSubmissionErrorMessage,
    onPersisted: ({ dealId, publicImageUrl, prepared }) => {
      const optimisticDeal: Deal = {
        id: dealId,
        title: prepared.title,
        description: prepared.description,
        storeName: prepared.storeName,
        address: prepared.storeAddress,
        locationId: prepared.locationId,
        brandId: prepared.chainBrandId,
        brandName: prepared.chainBrandName,
        category: prepared.category,
        location: prepared.dealCoordinates,
        price: prepared.price,
        badgeText: prepared.discountLabel,
        imageUrl: publicImageUrl,
        validUntil: prepared.validUntilIso,
        createdAt: new Date().toISOString(),
        confirmations: 0,
        denials: 0,
      };

      recordSubmittedDeal(optimisticDeal);
      void queryInvalidations.dealSubmitted(queryClient, userId);
      void fetchApprovedDeals(prepared.dealCoordinates, { force: true });
    },
  });
}

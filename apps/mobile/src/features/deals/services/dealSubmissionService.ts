import { DEFAULT_CENTER, type LatLng } from "@/lib/geo";
import { queryInvalidations } from "@/lib/query-cache";
import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";
import { dealsMessages } from "@/messages";

import { findDuplicateDealInList } from "../duplicateDeal";
import type { Deal, DealCategory } from "../types";
import {
  getCalculatedExpirationDate,
  type DealFormData,
} from "../validation/dealFormValidation";
import { deleteDealImage, uploadDealImage } from "./dealImageService";
import { getLiveDealsState, recordSubmittedDeal } from "./dealsCache";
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

function mapSubmissionErrorMessage(
  code?: string,
  rawMessage?: string,
  details?: string,
): string {
  const msg = (rawMessage ?? "").toLowerCase();

  if (code === "23505" || msg.includes("duplicate active deal")) {
    const existingTitle = details?.trim();
    return existingTitle
      ? dealsMessages.errors.duplicateDealWithTitle(existingTitle)
      : dealsMessages.errors.duplicateDeal;
  }
  if (msg.includes("account is banned")) {
    return dealsMessages.errors.accountBanned;
  }
  if (msg.includes("prohibited words")) {
    return dealsMessages.errors.profanity;
  }
  if (msg.includes("image_url must reference")) {
    return dealsMessages.errors.invalidImage;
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
    return dealsMessages.errors.tooManySubmissions;
  }
  if (code === "28000" || msg.includes("authentication required")) {
    return dealsMessages.errors.authRequiredForPublish;
  }
  if (code === "22023" || code === "23514") {
    return dealsMessages.errors.invalidSubmissionData;
  }

  return dealsMessages.errors.publishFailed;
}

export type DuplicateDealMatch = {
  title: string;
  storeName: string;
};

function buildDuplicateCheckInput(formData: DealFormData) {
  const title = formData.title.trim();
  const locationId = formData.selectedStoreId || undefined;
  const storeName = formData.storeName.trim();
  const chainBrandId = formData.applyToAllChainStores
    ? (formData.selectedStoreBrandId ?? undefined)
    : undefined;

  return {
    title,
    locationId,
    storeName,
    chainBrandId,
    rpcArgs: {
      p_title: title,
      p_location_id: locationId,
      p_location_name: locationId ? undefined : storeName || undefined,
      p_location_latitude: formData.location?.latitude,
      p_location_longitude: formData.location?.longitude,
      p_apply_to_all_stores: formData.applyToAllChainStores,
    },
  };
}

/**
 * Checks whether an active deal already exists at the same store, within 10 m,
 * or across the selected chain (local cache first, then `find_duplicate_deal` RPC).
 */
export async function checkDuplicateDeal(
  formData: DealFormData,
): Promise<DuplicateDealMatch | null> {
  const input = buildDuplicateCheckInput(formData);
  if (!input.title || (!formData.location && !input.locationId)) {
    return null;
  }

  const localMatch = findDuplicateDealInList(
    {
      title: input.title,
      location: formData.location,
      locationId: input.locationId,
      storeName: input.storeName,
      chainBrandId: input.chainBrandId,
    },
    getLiveDealsState().deals,
  );
  if (localMatch) {
    return { title: localMatch.title, storeName: localMatch.storeName };
  }

  const { data, error } = await supabase.rpc(
    "find_duplicate_deal",
    input.rpcArgs,
  );
  if (error) {
    throw error;
  }

  if (data && data.length > 0) {
    return { title: data[0].title, storeName: data[0].location_name };
  }

  return null;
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
      const locationId = formData.selectedStoreId || undefined;
      const chainBrandId = formData.applyToAllChainStores
        ? (formData.selectedStoreBrandId ?? undefined)
        : undefined;
      const chainBrandName = formData.applyToAllChainStores
        ? (formData.selectedStoreBrandName ?? undefined)
        : undefined;
      const dealCoordinates = formData.location ?? DEFAULT_CENTER;

      const localDuplicate = findDuplicateDealInList(
        {
          title,
          location: formData.location,
          locationId,
          storeName,
          chainBrandId,
        },
        getLiveDealsState().deals,
      );
      if (localDuplicate) {
        throw new Error(
          dealsMessages.errors.duplicateDealWithTitle(localDuplicate.title),
        );
      }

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
    beforeUpload: async (prepared) => {
      if (!formData.imageUri) {
        return;
      }

      const { data, error } = await supabase.rpc("find_duplicate_deal", {
        p_title: prepared.title,
        p_location_id: prepared.locationId,
        p_location_name: prepared.locationId
          ? undefined
          : prepared.storeName || undefined,
        p_location_latitude: prepared.rpcArgs.p_location_latitude,
        p_location_longitude: prepared.rpcArgs.p_location_longitude,
        p_apply_to_all_stores: prepared.rpcArgs.p_apply_to_all_stores,
      });

      if (error) {
        console.warn(
          "[dealSubmissionService] find_duplicate_deal pre-upload check failed:",
          error.message,
        );
        return;
      }

      if (data && data.length > 0) {
        throw new Error(
          dealsMessages.errors.duplicateDealWithTitle(data[0].title),
        );
      }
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

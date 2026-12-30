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
import { mapSubmissionErrorMessage } from "./dealSubmissionErrors";
import {
  executeDealSubmission,
  type SubmitDealRpcArgs,
} from "./dealSubmissionFlow";
import { assertNoRemoteDuplicateBeforeUpload } from "./duplicateDealCheckService";

export {
  checkDuplicateDeal,
  type DuplicateDealMatch,
} from "./duplicateDealCheckService";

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
      await assertNoRemoteDuplicateBeforeUpload({
        title: prepared.title,
        locationId: prepared.locationId,
        storeName: prepared.storeName,
        latitude: prepared.rpcArgs.p_location_latitude,
        longitude: prepared.rpcArgs.p_location_longitude,
        applyToAllStores: prepared.rpcArgs.p_apply_to_all_stores,
      });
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

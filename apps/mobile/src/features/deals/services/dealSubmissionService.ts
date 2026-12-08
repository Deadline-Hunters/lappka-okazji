import { DEFAULT_CENTER } from "@/lib/geo";
import { supabase } from "@/lib/supabase";

import type { Deal } from "../types";
import {
  getCalculatedExpirationDate,
  type DealFormData,
} from "../validation/dealFormValidation";
import { PROFANITY_ERROR_MESSAGE } from "../validation/profanity";
import { deleteDealImage, uploadDealImage } from "./dealImageService";
import { recordSubmittedDeal } from "./dealsCache";
import { fetchApprovedDeals } from "./dealsService";

export type SubmitDealResult = {
  dealId: string;
  imageUrl?: string;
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

    recordSubmittedDeal(optimisticDeal);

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

import { supabase } from "@/lib/supabase";

import {
  getCalculatedExpirationDate,
  type DealFormData,
} from "../validation/dealFormValidation";

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export type SubmitDealResult = {
  dealId: string;
  imageUrl?: string;
};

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
 * Publishes a deal to Supabase (`submit_deal` RPC) with instant approval.
 * Cleans up any uploaded photo if the database call fails.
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
      // validateAll() guarantees category is present before submission.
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
      p_image_url: publicImageUrl,
    });

    if (error) {
      throw new Error(mapSubmissionErrorMessage(error.code, error.message));
    }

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
 * Reports a deal for violating community rules and moves it into moderation.
 */
export async function reportDeal(
  dealId: string,
  reason?: string,
): Promise<void> {
  const { error } = await supabase.rpc("report_deal", {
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
}

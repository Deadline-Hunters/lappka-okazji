import { getRandomBytes } from "expo-crypto";

import { supabase } from "@/lib/supabase";

const DEAL_IMAGES_BUCKET = "deal-images";
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const FILENAME_RANDOM_BYTES = 16;

function generateRandomHexSuffix(byteCount = FILENAME_RANDOM_BYTES): string {
  return Array.from(getRandomBytes(byteCount), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function resolveDealImageUrl(
  imagePathOrUrl: string | null | undefined,
): string | undefined {
  if (!imagePathOrUrl) return undefined;
  if (/^https?:\/\//i.test(imagePathOrUrl)) return imagePathOrUrl;
  return supabase.storage.from(DEAL_IMAGES_BUCKET).getPublicUrl(imagePathOrUrl)
    .data.publicUrl;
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
  } catch (err) {
    console.error("[dealImageService] Failed to read selected deal image:", {
      error: err,
    });
    throw new Error(
      "Nie udało się odczytać wybranego zdjęcia. Wybierz inne zdjęcie.",
    );
  }

  if (blob.size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error("Zdjęcie jest za duże (maksymalny rozmiar to 5 MB).");
  }

  const { extension, contentType } = resolveImageFormat(blob.type, imageUri);
  const randomSuffix = generateRandomHexSuffix();
  const filePath = `${userId}/${Date.now()}_${randomSuffix}.${extension}`;

  const { error: uploadError } = await supabase.storage
    .from(DEAL_IMAGES_BUCKET)
    .upload(filePath, blob, {
      contentType,
      upsert: false,
    });

  if (uploadError) {
    console.error("[dealImageService] Failed to upload deal image:", {
      path: filePath,
      error: uploadError,
    });
    throw new Error(
      "Nie udało się przesłać zdjęcia. Sprawdź połączenie i spróbuj ponownie.",
    );
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(DEAL_IMAGES_BUCKET).getPublicUrl(filePath);

  return { path: filePath, publicUrl };
}

function logCleanupFailure(path: string, error: unknown): void {
  console.error("[dealImageService] Failed to cleanup deal image:", {
    path,
    error,
  });
}

/**
 * Removes an uploaded image from `deal-images` if database insertion fails.
 */
export async function deleteDealImage(path: string): Promise<void> {
  try {
    const { error } = await supabase.storage
      .from(DEAL_IMAGES_BUCKET)
      .remove([path]);

    if (error) {
      logCleanupFailure(path, error);
    }
  } catch (err) {
    logCleanupFailure(path, err);
  }
}

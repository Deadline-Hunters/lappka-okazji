export type SubmitDealRpcArgs = {
  p_category_id: string;
  p_title: string;
  p_valid_until?: string;
  p_price?: number;
  p_discount_label?: string;
  p_location_id?: string;
  p_location_name?: string;
  p_location_address?: string;
  p_location_latitude?: number;
  p_location_longitude?: number;
  p_description?: string;
  p_image_url?: string;
  p_apply_to_all_stores?: boolean;
};

export type ExecuteDealSubmissionDeps<TPrepared> = {
  imageUri: string | null;
  prepareSubmission: () => TPrepared;
  beforeUpload?: (prepared: TPrepared) => Promise<void>;
  uploadImage: (
    imageUri: string,
  ) => Promise<{ path: string; publicUrl: string }>;
  insertDeal: (
    prepared: TPrepared,
    imagePath: string | undefined,
  ) => PromiseLike<{
    data: string | null;
    error: { code?: string; message?: string; details?: string } | null;
  }>;
  deleteImage: (path: string) => Promise<void>;
  onPersisted: (result: {
    dealId: string;
    publicImageUrl?: string;
    prepared: TPrepared;
  }) => void;
  mapRpcError: (code?: string, rawMessage?: string, details?: string) => string;
};

/**
 * Coordinates duplicate pre-checks, image upload, database insertion, and
 * optimistic cache update, guaranteeing orphan image cleanup on every failure
 * prior to DB persistence.
 */
export async function executeDealSubmission<TPrepared>({
  imageUri,
  prepareSubmission,
  beforeUpload,
  uploadImage,
  insertDeal,
  deleteImage,
  onPersisted,
  mapRpcError,
}: ExecuteDealSubmissionDeps<TPrepared>): Promise<{
  dealId: string;
  imageUrl?: string;
}> {
  let uploadedPath: string | null = null;
  let publicImageUrl: string | undefined;
  let dealPersisted = false;

  try {
    const prepared = prepareSubmission();

    if (beforeUpload) {
      await beforeUpload(prepared);
    }

    if (imageUri) {
      const uploadResult = await uploadImage(imageUri);
      uploadedPath = uploadResult.path;
      publicImageUrl = uploadResult.publicUrl;
    }

    const { data: dealId, error } = await insertDeal(
      prepared,
      uploadedPath ?? undefined,
    );

    if (error || !dealId) {
      throw new Error(mapRpcError(error?.code, error?.message, error?.details));
    }

    dealPersisted = true;
    onPersisted({ dealId, publicImageUrl, prepared });

    return {
      dealId,
      imageUrl: publicImageUrl,
    };
  } catch (error) {
    if (uploadedPath && !dealPersisted) {
      await deleteImage(uploadedPath);
    }
    throw error;
  }
}

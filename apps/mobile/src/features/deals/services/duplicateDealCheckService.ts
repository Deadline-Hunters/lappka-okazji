import { supabase } from "@/lib/supabase";
import { dealsMessages } from "@/messages";

import { findDuplicateDealInList } from "../duplicateDeal";
import type { DealFormData } from "../validation/dealFormValidation";
import { getLiveDealsState } from "./dealsCache";

export type DuplicateDealMatch = {
  title: string;
  storeName: string;
};

type DuplicateRpcInput = {
  title: string;
  locationId?: string;
  storeName?: string;
  latitude?: number;
  longitude?: number;
  applyToAllStores?: boolean;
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
 * Runs a best-effort remote duplicate check before uploading an image so
 * duplicates never leave unnecessary uploads in `deal-images`. Transient RPC
 * errors fall through to `submit_deal`, which enforces duplicates authoritatively.
 */
export async function assertNoRemoteDuplicateBeforeUpload(
  input: DuplicateRpcInput,
): Promise<void> {
  const { data, error } = await supabase.rpc("find_duplicate_deal", {
    p_title: input.title,
    p_location_id: input.locationId,
    p_location_name: input.locationId
      ? undefined
      : input.storeName || undefined,
    p_location_latitude: input.latitude,
    p_location_longitude: input.longitude,
    p_apply_to_all_stores: input.applyToAllStores,
  });

  if (error) {
    console.warn(
      "[dealSubmissionService] find_duplicate_deal pre-upload check failed:",
      error.message,
    );
    return;
  }

  if (data && data.length > 0) {
    throw new Error(dealsMessages.errors.duplicateDealWithTitle(data[0].title));
  }
}

import type { LatLng } from "@/lib/geo";
import { hasProfanity } from "@/lib/profanity";
import { dealsMessages } from "@/messages";

import type { DealCategory } from "../types";

export type ExpirationType = "today" | "tomorrow" | "custom" | "none";
export type OfferValueMode = "price" | "discount";

export type DealFormData = {
  // Step 1: Deal details
  title: string;
  category: DealCategory | null;
  imageUri: string | null;
  offerMode: OfferValueMode;
  price?: number;
  discountPercentage?: number;

  // Step 2: Location
  location: LatLng | null;
  selectedStoreId: string | null;
  storeName: string;
  storeAddress: string;
  selectedStoreBrandId: string | null;
  selectedStoreBrandName: string | null;
  applyToAllChainStores: boolean;

  // Step 3: Validity & hint
  expirationType: ExpirationType;
  customDays: string;
  description: string;
};

export type DealFormErrors = {
  title?: string;
  category?: string;
  price?: string;
  discountPercentage?: string;
  location?: string;
  storeName?: string;
  storeAddress?: string;
  applyToAllChainStores?: string;
  validUntil?: string;
  description?: string;
};

export const INITIAL_FORM_DATA: DealFormData = {
  title: "",
  category: null,
  imageUri: null,
  offerMode: "price",
  price: undefined,
  discountPercentage: undefined,

  location: null,
  selectedStoreId: null,
  storeName: "",
  storeAddress: "",
  selectedStoreBrandId: null,
  selectedStoreBrandName: null,
  applyToAllChainStores: false,

  expirationType: "today",
  customDays: "3",
  description: "",
};

export function parseCustomDays(rawDays: string | undefined): number | null {
  const trimmed = (rawDays ?? "").trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) return null;
  return parsed;
}

export function getCalculatedExpirationDate(
  type: ExpirationType,
  customDays: string,
): Date | null {
  if (type === "none") {
    return null;
  }

  const date = new Date();

  if (type === "today") {
    date.setHours(23, 59, 59, 999);
    return date;
  }

  if (type === "tomorrow") {
    date.setDate(date.getDate() + 1);
    date.setHours(23, 59, 59, 999);
    return date;
  }

  const days = parseCustomDays(customDays) ?? 3;
  date.setDate(date.getDate() + days);
  date.setHours(23, 59, 59, 999);
  return date;
}

export function validateStep1(data: Partial<DealFormData>): {
  isValid: boolean;
  errors: DealFormErrors;
} {
  const errors: DealFormErrors = {};
  const trimmedTitle = (data.title ?? "").trim();

  if (!trimmedTitle) {
    errors.title = dealsMessages.validation.titleRequired;
  } else if (trimmedTitle.length < 3) {
    errors.title = dealsMessages.validation.titleTooShort;
  } else if (trimmedTitle.length > 120) {
    errors.title = dealsMessages.validation.titleTooLong;
  } else if (hasProfanity(trimmedTitle)) {
    errors.title = dealsMessages.validation.profanity;
  }

  if (!data.category) {
    errors.category = dealsMessages.validation.categoryRequired;
  }

  const mode = data.offerMode ?? "price";
  if (mode === "price" && data.price != null) {
    if (Number.isNaN(data.price) || data.price < 0) {
      errors.price = dealsMessages.validation.priceNegative;
    } else if (data.price > 999999.99) {
      errors.price = dealsMessages.validation.priceTooHigh;
    }
  }

  if (mode === "discount" && data.discountPercentage != null) {
    if (
      !Number.isInteger(data.discountPercentage) ||
      data.discountPercentage < 1 ||
      data.discountPercentage > 99
    ) {
      errors.discountPercentage = dealsMessages.validation.discountRange;
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateStep2(data: Partial<DealFormData>): {
  isValid: boolean;
  errors: DealFormErrors;
} {
  const errors: DealFormErrors = {};

  if (
    !data.location ||
    data.location.latitude < -90 ||
    data.location.latitude > 90 ||
    data.location.longitude < -180 ||
    data.location.longitude > 180
  ) {
    errors.location = dealsMessages.validation.locationInvalid;
  }

  const trimmedStore = (data.storeName ?? "").trim();
  if (!trimmedStore) {
    errors.storeName = dealsMessages.validation.storeNameRequired;
  } else if (trimmedStore.length < 2) {
    errors.storeName = dealsMessages.validation.storeNameTooShort;
  } else if (trimmedStore.length > 120) {
    errors.storeName = dealsMessages.validation.storeNameTooLong;
  } else if (!data.selectedStoreId && hasProfanity(trimmedStore)) {
    errors.storeName = dealsMessages.validation.profanity;
  }

  const trimmedAddress = (data.storeAddress ?? "").trim();
  if (trimmedAddress) {
    if (trimmedAddress.length > 200) {
      errors.storeAddress = dealsMessages.validation.storeAddressTooLong;
    } else if (!data.selectedStoreId && hasProfanity(trimmedAddress)) {
      errors.storeAddress = dealsMessages.validation.profanity;
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateStep3(data: Partial<DealFormData>): {
  isValid: boolean;
  errors: DealFormErrors;
} {
  const errors: DealFormErrors = {};
  const expType = data.expirationType ?? "today";

  if (data.applyToAllChainStores && !data.selectedStoreBrandId) {
    errors.applyToAllChainStores =
      "Aby dodać ofertę do całej sieci, wybierz sklep należący do sieci";
  }

  if (expType === "custom") {
    const parsedDays = parseCustomDays(data.customDays);
    if (parsedDays === null) {
      errors.validUntil = dealsMessages.validation.customDaysInvalid;
    }
  } else if (expType !== "none") {
    const expDate = getCalculatedExpirationDate(
      expType,
      data.customDays ?? "3",
    );
    if (expDate && expDate.getTime() <= Date.now()) {
      errors.validUntil = dealsMessages.validation.validUntilPast;
    }
  }

  const trimmedDesc = (data.description ?? "").trim();
  if (trimmedDesc) {
    if (trimmedDesc.length > 1000) {
      errors.description = dealsMessages.validation.descriptionTooLong;
    } else if (hasProfanity(trimmedDesc)) {
      errors.description = dealsMessages.validation.profanity;
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateAll(data: DealFormData): {
  isValid: boolean;
  errors: DealFormErrors;
} {
  const s1 = validateStep1(data);
  const s2 = validateStep2(data);
  const s3 = validateStep3(data);

  const errors: DealFormErrors = {
    ...s1.errors,
    ...s2.errors,
    ...s3.errors,
  };

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

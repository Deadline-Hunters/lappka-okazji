import type { LatLng } from "@/lib/geo";

import type { DealCategory } from "../types";
import { hasProfanity, PROFANITY_ERROR_MESSAGE } from "./profanity";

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
    errors.title = "Wprowadź tytuł okazji";
  } else if (trimmedTitle.length < 3) {
    errors.title = "Tytuł musi mieć co najmniej 3 znaki";
  } else if (trimmedTitle.length > 120) {
    errors.title = "Tytuł może mieć maksymalnie 120 znaków";
  } else if (hasProfanity(trimmedTitle)) {
    errors.title = PROFANITY_ERROR_MESSAGE;
  }

  if (!data.category) {
    errors.category = "Wybierz kategorię okazji";
  }

  const mode = data.offerMode ?? "price";
  if (mode === "price" && data.price != null) {
    if (Number.isNaN(data.price) || data.price < 0) {
      errors.price = "Cena nie może być ujemna";
    } else if (data.price > 999999.99) {
      errors.price = "Cena jest zbyt wysoka";
    }
  }

  if (mode === "discount" && data.discountPercentage != null) {
    if (
      !Number.isInteger(data.discountPercentage) ||
      data.discountPercentage < 1 ||
      data.discountPercentage > 99
    ) {
      errors.discountPercentage = "Podaj zniżkę w zakresie od 1 do 99%";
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
    errors.location = "Wybierz prawidłową lokalizację okazji na mapie";
  }

  const trimmedStore = (data.storeName ?? "").trim();
  if (!trimmedStore) {
    errors.storeName = "Wpisz nazwę sklepu / lokalu lub wybierz punkt z listy";
  } else if (trimmedStore.length < 2) {
    errors.storeName = "Nazwa sklepu lub lokalu musi mieć co najmniej 2 znaki";
  } else if (trimmedStore.length > 120) {
    errors.storeName = "Nazwa miejsca może mieć maksymalnie 120 znaków";
  } else if (!data.selectedStoreId && hasProfanity(trimmedStore)) {
    errors.storeName = PROFANITY_ERROR_MESSAGE;
  }

  const trimmedAddress = (data.storeAddress ?? "").trim();
  if (trimmedAddress) {
    if (trimmedAddress.length > 200) {
      errors.storeAddress = "Adres może mieć maksymalnie 200 znaków";
    } else if (!data.selectedStoreId && hasProfanity(trimmedAddress)) {
      errors.storeAddress = PROFANITY_ERROR_MESSAGE;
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
      errors.validUntil = "Podaj poprawną liczbę dni (od 1 do 365)";
    }
  } else if (expType !== "none") {
    const expDate = getCalculatedExpirationDate(
      expType,
      data.customDays ?? "3",
    );
    if (expDate && expDate.getTime() <= Date.now()) {
      errors.validUntil = "Termin ważności nie może być w przeszłości";
    }
  }

  const trimmedDesc = (data.description ?? "").trim();
  if (trimmedDesc) {
    if (trimmedDesc.length > 1000) {
      errors.description = "Wskazówka może mieć maksymalnie 1000 znaków";
    } else if (hasProfanity(trimmedDesc)) {
      errors.description = PROFANITY_ERROR_MESSAGE;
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

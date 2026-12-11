import { hasProfanity, isProfanityError } from "@/lib/profanity";

export const PROFILE_PROFANITY_ERROR_MESSAGE =
  "Treść zawiera niedozwolone słowa. Zmień ją przed zapisaniem profilu.";

export const USERNAME_REGEX = /^[A-Za-z0-9_.]{3,30}$/;

export type ProfileFieldsInput = {
  firstName?: string;
  lastName?: string;
  username?: string;
};

export type ProfileFieldErrors = {
  firstName?: string;
  lastName?: string;
  username?: string;
};

export function validateProfileFields(data: ProfileFieldsInput): {
  isValid: boolean;
  errors: ProfileFieldErrors;
} {
  const errors: ProfileFieldErrors = {};

  if (data.firstName !== undefined) {
    const trimmed = data.firstName.trim();
    if (!trimmed || trimmed.length > 60) {
      errors.firstName = "Podaj imię (maksymalnie 60 znaków).";
    } else if (hasProfanity(trimmed)) {
      errors.firstName = PROFILE_PROFANITY_ERROR_MESSAGE;
    }
  }

  if (data.lastName !== undefined) {
    const trimmed = data.lastName.trim();
    if (!trimmed || trimmed.length > 60) {
      errors.lastName = "Podaj nazwisko (maksymalnie 60 znaków).";
    } else if (hasProfanity(trimmed)) {
      errors.lastName = PROFILE_PROFANITY_ERROR_MESSAGE;
    }
  }

  if (data.username !== undefined) {
    const trimmed = data.username.trim();
    if (!trimmed) {
      errors.username = "Podaj nazwę użytkownika.";
    } else if (!USERNAME_REGEX.test(trimmed)) {
      errors.username =
        "Nazwa użytkownika musi mieć 3–30 znaków (litery, cyfry, _ lub .).";
    } else if (hasProfanity(trimmed)) {
      errors.username = PROFILE_PROFANITY_ERROR_MESSAGE;
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function mapProfileErrorMessage(rawMessage?: string | null): string {
  if (isProfanityError(rawMessage)) {
    return PROFILE_PROFANITY_ERROR_MESSAGE;
  }

  return "Nie udało się zapisać profilu. Spróbuj ponownie później.";
}

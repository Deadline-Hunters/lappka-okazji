import { isAuthApiError } from "@supabase/supabase-js";

import { isProfanityError } from "@/lib/profanity";
import { authMessages } from "@/messages";

export function authErrorMessage(error: unknown): string {
  if (isAuthApiError(error)) {
    switch (error.code) {
      case "invalid_credentials":
        return authMessages.errors.invalidCredentials;
      case "email_not_confirmed":
        return authMessages.errors.emailNotConfirmed;
      case "user_already_exists":
      case "email_exists":
        return authMessages.errors.emailExists;
      case "weak_password":
        return authMessages.errors.weakPassword;
      case "email_address_invalid":
        return authMessages.errors.invalidEmail;
      case "otp_expired":
      case "otp_disabled":
        return authMessages.errors.invalidCode;
      case "over_email_send_rate_limit":
      case "over_request_rate_limit":
        return authMessages.errors.rateLimit;
    }
  }

  if (
    error instanceof TypeError ||
    (error instanceof Error &&
      /network request failed|failed to fetch|fetch failed/i.test(
        error.message,
      ))
  ) {
    return authMessages.errors.network;
  }

  if (error instanceof Error && isProfanityError(error.message)) {
    return authMessages.errors.profanity;
  }

  console.error("Authentication request failed", error);
  return authMessages.errors.unknown;
}

import { supabase } from "@/lib/supabase";
import { profileMessages } from "@/messages";

/**
 * First name, last name and email of the signed-in user.
 *
 * Masked values look like "K*****" and "k****@e****.com". `null` means the
 * field is not filled in.
 */
export interface PersonalData {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
}

export type RevealResult =
  | { status: "ok"; data: PersonalData }
  | { status: "invalid_password" }
  | { status: "too_many_attempts" };

/**
 * Loads the masked personal data. The database masks the values, so the real
 * ones never reach the app without a password.
 */
export async function fetchMaskedPersonalData(): Promise<PersonalData> {
  const { data, error } = await supabase
    .rpc("get_my_personal_data_masked")
    .maybeSingle();

  if (error) {
    console.error("[personalDataService] Failed to load masked data");
    throw new Error(profileMessages.errors.personalDataLoadFailed);
  }

  return {
    firstName: data?.first_name ?? null,
    lastName: data?.last_name ?? null,
    email: data?.email ?? null,
  };
}

/**
 * Checks the password in the database and returns the real personal data.
 * Five wrong passwords in 15 minutes block further attempts.
 */
export async function revealPersonalData(
  password: string,
): Promise<RevealResult> {
  const { data, error } = await supabase
    .rpc("reveal_my_personal_data", { p_password: password })
    .maybeSingle();

  // Never log the request: it contains the password.
  if (error || !data) {
    console.error("[personalDataService] Reveal request failed");
    throw new Error(profileMessages.errors.passwordCheckFailed);
  }

  switch (data.status) {
    case "ok":
      return {
        status: "ok",
        data: {
          firstName: data.first_name,
          lastName: data.last_name,
          email: data.email,
        },
      };
    case "invalid_password":
    case "too_many_attempts":
      return { status: data.status };
    default:
      throw new Error(profileMessages.errors.passwordCheckFailed);
  }
}

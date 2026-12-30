import { dealsMessages } from "@/messages";

/** Maps `submit_deal` RPC errors into user-facing Polish messages. */
export function mapSubmissionErrorMessage(
  code?: string,
  rawMessage?: string,
  details?: string,
): string {
  const msg = (rawMessage ?? "").toLowerCase();

  if (code === "23505" || msg.includes("duplicate active deal")) {
    const existingTitle = details?.trim();
    return existingTitle
      ? dealsMessages.errors.duplicateDealWithTitle(existingTitle)
      : dealsMessages.errors.duplicateDeal;
  }
  if (msg.includes("account is banned")) {
    return dealsMessages.errors.accountBanned;
  }
  if (msg.includes("prohibited words")) {
    return dealsMessages.errors.profanity;
  }
  if (msg.includes("image_url must reference")) {
    return dealsMessages.errors.invalidImage;
  }
  if (
    msg.includes("p_apply_to_all_stores requires") ||
    msg.includes("not part of a store chain")
  ) {
    return "Nie można dodać oferty do całej sieci dla wybranego sklepu. Wybierz sklep należący do sieci.";
  }
  if (msg.includes("too many chain-wide submissions")) {
    return "Dodano zbyt wiele ofert sieciowych. Spróbuj ponownie później.";
  }
  if (code === "54000" || msg.includes("too many submissions")) {
    return dealsMessages.errors.tooManySubmissions;
  }
  if (code === "28000" || msg.includes("authentication required")) {
    return dealsMessages.errors.authRequiredForPublish;
  }
  if (code === "22023" || code === "23514") {
    return dealsMessages.errors.invalidSubmissionData;
  }

  return dealsMessages.errors.publishFailed;
}

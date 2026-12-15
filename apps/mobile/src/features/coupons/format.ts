// Validity badge on the coupon card, e.g. "Ważne do 05.01". Returns null when the
// date is missing or unparseable, so the badge is hidden instead of showing "Invalid Date".
export function formatValidity(validUntil?: string) {
  if (!validUntil) return null;

  const date = new Date(validUntil);
  if (Number.isNaN(date.getTime())) return null;

  const day = `${date.getDate()}`.padStart(2, "0");
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  return `Ważne do ${day}.${month}`;
}

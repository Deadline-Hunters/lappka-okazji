export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidAge(age: string): boolean {
  const trimmedAge = age.trim();
  return (
    /^\d{1,3}$/.test(trimmedAge) &&
    Number(trimmedAge) >= 1 &&
    Number(trimmedAge) <= 120
  );
}

export function isValidPassword(password: string): boolean {
  return password.length >= 6;
}

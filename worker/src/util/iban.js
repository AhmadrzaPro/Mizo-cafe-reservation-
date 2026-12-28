import { normalizeDigits } from "./mobile.js";
/** An Iranian bank account number (Sheba) as IR and 24 digits, or null when it is mistyped. */
export function normalizeIban(value) {
  const digits = normalizeDigits(value).replace(/[\s-]/g, "").replace(/^ir/i, "");
  if (!/^\d{24}$/.test(digits)) return null;
  // ISO 13616: country and check digits last, letters as numbers (I=18, R=27), modulo 97 is 1.
  return BigInt(`${digits.slice(2)}1827${digits.slice(0, 2)}`) % 97n === 1n ? `IR${digits}` : null;
}

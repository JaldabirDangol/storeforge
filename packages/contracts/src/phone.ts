/**
 * Nepali mobile numbers, the only numbers this shop signs in with or texts: ten digits starting
 * 96, 97 or 98. Refusing every other number is also the first defence against SMS pumping.
 */
const NEPALI_MOBILE = /^\+9779[6-8]\d{8}$/;

/**
 * `98XXXXXXXX`, `977 98XXXXXXXX`, `+977-98…` and `00977 98…` become `+97798XXXXXXXX`.
 * Null for anything that is not a Nepali mobile number.
 */
export function normalizeNepaliMobile(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\+?[0-9 ()-]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) {
    if (!digits.startsWith('977')) return null;
    digits = digits.slice(3);
  } else if (digits.startsWith('00977')) digits = digits.slice(5);
  else if (digits.length === 13 && digits.startsWith('977')) digits = digits.slice(3);
  const normalized = `+977${digits}`;
  return NEPALI_MOBILE.test(normalized) ? normalized : null;
}

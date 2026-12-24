/**
 * Indian mobile numbers, as typed by the user -> E.164 (+91XXXXXXXXXX).
 * Accepts "98765 43210", "098765-43210", "+91 98765 43210", "919876543210".
 * Returns null for anything else. The server only accepts +91 numbers.
 */
export const toE164 = (input) => {
  if (typeof input !== "string") return null;
  let digits = input.replace(/[\s()-]/g, "");

  if (digits.startsWith("+91")) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);

  return /^\d{10}$/.test(digits) ? `+91${digits}` : null;
};

/** "+919876543210" -> "+91 98765 43210", for showing back to the user. */
export const formatPhone = (e164) =>
  /^\+91\d{10}$/.test(e164 ?? "") ? `+91 ${e164.slice(3, 8)} ${e164.slice(8)}` : e164 ?? "";

export const isSixDigitCode = (code) => /^\d{6}$/.test(code ?? "");

export const MAX_NAME_LENGTH = 60;

/** Same rule as the server: trimmed, single spaces, 1-60 characters. */
export const cleanName = (name) => {
  if (typeof name !== "string") return null;
  const trimmed = name.trim().replace(/\s+/g, " ");
  return trimmed && trimmed.length <= MAX_NAME_LENGTH ? trimmed : null;
};

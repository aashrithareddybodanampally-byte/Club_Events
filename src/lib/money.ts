/**
 * Exact money helpers for payment verification.
 *
 * Amounts are parsed into integer paise (BigInt) and compared as integers.
 * Never convert payment amounts to floating point for matching.
 */

const AMOUNT_PATTERN = /^\d+(?:\.\d{1,2})?$/;

export function cleanAmountString(value: string): string {
  let s = value.trim();
  s = s.replace(/^(?:₹|rs\.?|inr)\s*/i, "");
  s = s.replace(/\s*(?:₹|rs\.?|inr)$/i, "");
  s = s.replace(/,/g, "").replace(/\s+/g, "");
  if (s.endsWith("/-")) s = s.slice(0, -2);
  return s;
}

/**
 * Parse a human/Excel/CSV amount into exact paise.
 * Returns null when the value is not a valid non-negative amount with <= 2 decimals.
 */
export function parseAmountToPaise(value: unknown): bigint | null {
  if (typeof value === "bigint") {
    return value >= BigInt(0) ? value : null;
  }

  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    text = String(value);
  } else if (typeof value === "string") {
    text = value;
  } else {
    return null;
  }

  const clean = cleanAmountString(text);
  if (!AMOUNT_PATTERN.test(clean)) return null;

  const [whole, fraction = ""] = clean.split(".");
  const paise =
    BigInt(whole) * BigInt(100) + BigInt((fraction + "00").slice(0, 2));
  return paise;
}

export function paiseToAmountString(paise: bigint): string {
  const hundred = BigInt(100);
  const safe = paise < BigInt(0) ? BigInt(0) : paise;
  const whole = safe / hundred;
  const fraction = (safe % hundred).toString().padStart(2, "0");
  return `${whole.toString()}.${fraction}`;
}

/** Canonical decimal string with 2 decimals, e.g. "300.00". */
export function normalizeAmount(value: unknown): string | null {
  const paise = parseAmountToPaise(value);
  return paise === null ? null : paiseToAmountString(paise);
}

export function amountsEqual(a: unknown, b: unknown): boolean {
  const left = parseAmountToPaise(a);
  const right = parseAmountToPaise(b);
  return left !== null && right !== null && left === right;
}

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedRest},${lastThree}`;
}

export function formatAmount(value: unknown): string {
  const paise = parseAmountToPaise(value);
  if (paise === null) return value === null || value === undefined ? "—" : String(value);
  const hundred = BigInt(100);
  const whole = groupIndianDigits((paise / hundred).toString());
  const fraction = paise % hundred;
  return fraction === BigInt(0)
    ? `₹${whole}`
    : `₹${whole}.${fraction.toString().padStart(2, "0")}`;
}

export function cleanUtr(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

export function normalizeUtr(value: unknown): string {
  return cleanUtr(value).replace(/\s+/g, "").toUpperCase();
}

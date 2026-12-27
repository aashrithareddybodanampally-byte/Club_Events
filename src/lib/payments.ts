import { normalizeAmount } from "@/lib/money";

export type PaymentStatus =
  | "verified"
  | "not_found"
  | "amount_mismatch"
  | "duplicate"
  | "needs_review";

export const PAYMENT_STATUSES: readonly PaymentStatus[] = [
  "verified",
  "not_found",
  "amount_mismatch",
  "duplicate",
  "needs_review",
];

export const PAYMENT_STATUS_ORDER: PaymentStatus[] = [
  "verified",
  "needs_review",
  "amount_mismatch",
  "not_found",
  "duplicate",
];

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  verified: {
    label: "Verified",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-600",
  },
  not_found: {
    label: "Not found",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-600",
  },
  amount_mismatch: {
    label: "Amount mismatch",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    dotClass: "bg-orange-500",
  },
  duplicate: {
    label: "Duplicate",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
    dotClass: "bg-purple-600",
  },
  needs_review: {
    label: "Needs review",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
  },
};

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === "string" && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

export const PAYMENT_BUCKET = "payment-files";
export const MAX_PAYMENT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_CLAIMS_PER_BATCH = 2000;
export const MAX_STATEMENT_ROWS = 5000;

export const ALLOWED_SHEET_MIME_TYPES = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "application/csv",
] as const;

export const ALLOWED_SCREENSHOT_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export interface PaymentBatchRow {
  id: string;
  club_id: string;
  event_id: string;
  label: string;
  sheet_path: string;
  uploaded_by: string | null;
  created_at: string;
}

export interface PaymentRow {
  id: string;
  club_id: string;
  batch_id: string;
  line_no: number;
  name: string;
  utr: string;
  amount: string;
  screenshot_file: string;
  screenshot_path: string | null;
  screenshot_hash: string | null;
  ocr_readable: boolean;
  ocr_utr: string | null;
  ocr_amount: string | null;
  ocr_confidence: number | null;
  ocr_note: string;
  status: PaymentStatus;
  reason: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentDisplayRow extends PaymentRow {
  eventName: string;
  batchLabel: string;
  uploadedBy: string | null;
  uploadedByName: string;
  reviewedByName: string | null;
  screenshotUrl: string | null;
}

export type RawPaymentRow = Omit<PaymentRow, "amount" | "ocr_amount" | "line_no"> & {
  amount: string | number;
  ocr_amount: string | number | null;
  line_no?: number;
};

export function normalizePaymentRow(row: RawPaymentRow): PaymentRow {
  return {
    ...row,
    line_no: row.line_no ?? 0,
    amount: normalizeAmount(row.amount) ?? String(row.amount),
    ocr_amount:
      row.ocr_amount === null || row.ocr_amount === undefined
        ? null
        : normalizeAmount(row.ocr_amount) ?? String(row.ocr_amount),
  };
}

export const PAYMENT_SELECT_COLUMNS =
  "id, club_id, batch_id, line_no, name, utr, amount, screenshot_file, screenshot_path, screenshot_hash, ocr_readable, ocr_utr, ocr_amount, ocr_confidence, ocr_note, status, reason, reviewed_by, reviewed_at, created_at, updated_at";

export const PAYMENT_BATCH_SELECT_COLUMNS =
  "id, club_id, event_id, label, sheet_path, uploaded_by, created_at";

/**
 * Storage paths must live inside the club's folder in the private bucket.
 * The database repeats this check and the storage policy enforces it too.
 */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value.trim());
}

export function isIsoDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isSafeClubStoragePath(clubId: string, path: unknown): path is string {
  if (typeof path !== "string") return false;
  const value = path.trim();
  if (!clubId || value.length < 1 || value.length > 500) return false;
  if (!value.startsWith(`${clubId}/`)) return false;
  if (value.includes("..") || value.includes("\\")) return false;
  return /^[A-Za-z0-9/_\-.]+$/.test(value);
}

export function mergePaymentRows<T extends PaymentRow & { screenshotUrl?: string | null }>(
  current: T[],
  updates: PaymentRow[]
): T[] {
  const byId = new Map(updates.map((row) => [row.id, row]));
  return current.map((row) => {
    const update = byId.get(row.id);
    if (!update) return row;
    return { ...row, ...update, screenshotUrl: row.screenshotUrl } as T;
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function safeStorageFileName(name: string, fallback = "file"): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);
  return cleaned || fallback;
}

export function makeStoragePath(
  clubId: string,
  folder: string,
  kind: "sheet" | "screenshot",
  index: number,
  fileName: string
): string {
  const safe = safeStorageFileName(fileName);
  if (kind === "sheet") {
    return `${clubId}/payment-batches/${folder}/sheet/${safe}`;
  }
  return `${clubId}/payment-batches/${folder}/screenshots/${index + 1}-${safe}`;
}

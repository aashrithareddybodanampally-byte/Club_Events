/**
 * Storage path validation shared by the app and mirrored in the database
 * migrations. Paths must stay inside the caller's club folder and may not
 * contain traversal or characters rejected by the storage policies.
 */
export const TASK_FILE_BUCKET = "task-files";
export const MAX_TASK_FILE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_TASK_FILE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
] as const;

const SAFE_STORAGE_PATH_PATTERN = /^[A-Za-z0-9/_\-.]+$/;

function isSafeObjectPath(path: unknown): path is string {
  if (typeof path !== "string") return false;
  const value = path.trim();
  if (value.length < 3 || value.length > 500) return false;
  if (value.includes("..") || value.includes("\\")) return false;
  return SAFE_STORAGE_PATH_PATTERN.test(value);
}

export function isSafeClubStoragePath(clubId: string, path: unknown): path is string {
  if (!clubId || !isSafeObjectPath(path)) return false;
  const value = path.trim();
  if (!value.startsWith(`${clubId}/`)) return false;
  return value.length > clubId.length + 1;
}

export function isSafeTaskStoragePath(
  clubId: string,
  taskId: string,
  path: unknown
): path is string {
  if (!clubId || !taskId || !isSafeObjectPath(path)) return false;
  const parts = path.trim().split("/");
  return (
    parts.length === 3 &&
    parts[0] === clubId &&
    parts[1] === taskId &&
    parts[2].length > 0
  );
}

export function isSafePaymentStoragePath(
  clubId: string,
  path: unknown,
  kind: "sheet" | "screenshots"
): path is string {
  if (!clubId || !isSafeObjectPath(path)) return false;
  const value = path.trim();
  const parts = value.split("/");
  if (parts.length !== 5) return false;
  if (parts[0] !== clubId || parts[1] !== "payment-batches") return false;
  if (!parts[2] || parts[3] !== kind || !parts[4]) return false;
  if (kind === "sheet") {
    return /[.](xlsx|csv)$/i.test(value);
  }
  return /[.](png|jpe?g|webp)$/i.test(value);
}

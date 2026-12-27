import { describe, expect, it } from "vitest";
import {
  isSafeClubStoragePath,
  isSafePaymentStoragePath,
  isSafeTaskStoragePath,
} from "@/lib/storage";

const CLUB_ID = "11111111-1111-1111-1111-111111111111";
const OTHER_CLUB_ID = "22222222-2222-2222-2222-222222222222";
const TASK_ID = "33333333-3333-3333-3333-333333333333";
const OTHER_TASK_ID = "44444444-4444-4444-4444-444444444444";
const FOLDER_ID = "55555555-5555-5555-5555-555555555555";

describe("storage path validation", () => {
  it("accepts paths inside the club folder without traversal", () => {
    expect(isSafeClubStoragePath(CLUB_ID, `${CLUB_ID}/file.png`)).toBe(true);
    expect(isSafeClubStoragePath(CLUB_ID, `${CLUB_ID}/payment-batches/${FOLDER_ID}/sheet/a.xlsx`)).toBe(
      true
    );
    expect(isSafeClubStoragePath(CLUB_ID, `${OTHER_CLUB_ID}/file.png`)).toBe(false);
    expect(isSafeClubStoragePath(CLUB_ID, `${CLUB_ID}/../${OTHER_CLUB_ID}/file.png`)).toBe(false);
    expect(isSafeClubStoragePath(CLUB_ID, `${CLUB_ID}\\file.png`)).toBe(false);
    expect(isSafeClubStoragePath(CLUB_ID, "")).toBe(false);
  });

  it("requires task files to live in the matching club/task folder", () => {
    expect(isSafeTaskStoragePath(CLUB_ID, TASK_ID, `${CLUB_ID}/${TASK_ID}/abc-proof.pdf`)).toBe(
      true
    );
    expect(isSafeTaskStoragePath(CLUB_ID, TASK_ID, `${CLUB_ID}/${OTHER_TASK_ID}/abc-proof.pdf`)).toBe(
      false
    );
    expect(isSafeTaskStoragePath(CLUB_ID, TASK_ID, `${OTHER_CLUB_ID}/${TASK_ID}/abc-proof.pdf`)).toBe(
      false
    );
    expect(isSafeTaskStoragePath(CLUB_ID, TASK_ID, `${CLUB_ID}/${TASK_ID}/nested/file.pdf`)).toBe(
      false
    );
    expect(isSafeTaskStoragePath(CLUB_ID, TASK_ID, `${CLUB_ID}/${TASK_ID}/..%2Ffile.pdf`)).toBe(
      false
    );
  });

  it("requires payment files to live in the club payment-batches folder", () => {
    const sheet = `${CLUB_ID}/payment-batches/${FOLDER_ID}/sheet/claims.xlsx`;
    const screenshot = `${CLUB_ID}/payment-batches/${FOLDER_ID}/screenshots/1-receipt.png`;

    expect(isSafePaymentStoragePath(CLUB_ID, sheet, "sheet")).toBe(true);
    expect(isSafePaymentStoragePath(CLUB_ID, screenshot, "screenshots")).toBe(true);
    expect(isSafePaymentStoragePath(CLUB_ID, sheet, "screenshots")).toBe(false);
    expect(isSafePaymentStoragePath(CLUB_ID, `${CLUB_ID}/something-else/${FOLDER_ID}/sheet/a.csv`, "sheet")).toBe(
      false
    );
    expect(isSafePaymentStoragePath(CLUB_ID, `${CLUB_ID}/payment-batches/${FOLDER_ID}/sheet/a.txt`, "sheet")).toBe(
      false
    );
    expect(isSafePaymentStoragePath(CLUB_ID, `${CLUB_ID}/payment-batches/${FOLDER_ID}/screenshots/1-a.gif`, "screenshots")).toBe(
      false
    );
    expect(isSafePaymentStoragePath(CLUB_ID, `${OTHER_CLUB_ID}/payment-batches/${FOLDER_ID}/sheet/a.csv`, "sheet")).toBe(
      false
    );
    expect(isSafePaymentStoragePath(CLUB_ID, `${CLUB_ID}/payment-batches/${FOLDER_ID}/sheet/../a.csv`, "sheet")).toBe(
      false
    );
  });
});

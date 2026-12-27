import {
  amountsEqual,
  formatAmount,
  normalizeAmount,
  normalizeUtr,
  parseAmountToPaise,
  paiseToAmountString,
} from "@/lib/money";
import { OCR_MIN_CONFIDENCE, type OcrSummary } from "@/lib/ocr";
import type { PaymentStatus } from "@/lib/payments";

export interface MatchClaim {
  id?: string;
  name: string;
  utr: string;
  amount: string;
  screenshotFile?: string;
  screenshotHash: string | null;
  ocr: OcrSummary | null;
}

export interface MatchStatementRow {
  utr: string;
  amount: string;
  date?: string | null;
}

export interface MatchPriorPayment {
  id?: string;
  batchId?: string;
  name: string;
  utr: string;
  screenshotHash: string | null;
}

export interface MatchResult {
  id?: string;
  status: PaymentStatus;
  reason: string;
  statementAmount: string | null;
}

export interface MatchInput {
  claims: MatchClaim[];
  statementRows: MatchStatementRow[];
  priorPayments?: MatchPriorPayment[];
}

interface SeenOwner {
  name: string;
  source: "earlier batch" | "this batch";
}

function canonicalAmount(value: unknown): string | null {
  return normalizeAmount(value);
}

function sourceLabel(source: SeenOwner["source"]): string {
  return source === "earlier batch" ? "in an earlier batch" : "earlier in this batch";
}

export function matchPayments({
  claims,
  statementRows,
  priorPayments = [],
}: MatchInput): MatchResult[] {
  const statementByUtr = new Map<string, MatchStatementRow>();
  for (const row of statementRows) {
    const key = normalizeUtr(row.utr);
    if (key && !statementByUtr.has(key)) {
      statementByUtr.set(key, row);
    }
  }

  const seenUtr = new Map<string, SeenOwner>();
  const seenHash = new Map<string, SeenOwner>();

  for (const prior of priorPayments) {
    const utrKey = normalizeUtr(prior.utr);
    if (utrKey && !seenUtr.has(utrKey)) {
      seenUtr.set(utrKey, { name: prior.name, source: "earlier batch" });
    }
    if (prior.screenshotHash && !seenHash.has(prior.screenshotHash)) {
      seenHash.set(prior.screenshotHash, {
        name: prior.name,
        source: "earlier batch",
      });
    }
  }

  return claims.map((claim) => {
    const utrKey = normalizeUtr(claim.utr);
    const claimAmount = parseAmountToPaise(claim.amount);
    const claimAmountText =
      claimAmount === null ? claim.amount : paiseToAmountString(claimAmount);
    const statementRow = utrKey ? statementByUtr.get(utrKey) ?? null : null;
    const statementAmount = statementRow
      ? canonicalAmount(statementRow.amount)
      : null;

    let status: PaymentStatus;
    let reason: string;

    const utrOwner = utrKey ? seenUtr.get(utrKey) : undefined;
    const hashOwner = claim.screenshotHash
      ? seenHash.get(claim.screenshotHash)
      : undefined;

    if (utrOwner || hashOwner) {
      status = "duplicate";
      const duplicateReasons: string[] = [];
      if (utrOwner) {
        duplicateReasons.push(
          `The UTR ${claim.utr} was already used by ${utrOwner.name} ${sourceLabel(utrOwner.source)}.`
        );
      }
      if (hashOwner) {
        duplicateReasons.push(
          `This screenshot is identical to the one uploaded by ${hashOwner.name} ${sourceLabel(hashOwner.source)}.`
        );
      }
      reason = `Duplicate: ${duplicateReasons.join(" ")}`;
    } else if (!claim.screenshotHash) {
      status = "needs_review";
      reason = claim.screenshotFile
        ? `Screenshot "${claim.screenshotFile}" was not provided, so it could not be OCR-verified.`
        : "No screenshot was listed for this claim.";
    } else if (!claim.ocr) {
      status = "needs_review";
      reason = `Screenshot "${claim.screenshotFile ?? ""}" was uploaded but OCR results are missing.`;
    } else if (
      !claim.ocr.readable ||
      (claim.ocr.confidence !== null &&
        claim.ocr.confidence < OCR_MIN_CONFIDENCE)
    ) {
      status = "needs_review";
      const lowConfidenceNote =
        claim.ocr.confidence !== null &&
        claim.ocr.confidence < OCR_MIN_CONFIDENCE
          ? `Screenshot OCR confidence was too low (${Math.round(claim.ocr.confidence)}%), so the payment needs manual review.`
          : "";
      reason =
        claim.ocr.note ||
        lowConfidenceNote ||
        "Screenshot OCR was unreadable, so the payment needs manual review.";
    } else if (!claim.ocr.utr) {
      status = "needs_review";
      reason = `OCR could not confirm the claimed UTR ${claim.utr} on the screenshot.`;
    } else if (normalizeUtr(claim.ocr.utr) !== utrKey) {
      status = "needs_review";
      reason = `OCR read UTR ${claim.ocr.utr}, which does not match the sheet UTR ${claim.utr}.`;
    } else if (!claim.ocr.amount) {
      status = "needs_review";
      reason = `OCR could not confirm the claimed amount ${formatAmount(claimAmountText)} on the screenshot.`;
    } else if (!amountsEqual(claim.ocr.amount, claimAmountText)) {
      status = "needs_review";
      reason = `OCR read amount ${formatAmount(claim.ocr.amount)}, but the sheet claims ${formatAmount(claimAmountText)}.`;
    } else if (!statementRow) {
      status = "not_found";
      reason = "No matching UTR was found in the bank statement for this event.";
    } else if (!amountsEqual(statementRow.amount, claimAmountText)) {
      status = "amount_mismatch";
      reason = `Claimed ${formatAmount(claimAmountText)}, but the bank statement shows ${formatAmount(statementRow.amount)} for this UTR.`;
    } else {
      status = "verified";
      reason = statementRow.date
        ? `UTR and amount match the bank statement (received ${statementRow.date}).`
        : "UTR and amount match the bank statement.";
    }

    // Record this claim after evaluating it so later repeats are flagged.
    if (utrKey && !seenUtr.has(utrKey)) {
      seenUtr.set(utrKey, { name: claim.name, source: "this batch" });
    }
    if (claim.screenshotHash && !seenHash.has(claim.screenshotHash)) {
      seenHash.set(claim.screenshotHash, { name: claim.name, source: "this batch" });
    }

    return {
      id: claim.id,
      status,
      reason,
      statementAmount,
    };
  });
}

export { formatAmount };

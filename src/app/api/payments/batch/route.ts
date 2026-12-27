import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import { cleanUtr, normalizeAmount } from "@/lib/money";
import {
  isIsoDateString,
  isSafePaymentStoragePath,
  isUuid,
  MAX_CLAIMS_PER_BATCH,
  MAX_STATEMENT_ROWS,
  normalizePaymentRow,
  type RawPaymentRow,
} from "@/lib/payments";
import { canViewPayments } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: NextRequest) {
  try {
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (
      !membership ||
      !membership.active ||
      !canViewPayments(membership, membership.clubId)
    ) {
      return NextResponse.json(
        { error: "Only the chair or treasurer can upload payment batches." },
        { status: 403 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const payload = asRecord(body);
    if (!payload) {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const eventId = readText(payload.eventId ?? payload.event_id);
    const label = readText(payload.label);
    const sheetPath = readText(payload.sheetPath ?? payload.sheet_path);
    const rawClaims = payload.claims;
    const rawStatementRows = payload.statementRows ?? payload.statement_rows;

    if (!isUuid(eventId)) {
      return NextResponse.json({ error: "Choose a valid event." }, { status: 400 });
    }
    if (label.length > 120) {
      return NextResponse.json(
        { error: "Batch label must be 120 characters or fewer." },
        { status: 400 }
      );
    }
    if (!isSafePaymentStoragePath(membership.clubId, sheetPath, "sheet")) {
      return NextResponse.json(
        {
          error:
            "Claims sheet path must be inside your club's payment-batches sheet folder (.xlsx or .csv).",
        },
        { status: 400 }
      );
    }
    if (!Array.isArray(rawClaims) || rawClaims.length === 0) {
      return NextResponse.json(
        { error: "At least one payment claim is required." },
        { status: 400 }
      );
    }
    if (rawClaims.length > MAX_CLAIMS_PER_BATCH) {
      return NextResponse.json(
        { error: `Too many payment claims in one batch (limit ${MAX_CLAIMS_PER_BATCH}).` },
        { status: 400 }
      );
    }
    if (!Array.isArray(rawStatementRows)) {
      return NextResponse.json(
        { error: "Statement rows must be an array." },
        { status: 400 }
      );
    }
    if (rawStatementRows.length === 0) {
      return NextResponse.json(
        { error: "The bank statement CSV must contain at least one valid row." },
        { status: 400 }
      );
    }
    if (rawStatementRows.length > MAX_STATEMENT_ROWS) {
      return NextResponse.json(
        { error: `Too many statement rows in one upload (limit ${MAX_STATEMENT_ROWS}).` },
        { status: 400 }
      );
    }

    const claims = [];
    for (let i = 0; i < rawClaims.length; i += 1) {
      const item = asRecord(rawClaims[i]);
      if (!item) {
        return NextResponse.json(
          { error: `Claim ${i + 1} is not valid.` },
          { status: 400 }
        );
      }

      const name = readText(item.name).slice(0, 120);
      const utr = cleanUtr(item.utr).slice(0, 120);
      const rawAmount = item.amount;
      const amount =
        typeof rawAmount === "string" || typeof rawAmount === "number"
          ? normalizeAmount(rawAmount)
          : null;
      const screenshotFile = readText(item.screenshotFile ?? item.screenshot_file).slice(
        0,
        255
      );

      if (!name) {
        return NextResponse.json(
          { error: `Claim ${i + 1}: name is required.` },
          { status: 400 }
        );
      }
      if (!utr) {
        return NextResponse.json(
          { error: `Claim ${i + 1}: UTR is required.` },
          { status: 400 }
        );
      }
      if (!amount) {
        return NextResponse.json(
          { error: `Claim ${i + 1}: amount is invalid.` },
          { status: 400 }
        );
      }
      if (!screenshotFile) {
        return NextResponse.json(
          { error: `Claim ${i + 1}: screenshot_file is required.` },
          { status: 400 }
        );
      }

      const rawScreenshotPath = item.screenshotPath ?? item.screenshot_path;
      const screenshotPath = readText(rawScreenshotPath);
      const rawHash = readText(item.screenshotHash ?? item.screenshot_hash).toLowerCase();
      const screenshotHash = rawHash || null;

      if (
        screenshotPath &&
        !isSafePaymentStoragePath(membership.clubId, screenshotPath, "screenshots")
      ) {
        return NextResponse.json(
          {
            error: `Claim ${i + 1}: screenshot path must be inside your club's payment-batches screenshots folder.`,
          },
          { status: 400 }
        );
      }
      if (
        screenshotPath &&
        screenshotPath.split("/")[2] !== sheetPath.split("/")[2]
      ) {
        return NextResponse.json(
          {
            error: `Claim ${i + 1}: screenshot must belong to the same payment batch folder as the claims sheet.`,
          },
          { status: 400 }
        );
      }
      if (screenshotHash && !/^[0-9a-f]{64}$/.test(screenshotHash)) {
        return NextResponse.json(
          { error: `Claim ${i + 1}: screenshot hash is invalid.` },
          { status: 400 }
        );
      }
      if (Boolean(screenshotPath) !== Boolean(screenshotHash)) {
        return NextResponse.json(
          { error: `Claim ${i + 1}: screenshot path and hash must be provided together.` },
          { status: 400 }
        );
      }

      const rawOcrReadable = item.ocrReadable ?? item.ocr_readable;
      const ocrReadable = rawOcrReadable === true || rawOcrReadable === "true";
      const ocrUtr = readText(item.ocrUtr ?? item.ocr_utr).slice(0, 120) || null;
      const rawOcrAmount = item.ocrAmount ?? item.ocr_amount;
      let ocrAmount: string | null = null;
      if (rawOcrAmount !== null && rawOcrAmount !== undefined && rawOcrAmount !== "") {
        if (typeof rawOcrAmount !== "string" && typeof rawOcrAmount !== "number") {
          return NextResponse.json(
            { error: `Claim ${i + 1}: OCR amount is invalid.` },
            { status: 400 }
          );
        }
        ocrAmount = normalizeAmount(rawOcrAmount);
        if (!ocrAmount) {
          return NextResponse.json(
            { error: `Claim ${i + 1}: OCR amount is invalid.` },
            { status: 400 }
          );
        }
      }

      const rawConfidence = item.ocrConfidence ?? item.ocr_confidence;
      let ocrConfidence: number | null = null;
      if (
        rawConfidence !== null &&
        rawConfidence !== undefined &&
        rawConfidence !== ""
      ) {
        const value = Number(rawConfidence);
        if (!Number.isFinite(value) || value < 0 || value > 100) {
          return NextResponse.json(
            { error: `Claim ${i + 1}: OCR confidence is invalid.` },
            { status: 400 }
          );
        }
        ocrConfidence = Math.round(value * 100) / 100;
      }

      const ocrNote = readText(item.ocrNote ?? item.ocr_note).slice(0, 500);

      claims.push({
        name,
        utr,
        amount,
        screenshotFile,
        screenshotPath: screenshotPath || null,
        screenshotHash,
        ocrReadable,
        ocrUtr,
        ocrAmount,
        ocrConfidence,
        ocrNote,
      });
    }

    const statementRows = [];
    const seenStatementUtrs = new Set<string>();
    for (let i = 0; i < rawStatementRows.length; i += 1) {
      const item = asRecord(rawStatementRows[i]);
      if (!item) {
        return NextResponse.json(
          { error: `Statement row ${i + 1} is not valid.` },
          { status: 400 }
        );
      }
      const utr = cleanUtr(item.utr).slice(0, 120);
      const rawAmount = item.amount;
      const amount =
        typeof rawAmount === "string" || typeof rawAmount === "number"
          ? normalizeAmount(rawAmount)
          : null;
      const rawDate = readText(item.date);

      if (!utr) {
        return NextResponse.json(
          { error: `Statement row ${i + 1}: UTR is required.` },
          { status: 400 }
        );
      }
      if (!amount) {
        return NextResponse.json(
          { error: `Statement row ${i + 1}: amount is invalid.` },
          { status: 400 }
        );
      }
      if (!isIsoDateString(rawDate)) {
        return NextResponse.json(
          { error: `Statement row ${i + 1}: date is invalid.` },
          { status: 400 }
        );
      }

      const dedupeKey = utr.toUpperCase();
      if (seenStatementUtrs.has(dedupeKey)) continue;
      seenStatementUtrs.add(dedupeKey);
      statementRows.push({ utr, amount, date: rawDate });
    }

    const supabase = await createServerSupabaseClient();

    const { data: eventRow, error: eventError } = await supabase
      .from("events")
      .select("id")
      .eq("id", eventId)
      .eq("club_id", membership.clubId)
      .maybeSingle();

    if (eventError) {
      return NextResponse.json({ error: eventError.message }, { status: 400 });
    }
    if (!eventRow) {
      return NextResponse.json(
        { error: "Event not found in your club." },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc("create_payment_batch", {
      p_event_id: eventId,
      p_label: label,
      p_sheet_path: sheetPath,
      p_claims: claims,
      p_statement_rows: statementRows,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const result = (data ?? {}) as {
      batch?: unknown;
      payments?: RawPaymentRow[];
      statement_row_count?: number;
    };

    if (!result.batch || !Array.isArray(result.payments)) {
      return NextResponse.json(
        { error: "The payment batch could not be created." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        batch: result.batch,
        payments: result.payments.map((row) => normalizePaymentRow(row)),
        statement_row_count: result.statement_row_count ?? statementRows.length,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to upload payment batch.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import { matchPayments, type MatchClaim, type MatchPriorPayment } from "@/lib/match";
import { normalizeAmount } from "@/lib/money";
import {
  isUuid,
  normalizePaymentRow,
  PAYMENT_BATCH_SELECT_COLUMNS,
  PAYMENT_SELECT_COLUMNS,
  type PaymentBatchRow,
  type RawPaymentRow,
} from "@/lib/payments";
import { canViewPayments } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

type SupabaseServer = Awaited<ReturnType<typeof createServerSupabaseClient>>;

interface RawStatementRow {
  utr: string;
  amount: string | number;
  date: string;
}

const PAGE_SIZE = 1000;

async function fetchPaymentsForBatches(
  supabase: SupabaseServer,
  clubId: string,
  batchIds: string[]
): Promise<{ rows: RawPaymentRow[]; error: string | null }> {
  const rows: RawPaymentRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("payments")
      .select(PAYMENT_SELECT_COLUMNS)
      .eq("club_id", clubId)
      .in("batch_id", batchIds)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) return { rows, error: error.message };
    const page = (data ?? []) as unknown as RawPaymentRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return { rows, error: null };
}

async function fetchStatementRows(
  supabase: SupabaseServer,
  clubId: string,
  eventId: string
): Promise<{ rows: RawStatementRow[]; error: string | null }> {
  const rows: RawStatementRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("statement_rows")
      .select("utr, amount, date")
      .eq("club_id", clubId)
      .eq("event_id", eventId)
      .order("created_at", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) return { rows, error: error.message };
    const page = (data ?? []) as unknown as RawStatementRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return { rows, error: null };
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
        { error: "Only the chair or treasurer can run payment matching." },
        { status: 403 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const payload = (body ?? {}) as Record<string, unknown>;
    const rawBatchId = payload.batchId ?? payload.batch_id;
    const batchId = typeof rawBatchId === "string" ? rawBatchId.trim() : "";
    if (!isUuid(batchId)) {
      return NextResponse.json({ error: "Invalid payment batch." }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();

    const { data: batchData, error: batchError } = await supabase
      .from("payment_batches")
      .select(PAYMENT_BATCH_SELECT_COLUMNS)
      .eq("id", batchId)
      .eq("club_id", membership.clubId)
      .maybeSingle();

    if (batchError) {
      return NextResponse.json({ error: batchError.message }, { status: 400 });
    }
    if (!batchData) {
      return NextResponse.json({ error: "Payment batch not found." }, { status: 404 });
    }
    const batch = batchData as PaymentBatchRow;

    const { data: eventBatches, error: batchesError } = await supabase
      .from("payment_batches")
      .select("id")
      .eq("club_id", membership.clubId)
      .eq("event_id", batch.event_id)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });

    if (batchesError) {
      return NextResponse.json({ error: batchesError.message }, { status: 400 });
    }

    const orderedBatchIds = ((eventBatches ?? []) as { id: string }[]).map(
      (row) => row.id
    );
    const currentIndex = orderedBatchIds.indexOf(batch.id);
    const earlierBatchIds =
      currentIndex > 0 ? orderedBatchIds.slice(0, currentIndex) : [];
    const allBatchIds = [batch.id, ...earlierBatchIds];

    const [paymentsResult, statementResult] = await Promise.all([
      fetchPaymentsForBatches(supabase, membership.clubId, allBatchIds),
      fetchStatementRows(supabase, membership.clubId, batch.event_id),
    ]);

    if (paymentsResult.error) {
      return NextResponse.json({ error: paymentsResult.error }, { status: 400 });
    }
    if (statementResult.error) {
      return NextResponse.json({ error: statementResult.error }, { status: 400 });
    }

    const currentRows = paymentsResult.rows
      .filter((row) => row.batch_id === batch.id)
      .map((row) => normalizePaymentRow(row))
      .sort((a, b) => a.line_no - b.line_no);
    const priorRows = paymentsResult.rows
      .filter((row) => row.batch_id !== batch.id)
      .map((row) => normalizePaymentRow(row));

    if (currentRows.length === 0) {
      return NextResponse.json(
        { error: "This payment batch has no claims to match." },
        { status: 400 }
      );
    }

    const claims: MatchClaim[] = currentRows.map((row) => ({
      id: row.id,
      name: row.name,
      utr: row.utr,
      amount: row.amount,
      screenshotFile: row.screenshot_file,
      screenshotHash: row.screenshot_path ? row.screenshot_hash : null,
      ocr: {
        readable: row.ocr_readable,
        utr: row.ocr_utr,
        amount: row.ocr_amount,
        confidence: row.ocr_confidence,
        note: row.ocr_note,
      },
    }));

    const priorPayments: MatchPriorPayment[] = priorRows.map((row) => ({
      id: row.id,
      batchId: row.batch_id,
      name: row.name,
      utr: row.utr,
      screenshotHash: row.screenshot_path ? row.screenshot_hash : null,
    }));

    const statementRows = statementResult.rows
      .map((row) => ({
        utr: row.utr,
        amount: normalizeAmount(row.amount) ?? String(row.amount),
        date: row.date,
      }));

    const results = matchPayments({ claims, statementRows, priorPayments });

    const { data, error } = await supabase.rpc("apply_payment_match", {
      p_batch_id: batch.id,
      p_results: results.map((result) => ({
        id: result.id,
        status: result.status,
        reason: result.reason,
      })),
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const rpcResult = (data ?? {}) as {
      updated_count?: number;
      payments?: RawPaymentRow[];
    };

    return NextResponse.json({
      batch_id: batch.id,
      updated_count: rpcResult.updated_count ?? 0,
      payments: (rpcResult.payments ?? []).map((row) => normalizePaymentRow(row)),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to run payment matching.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

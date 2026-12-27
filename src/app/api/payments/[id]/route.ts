import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import {
  isPaymentStatus,
  isUuid,
  normalizePaymentRow,
  type RawPaymentRow,
} from "@/lib/payments";
import { canViewPayments } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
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
        { error: "Only the chair or treasurer can review payments." },
        { status: 403 }
      );
    }
    if (!isUuid(id)) {
      return NextResponse.json({ error: "Invalid payment." }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const payload = (body ?? {}) as Record<string, unknown>;
    const status = typeof payload.status === "string" ? payload.status.trim() : "";
    const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";

    if (!isPaymentStatus(status)) {
      return NextResponse.json({ error: "Invalid payment status." }, { status: 400 });
    }
    if (reason.length < 1 || reason.length > 1000) {
      return NextResponse.json(
        { error: "A manual review reason is required (up to 1000 characters)." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("review_payment", {
      p_payment_id: id,
      p_status: status,
      p_reason: reason,
    });

    if (error) {
      const message = error.message || "Could not save the manual review.";
      const lower = message.toLowerCase();
      if (lower.includes("not found")) {
        return NextResponse.json({ error: message }, { status: 404 });
      }
      if (
        lower.includes("only the chair") ||
        lower.includes("nobody can review") ||
        lower.includes("permission") ||
        lower.includes("authentication")
      ) {
        return NextResponse.json({ error: message }, { status: 403 });
      }
      return NextResponse.json({ error: message }, { status: 400 });
    }

    if (!data || typeof data !== "object") {
      return NextResponse.json(
        { error: "Could not save the manual review." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      payment: normalizePaymentRow(data as RawPaymentRow),
      reviewerName: user.name,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to review payment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

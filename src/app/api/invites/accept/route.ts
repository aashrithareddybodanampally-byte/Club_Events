import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import { hashInviteToken } from "@/lib/invite-token";
import {
  checkInviteAcceptance,
  type InviteRole,
} from "@/lib/permissions";
import { createAdminSupabaseClient } from "@/lib/supabase-server";

export async function POST(request: NextRequest) {
  try {
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json(
        { error: "Please log in with the invited email before accepting." },
        { status: 401 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const payload = (body ?? {}) as Record<string, unknown>;
    const token = typeof payload.token === "string" ? payload.token.trim() : "";
    if (!token || token.length < 16) {
      return NextResponse.json({ error: "Invalid invite token." }, { status: 400 });
    }

    const tokenHash = hashInviteToken(token);
    const admin = createAdminSupabaseClient();

    const { data: inviteRow, error: lookupError } = await admin
      .from("invites")
      .select("id, club_id, email, portfolio_id, role, position, expires_at, used_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (lookupError) {
      return NextResponse.json({ error: lookupError.message }, { status: 500 });
    }

    if (!inviteRow) {
      return NextResponse.json({ error: "Invite link not found." }, { status: 404 });
    }

    const decision = checkInviteAcceptance({
      invite: {
        id: inviteRow.id,
        clubId: inviteRow.club_id,
        email: inviteRow.email,
        portfolioId: inviteRow.portfolio_id,
        role: inviteRow.role as InviteRole,
        position: inviteRow.position,
        expiresAt: inviteRow.expires_at,
        usedAt: inviteRow.used_at,
      },
      userId: user.id,
      userEmail: user.email,
      existingMembership: membership,
    });

    if (!decision.ok) {
      return NextResponse.json({ error: decision.reason }, { status: 403 });
    }

    const { data: accepted, error: rpcError } = await admin.rpc("accept_club_invite", {
      p_token_hash: tokenHash,
      p_user_id: user.id,
      p_user_email: user.email,
    });

    if (rpcError) {
      return NextResponse.json({ error: rpcError.message }, { status: 409 });
    }

    return NextResponse.json({
      ok: true,
      membership: accepted,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to accept invite.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

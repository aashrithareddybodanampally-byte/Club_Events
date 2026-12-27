import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import { generateInviteToken, hashInviteToken } from "@/lib/invite-token";
import {
  canManageInvites,
  isInviteRole,
  normalizeEmail,
} from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

const ROLE_DEFAULT_POSITION = {
  lead: "Lead",
  treasurer: "Treasurer",
  coordinator: "Coordinator",
} as const;

export async function GET() {
  try {
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!canManageInvites(membership)) {
      return NextResponse.json({ error: "Only the chair can view invites." }, { status: 403 });
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("invites")
      .select("id, club_id, email, portfolio_id, role, position, expires_at, used_at, created_at")
      .eq("club_id", membership!.clubId)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ invites: data ?? [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to load invites.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!canManageInvites(membership)) {
      return NextResponse.json({ error: "Only the chair can create invites." }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const payload = (body ?? {}) as Record<string, unknown>;
    const rawEmail = typeof payload.email === "string" ? payload.email : "";
    const email = normalizeEmail(rawEmail);
    const rawRole = typeof payload.role === "string" ? payload.role : "";
    const rawPortfolioId =
      typeof payload.portfolioId === "string" && payload.portfolioId.trim()
        ? payload.portfolioId.trim()
        : null;
    const rawPosition =
      typeof payload.position === "string" ? payload.position.trim() : "";
    const rawDays = Number(payload.expiresInDays ?? 7);

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    if (!isInviteRole(rawRole)) {
      return NextResponse.json(
        { error: "Role must be lead, treasurer, or coordinator. Use Transfer chair for the chair role." },
        { status: 400 }
      );
    }

    if (rawPosition.length > 100) {
      return NextResponse.json(
        { error: "Position title must be 100 characters or fewer." },
        { status: 400 }
      );
    }

    const expiresInDays = Number.isFinite(rawDays)
      ? Math.min(30, Math.max(1, Math.round(rawDays)))
      : 7;

    const supabase = await createServerSupabaseClient();

    if (rawPortfolioId) {
      const { data: portfolio, error: portError } = await supabase
        .from("portfolios")
        .select("id")
        .eq("id", rawPortfolioId)
        .eq("club_id", membership!.clubId)
        .maybeSingle();

      if (portError || !portfolio) {
        return NextResponse.json(
          { error: "Selected portfolio was not found in your club." },
          { status: 400 }
        );
      }
    }

    const token = generateInviteToken();
    const tokenHash = hashInviteToken(token);
    const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString();
    const position = rawPosition || ROLE_DEFAULT_POSITION[rawRole];

    const { data: invite, error: insertError } = await supabase
      .from("invites")
      .insert({
        club_id: membership!.clubId,
        email,
        portfolio_id: rawPortfolioId,
        role: rawRole,
        position,
        token_hash: tokenHash,
        created_by: user.id,
        expires_at: expiresAt,
      })
      .select("id, club_id, email, portfolio_id, role, position, expires_at, used_at, created_at")
      .single();

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 400 });
    }

    const invitePath = `/invite/${token}`;
    const origin = request.headers.get("origin") || request.nextUrl.origin;

    return NextResponse.json(
      {
        invite,
        invitePath,
        inviteUrl: `${origin}${invitePath}`,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to create invite.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!canManageInvites(membership)) {
      return NextResponse.json({ error: "Only the chair can revoke invites." }, { status: 403 });
    }

    const id = request.nextUrl.searchParams.get("id")?.trim();
    if (!id) {
      return NextResponse.json({ error: "Missing invite id." }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("invites")
      .delete()
      .eq("id", id)
      .eq("club_id", membership!.clubId)
      .is("used_at", null);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to revoke invite.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

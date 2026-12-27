import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import { canCreateEvent } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

export async function POST(request: NextRequest) {
  try {
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!canCreateEvent(membership)) {
      return NextResponse.json(
        { error: "Only the club chair can create events." },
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
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    const rawDate =
      typeof payload.date === "string" && payload.date.trim()
        ? payload.date.trim()
        : null;

    if (name.length < 2 || name.length > 120) {
      return NextResponse.json(
        { error: "Event name must be between 2 and 120 characters." },
        { status: 400 }
      );
    }

    if (rawDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      return NextResponse.json({ error: "Invalid date format (YYYY-MM-DD)." }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("events")
      .insert({
        club_id: membership!.clubId,
        name,
        date: rawDate,
        created_by: user.id,
      })
      .select("id, club_id, name, date, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ event: data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to create event.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import {
  createServerSupabaseClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase-server";

export async function POST() {
  try {
    if (!isSupabaseServerConfigured()) {
      return NextResponse.json({ ok: true });
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to log out.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

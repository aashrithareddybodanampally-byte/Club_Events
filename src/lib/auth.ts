import type { MembershipContext, Role } from "@/lib/permissions";
import {
  createServerSupabaseClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase-server";

export interface SessionClubContext {
  user: {
    id: string;
    email: string;
    name: string;
  } | null;
  membership: MembershipContext | null;
  club: {
    id: string;
    name: string;
  } | null;
}

export function sanitizeNextPath(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  return next;
}

export async function getSessionClubContext(): Promise<SessionClubContext> {
  if (!isSupabaseServerConfigured()) {
    return { user: null, membership: null, club: null };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { user: null, membership: null, club: null };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("name, email")
    .eq("id", user.id)
    .maybeSingle();

  const { data: membershipRow } = await supabase
    .from("memberships")
    .select("club_id, user_id, portfolio_id, role, position, active")
    .eq("user_id", user.id)
    .eq("active", true)
    .maybeSingle();

  let club: { id: string; name: string } | null = null;
  let membership: MembershipContext | null = null;

  if (membershipRow) {
    membership = {
      clubId: membershipRow.club_id,
      userId: membershipRow.user_id,
      portfolioId: membershipRow.portfolio_id,
      role: membershipRow.role as Role,
      position: membershipRow.position,
      active: membershipRow.active,
    };

    const { data: clubRow } = await supabase
      .from("clubs")
      .select("id, name")
      .eq("id", membership.clubId)
      .maybeSingle();

    if (clubRow) {
      club = { id: clubRow.id, name: clubRow.name };
    }
  }

  const email = (profile?.email || user.email || "").toLowerCase();
  const name =
    profile?.name ||
    (typeof user.user_metadata?.name === "string" && user.user_metadata.name.trim()) ||
    email.split("@")[0] ||
    "Member";

  return {
    user: { id: user.id, email, name },
    membership,
    club,
  };
}

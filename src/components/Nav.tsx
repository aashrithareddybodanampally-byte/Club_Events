import NavClient from "@/components/NavClient";
import { getSessionClubContext } from "@/lib/auth";
import { DEFAULT_CLUB_NAME } from "@/lib/branding";

export default async function Nav() {
  const { user, membership, club } = await getSessionClubContext();

  return (
    <NavClient
      clubName={club?.name ?? DEFAULT_CLUB_NAME}
      userEmail={user?.email ?? null}
      role={membership?.role ?? null}
    />
  );
}

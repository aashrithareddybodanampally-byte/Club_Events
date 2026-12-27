import NavClient from "@/components/NavClient";
import { getSessionClubContext } from "@/lib/auth";
import { CLUB_NAME } from "@/lib/mock";

export default async function Nav() {
  const { user, membership, club } = await getSessionClubContext();

  return (
    <NavClient
      clubName={club?.name ?? CLUB_NAME}
      userEmail={user?.email ?? null}
      role={membership?.role ?? null}
    />
  );
}

import { Suspense } from "react";
import LoginForm from "@/components/LoginForm";
import { getSessionClubContext, sanitizeNextPath } from "@/lib/auth";
import { DEFAULT_CLUB_NAME } from "@/lib/branding";

interface LoginPageProps {
  searchParams: Promise<{ next?: string; email?: string }>;
}

async function LoginContent({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next, "/dashboard");
  const initialEmail = typeof params.email === "string" ? params.email : "";
  const { user, membership, club } = await getSessionClubContext();

  return (
    <div className="mx-auto max-w-md space-y-5 py-2 sm:py-6">
      <header className="text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {club?.name ?? DEFAULT_CLUB_NAME}
        </p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
          {user ? "Your account" : "Sign in to your club"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {user
            ? "Manage your session or continue to your workspace."
            : "Use your email and password to sign in or create an account."}
        </p>
      </header>

      <LoginForm
        nextPath={nextPath}
        initialEmail={initialEmail}
        currentUser={
          user
            ? {
                email: user.email,
                role: membership?.role ?? null,
                clubName: club?.name ?? null,
              }
            : null
        }
      />

      {!user && (
        <p className="text-center text-xs text-slate-500">
          New here? After signing up, you can create your club or open an invite link from your chair.
        </p>
      )}
    </div>
  );
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading sign-in...
        </div>
      }
    >
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}

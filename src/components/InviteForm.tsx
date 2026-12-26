"use client";

import { useState, type FormEvent } from "react";
import {
  SAMPLE_CLUB_ID,
  ROLE_LABELS,
  type Invite,
  type Portfolio,
  type Role,
} from "@/lib/mock";

interface InviteFormProps {
  portfolios: Portfolio[];
  onCreate: (invite: Invite) => void;
}

const INVITE_ROLES: Role[] = ["lead", "coordinator", "treasurer", "chair"];

export default function InviteForm({ portfolios, onCreate }: InviteFormProps) {
  const [email, setEmail] = useState("");
  const [portfolioId, setPortfolioId] = useState(portfolios[0]?.id ?? "");
  const [role, setRole] = useState<Role>("coordinator");
  const [position, setPosition] = useState("");

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) return;

    const stamp = Date.now().toString(36);
    onCreate({
      id: `inv-sample-${stamp}`,
      clubId: SAMPLE_CLUB_ID,
      email: cleanEmail,
      portfolioId: role === "chair" ? null : portfolioId || null,
      role,
      position: position.trim() || ROLE_LABELS[role],
      token: `demo-invite-${stamp}`,
      expiresAt: "2027-01-15",
      usedAt: null,
    });

    setEmail("");
    setPosition("");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div>
        <h2 className="text-base font-semibold text-slate-900">Generate invite link</h2>
        <p className="text-xs text-slate-500">
          Creates a sample single-use invite preview. Real tokens arrive in Phase 3a.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="invite-email" className="block text-sm font-medium text-slate-700">
            Member email
          </label>
          <input
            id="invite-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@college.edu"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div>
          <label htmlFor="invite-role" className="block text-sm font-medium text-slate-700">
            Role
          </label>
          <select
            id="invite-role"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {INVITE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="invite-portfolio" className="block text-sm font-medium text-slate-700">
            Portfolio
          </label>
          <select
            id="invite-portfolio"
            value={portfolioId}
            disabled={role === "chair"}
            onChange={(e) => setPortfolioId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {portfolios.map((port) => (
              <option key={port.id} value={port.id}>
                {port.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="invite-position" className="block text-sm font-medium text-slate-700">
            Position title
          </label>
          <input
            id="invite-position"
            type="text"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            placeholder="e.g. Sponsorship Coordinator"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Create sample invite
        </button>
      </div>
    </form>
  );
}

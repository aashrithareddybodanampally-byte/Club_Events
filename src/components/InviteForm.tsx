"use client";

import { useState, type FormEvent } from "react";
import type { AdminPortfolioRecord } from "@/components/PortfolioForm";
import type { InviteRole } from "@/lib/permissions";

export interface AdminInviteRecord {
  id: string;
  club_id: string;
  email: string;
  portfolio_id: string | null;
  role: InviteRole;
  position: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

interface InviteFormProps {
  portfolios: AdminPortfolioRecord[];
  onCreated: (invite: AdminInviteRecord, inviteUrl: string) => void;
}

const INVITE_ROLE_OPTIONS: { value: InviteRole; label: string }[] = [
  { value: "lead", label: "Lead" },
  { value: "coordinator", label: "Coordinator" },
  { value: "treasurer", label: "Treasurer" },
];

export default function InviteForm({ portfolios, onCreated }: InviteFormProps) {
  const [email, setEmail] = useState("");
  const [portfolioId, setPortfolioId] = useState(portfolios[0]?.id ?? "");
  const [role, setRole] = useState<InviteRole>("lead");
  const [position, setPosition] = useState("");
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectivePortfolioId =
    portfolioId && portfolios.some((p) => p.id === portfolioId)
      ? portfolioId
      : portfolios[0]?.id ?? "";

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) return;

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          role,
          portfolioId: role === "treasurer" && !portfolioId ? null : effectivePortfolioId || null,
          position: position.trim(),
          expiresInDays,
        }),
      });

      const data = (await response.json()) as {
        invite?: AdminInviteRecord;
        inviteUrl?: string;
        error?: string;
      };

      if (!response.ok || !data.invite || !data.inviteUrl) {
        setError(data.error || "Could not create invite link.");
        setSubmitting(false);
        return;
      }

      onCreated(data.invite, data.inviteUrl);
      setEmail("");
      setPosition("");
    } catch {
      setError("Network error while creating invite link.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div>
        <h2 className="text-base font-semibold text-slate-900">Create invite link</h2>
        <p className="text-xs text-slate-500">
          Generates a single-use, expiring link bound to the invited email address. Use Transfer chair below to hand off the chair role.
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
            onChange={(e) => setRole(e.target.value as InviteRole)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {INVITE_ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="invite-portfolio" className="block text-sm font-medium text-slate-700">
            Portfolio {role === "treasurer" ? "(optional)" : ""}
          </label>
          <select
            id="invite-portfolio"
            value={portfolioId}
            onChange={(e) => setPortfolioId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            <option value="">No portfolio</option>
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
            maxLength={100}
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            placeholder="e.g. Creative Lead"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div>
          <label htmlFor="invite-expiry" className="block text-sm font-medium text-slate-700">
            Expires in (days)
          </label>
          <input
            id="invite-expiry"
            type="number"
            min={1}
            max={30}
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(Number(e.target.value) || 7)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </p>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {submitting ? "Creating..." : "Generate invite link"}
        </button>
      </div>
    </form>
  );
}

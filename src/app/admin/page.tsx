"use client";

import { useState } from "react";
import InviteForm from "@/components/InviteForm";
import PortfolioForm from "@/components/PortfolioForm";
import {
  INITIAL_INVITES,
  INITIAL_PORTFOLIOS,
  INITIAL_TASKS,
  ROLE_LABELS,
  type Invite,
  type Portfolio,
} from "@/lib/mock";

export default function AdminPage() {
  const [portfolios, setPortfolios] = useState<Portfolio[]>(INITIAL_PORTFOLIOS);
  const [invites, setInvites] = useState<Invite[]>(INITIAL_INVITES);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const handleRenameStart = (portfolio: Portfolio) => {
    setEditingId(portfolio.id);
    setEditName(portfolio.name);
  };

  const handleRenameSave = (id: string) => {
    const clean = editName.trim();
    if (!clean) return;
    setPortfolios((prev) =>
      prev.map((p) => (p.id === id ? { ...p, name: clean } : p))
    );
    setEditingId(null);
    setEditName("");
  };

  const handleRemovePortfolio = (id: string) => {
    setPortfolios((prev) => prev.filter((p) => p.id !== id));
  };

  const handleCopyInvite = async (token: string) => {
    const link = `/invite/${token}`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts; still show feedback.
    }
    setCopiedToken(token);
  };

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Admin · Chair view (sample)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Portfolios and invites
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Create portfolios, name leads, and generate single-use invite links.
          Changes stay in this browser session only until Phase 3a.
        </p>
      </header>

      <PortfolioForm
        onCreate={(portfolio) => setPortfolios((prev) => [...prev, portfolio])}
      />

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Active portfolios ({portfolios.length})
          </h2>
          <span className="text-xs text-slate-500">Sample state</span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {portfolios.map((portfolio) => {
            const taskCount = INITIAL_TASKS.filter(
              (t) => t.portfolioId === portfolio.id
            ).length;
            const isEditing = editingId === portfolio.id;

            return (
              <div
                key={portfolio.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-4"
              >
                <div>
                  {isEditing ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        aria-label="Rename portfolio"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameSave(portfolio.id)}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          {portfolio.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {portfolio.leadName} · {portfolio.leadPosition}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
                        {taskCount} task{taskCount === 1 ? "" : "s"}
                      </span>
                    </div>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleRenameStart(portfolio)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemovePortfolio(portfolio.id)}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <InviteForm
        portfolios={portfolios}
        onCreate={(invite) => setInvites((prev) => [invite, ...prev])}
      />

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Invite links ({invites.length})
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Links shown below are mock previews; accepting invites is built in Phase 3a.
        </p>

        <div className="mt-4 space-y-3">
          {invites.map((invite) => {
            const portfolio = portfolios.find((p) => p.id === invite.portfolioId);
            const used = Boolean(invite.usedAt);
            return (
              <div
                key={invite.id}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {invite.email}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        used
                          ? "border-slate-200 bg-slate-100 text-slate-600"
                          : "border-emerald-200 bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          used ? "bg-slate-400" : "bg-emerald-600"
                        }`}
                        aria-hidden="true"
                      />
                      {used ? "Used" : "Pending"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {ROLE_LABELS[invite.role]} · {invite.position}
                    {portfolio ? ` · ${portfolio.name}` : ""} · Expires {invite.expiresAt}
                  </p>
                  <p className="truncate font-mono text-[11px] text-slate-500">
                    /invite/{invite.token}
                  </p>
                </div>

                {!used && (
                  <button
                    type="button"
                    onClick={() => handleCopyInvite(invite.token)}
                    className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copiedToken === invite.token ? "Link copied" : "Copy link"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

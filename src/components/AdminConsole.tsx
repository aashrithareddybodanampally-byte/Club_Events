"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import InviteForm, { type AdminInviteRecord } from "@/components/InviteForm";
import PortfolioForm, {
  type AdminPortfolioRecord,
} from "@/components/PortfolioForm";
import type { Role } from "@/lib/permissions";
import { createBrowserSupabaseClient } from "@/lib/supabase";

export interface AdminMemberRecord {
  id: string;
  club_id: string;
  user_id: string;
  portfolio_id: string | null;
  role: Role;
  position: string;
  active: boolean;
  name: string;
  email: string;
}

export interface AdminActivityRecord {
  id: string;
  action: string;
  target: string;
  actor_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

interface AdminConsoleProps {
  clubId: string;
  clubName: string;
  currentUserId: string;
  initialNowMs: number;
  initialPortfolios: AdminPortfolioRecord[];
  initialMembers: AdminMemberRecord[];
  initialInvites: AdminInviteRecord[];
  initialActivity: AdminActivityRecord[];
}

const ROLE_LABELS: Record<Role, string> = {
  chair: "Chair",
  lead: "Lead",
  treasurer: "Treasurer",
  coordinator: "Coordinator",
};

const ROLE_BADGE_CLASSES: Record<Role, string> = {
  chair: "border-slate-900 bg-slate-900 text-white",
  lead: "border-indigo-200 bg-indigo-50 text-indigo-700",
  treasurer: "border-emerald-200 bg-emerald-50 text-emerald-700",
  coordinator: "border-slate-200 bg-slate-100 text-slate-700",
};

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatActivitySummary(item: AdminActivityRecord): string {
  const meta = item.metadata ?? {};
  switch (item.action) {
    case "club_created":
      return `Created club "${item.target}"`;
    case "invite_accepted":
      return `${item.target} accepted invite as ${String(meta.role ?? "member")}`;
    case "chair_transferred":
      return `Transferred chair role to ${item.target}`;
    case "member_joined":
      return `${item.target} joined as ${String(meta.role ?? "member")}`;
    case "role_changed":
      return `${item.target}: ${String(meta.from_role ?? "?")} → ${String(meta.to_role ?? "?")}`;
    default:
      return `${item.action} · ${item.target}`;
  }
}

export default function AdminConsole({
  clubId,
  clubName,
  currentUserId,
  initialNowMs,
  initialPortfolios,
  initialMembers,
  initialInvites,
  initialActivity,
}: AdminConsoleProps) {
  const router = useRouter();
  const [portfolios, setPortfolios] = useState(initialPortfolios);
  const [members, setMembers] = useState(initialMembers);
  const [invites, setInvites] = useState(initialInvites);
  const [activity, setActivity] = useState(initialActivity);
  const [nowMs, setNowMs] = useState(initialNowMs);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [newLeadUserId, setNewLeadUserId] = useState("");
  const [newLeadPosition, setNewLeadPosition] = useState("");

  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [latestInviteEmail, setLatestInviteEmail] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [transferTargetId, setTransferTargetId] = useState("");
  const [formerChairRole, setFormerChairRole] = useState<"coordinator" | "treasurer">(
    "coordinator"
  );
  const [transferConfirmed, setTransferConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(
    null
  );

  const eligibleTransferTargets = members.filter(
    (m) => m.active && m.user_id !== currentUserId
  );
  const eligibleLeadCandidates = members.filter(
    (m) => m.active && m.role !== "chair"
  );

  const refreshAdminState = async () => {
    const supabase = createBrowserSupabaseClient();
    const [portRes, memRes, invRes, actRes] = await Promise.all([
      supabase
        .from("portfolios")
        .select("id, club_id, name, created_at")
        .eq("club_id", clubId)
        .order("created_at", { ascending: true }),
      supabase
        .from("memberships")
        .select(
          "id, club_id, user_id, portfolio_id, role, position, active, profiles ( name, email )"
        )
        .eq("club_id", clubId)
        .eq("active", true)
        .order("created_at", { ascending: true }),
      supabase
        .from("invites")
        .select("id, club_id, email, portfolio_id, role, position, expires_at, used_at, created_at")
        .eq("club_id", clubId)
        .order("created_at", { ascending: false }),
      supabase
        .from("activity_log")
        .select("id, action, target, actor_id, metadata, created_at")
        .eq("club_id", clubId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    if (portRes.data) setPortfolios(portRes.data as AdminPortfolioRecord[]);
    if (memRes.data) {
      const normalized: AdminMemberRecord[] = memRes.data.map((row) => {
        const rawProfile = row.profiles as
          | { name: string; email: string }
          | { name: string; email: string }[]
          | null;
        const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
        return {
          id: row.id,
          club_id: row.club_id,
          user_id: row.user_id,
          portfolio_id: row.portfolio_id,
          role: row.role as Role,
          position: row.position,
          active: row.active,
          name: profile?.name || profile?.email || "Member",
          email: profile?.email || "",
        };
      });
      setMembers(normalized);
    }
    if (invRes.data) setInvites(invRes.data as AdminInviteRecord[]);
    if (actRes.data) setActivity(actRes.data as AdminActivityRecord[]);
    setNowMs(Date.now());
  };

  const handleCreatePortfolio = async (name: string): Promise<string | null> => {
    setNotice(null);
    const supabase = createBrowserSupabaseClient();
    const { data, error } = await supabase
      .from("portfolios")
      .insert({ club_id: clubId, name })
      .select("id, club_id, name, created_at")
      .single();

    if (error) return error.message;
    setPortfolios((prev) => [...prev, data as AdminPortfolioRecord]);
    setNotice({ type: "ok", text: `Portfolio "${name}" created.` });
    return null;
  };

  const handleRenameSave = async (id: string) => {
    const clean = editName.trim();
    if (!clean) return;
    setBusy(true);
    setNotice(null);
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase
      .from("portfolios")
      .update({ name: clean })
      .eq("id", id)
      .eq("club_id", clubId);
    setBusy(false);

    if (error) {
      setNotice({ type: "error", text: error.message });
      return;
    }

    setPortfolios((prev) =>
      prev.map((p) => (p.id === id ? { ...p, name: clean } : p))
    );
    setEditingId(null);
    setEditName("");
    setNotice({ type: "ok", text: `Renamed portfolio to "${clean}".` });
  };

  const handleRemovePortfolio = async (portfolio: AdminPortfolioRecord) => {
    setBusy(true);
    setNotice(null);
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase
      .from("portfolios")
      .delete()
      .eq("id", portfolio.id)
      .eq("club_id", clubId);
    setBusy(false);

    if (error) {
      setNotice({ type: "error", text: error.message });
      return;
    }

    await refreshAdminState();
    setNotice({ type: "ok", text: `Removed portfolio "${portfolio.name}".` });
  };

  const handleReplaceLead = async (portfolio: AdminPortfolioRecord) => {
    if (!newLeadUserId) return;
    setBusy(true);
    setNotice(null);
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.rpc("replace_portfolio_lead", {
      p_club_id: clubId,
      p_portfolio_id: portfolio.id,
      p_new_lead_user_id: newLeadUserId,
      p_position: newLeadPosition.trim(),
    });
    setBusy(false);

    if (error) {
      setNotice({ type: "error", text: error.message });
      return;
    }

    setReplacingId(null);
    setNewLeadUserId("");
    setNewLeadPosition("");
    await refreshAdminState();
    setNotice({ type: "ok", text: `Updated lead for ${portfolio.name}.` });
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/invites?id=${encodeURIComponent(inviteId)}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setNotice({ type: "error", text: data.error || "Could not revoke invite." });
        return;
      }
      setInvites((prev) => prev.filter((inv) => inv.id !== inviteId));
      setNotice({ type: "ok", text: "Invite revoked." });
    } catch {
      setNotice({ type: "error", text: "Network error while revoking invite." });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLatestLink = async () => {
    if (!latestInviteUrl) return;
    try {
      await navigator.clipboard.writeText(latestInviteUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleTransferChair = async () => {
    if (!transferTargetId || !transferConfirmed) return;
    setBusy(true);
    setNotice(null);
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.rpc("transfer_chair", {
      p_club_id: clubId,
      p_new_chair_user_id: transferTargetId,
      p_former_chair_role: formerChairRole,
    });
    setBusy(false);

    if (error) {
      setNotice({ type: "error", text: error.message });
      return;
    }

    // Current user is no longer chair; reload server page so access updates immediately.
    router.push("/dashboard");
    router.refresh();
  };

  const memberNameById = new Map(members.map((m) => [m.user_id, m.name]));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Admin · {clubName}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Club setup & permissions
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage portfolios, replace leads, create single-use invite links, and transfer the chair role. Every action is enforced in Postgres row-level security.
        </p>
      </header>

      {notice && (
        <div
          role={notice.type === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            notice.type === "error"
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {notice.text}
        </div>
      )}

      <PortfolioForm onCreate={handleCreatePortfolio} />

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Portfolios ({portfolios.length})
        </h2>

        {portfolios.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No portfolios yet. Add your first portfolio above (e.g. Design, Publicity, Logistics).
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {portfolios.map((portfolio) => {
              const currentLead = members.find(
                (m) => m.portfolio_id === portfolio.id && m.role === "lead"
              );
              const memberCount = members.filter(
                (m) => m.portfolio_id === portfolio.id
              ).length;
              const isEditing = editingId === portfolio.id;
              const isReplacing = replacingId === portfolio.id;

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
                          disabled={busy}
                          onClick={() => handleRenameSave(portfolio.id)}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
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
                            {currentLead
                              ? `${currentLead.name} · ${currentLead.position || "Lead"}`
                              : "No lead assigned yet"}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
                          {memberCount} member{memberCount === 1 ? "" : "s"}
                        </span>
                      </div>
                    )}

                    {isReplacing && (
                      <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <label className="block text-xs font-medium text-slate-700">
                          Select new lead
                        </label>
                        {eligibleLeadCandidates.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            Invite a member first before assigning a lead.
                          </p>
                        ) : (
                          <>
                            <select
                              value={newLeadUserId}
                              onChange={(e) => setNewLeadUserId(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            >
                              <option value="">Choose member...</option>
                              {eligibleLeadCandidates.map((m) => (
                                <option key={m.user_id} value={m.user_id}>
                                  {m.name} ({m.email}) — {ROLE_LABELS[m.role]}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={newLeadPosition}
                              onChange={(e) => setNewLeadPosition(e.target.value)}
                              placeholder={`Position (e.g. ${portfolio.name} Lead)`}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={busy || !newLeadUserId}
                                onClick={() => handleReplaceLead(portfolio)}
                                className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                              >
                                Assign lead
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplacingId(null);
                                  setNewLeadUserId("");
                                  setNewLeadPosition("");
                                }}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {!isEditing && !isReplacing && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(portfolio.id);
                          setEditName(portfolio.name);
                          setReplacingId(null);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplacingId(portfolio.id);
                          setEditingId(null);
                          setNewLeadUserId("");
                          setNewLeadPosition(`${portfolio.name} Lead`);
                        }}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                      >
                        {currentLead ? "Replace lead" : "Assign lead"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemovePortfolio(portfolio)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <InviteForm
        portfolios={portfolios}
        onCreated={(invite, inviteUrl) => {
          setInvites((prev) => [invite, ...prev]);
          setLatestInviteUrl(inviteUrl);
          setLatestInviteEmail(invite.email);
          setCopied(false);
          setNotice({ type: "ok", text: `Invite created for ${invite.email}.` });
        }}
      />

      {latestInviteUrl && (
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-emerald-900">
              Single-use invite link ready for {latestInviteEmail}
            </p>
            <button
              type="button"
              onClick={handleCopyLatestLink}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
            >
              {copied ? "Copied!" : "Copy link"}
            </button>
          </div>
          <p className="break-all rounded-lg border border-emerald-200 bg-white px-3 py-2 font-mono text-xs text-slate-800">
            {latestInviteUrl}
          </p>
          <p className="text-xs text-emerald-800">
            Copy and share this link now. For security, only a hash is stored in the database so the raw link cannot be viewed again after leaving this page.
          </p>
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Invite links ({invites.length})
        </h2>

        {invites.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No invites created yet.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {invites.map((invite) => {
              const portfolio = portfolios.find((p) => p.id === invite.portfolio_id);
              const used = Boolean(invite.used_at);
              const expired = !used && Date.parse(invite.expires_at) <= nowMs;
              const statusLabel = used ? "Used" : expired ? "Expired" : "Pending";
              const statusClasses = used
                ? "border-slate-200 bg-slate-100 text-slate-600"
                : expired
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700";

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
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusClasses}`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {ROLE_LABELS[invite.role]} · {invite.position}
                      {portfolio ? ` · ${portfolio.name}` : ""} · Expires{" "}
                      {formatDate(invite.expires_at)}
                    </p>
                  </div>

                  {!used && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRevokeInvite(invite.id)}
                      className="shrink-0 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Members ({members.length})
        </h2>

        <div className="mt-4 divide-y divide-slate-100">
          {members.map((member) => {
            const portfolio = portfolios.find((p) => p.id === member.portfolio_id);
            return (
              <div
                key={member.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {member.name}
                    {member.user_id === currentUserId ? (
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        (You)
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-slate-600">
                    {member.email} · {member.position || ROLE_LABELS[member.role]}
                    {portfolio ? ` · ${portfolio.name}` : ""}
                  </p>
                </div>
                <span
                  className={`w-fit rounded-full border px-2.5 py-0.5 text-xs font-medium ${ROLE_BADGE_CLASSES[member.role]}`}
                >
                  {ROLE_LABELS[member.role]}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4 sm:p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Transfer chair role
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Hand over chair ownership to another active member. You will immediately lose access to Admin.
          </p>
        </div>

        {eligibleTransferTargets.length === 0 ? (
          <p className="text-sm text-slate-600">
            Invite at least one other member before transferring the chair role.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="transfer-target"
                  className="block text-sm font-medium text-slate-700"
                >
                  New chair
                </label>
                <select
                  id="transfer-target"
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">Choose active member...</option>
                  {eligibleTransferTargets.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.name} ({m.email}) — {ROLE_LABELS[m.role]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="former-chair-role"
                  className="block text-sm font-medium text-slate-700"
                >
                  Your new role
                </label>
                <select
                  id="former-chair-role"
                  value={formerChairRole}
                  onChange={(e) =>
                    setFormerChairRole(e.target.value as "coordinator" | "treasurer")
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="coordinator">Coordinator</option>
                  <option value="treasurer">Treasurer</option>
                </select>
              </div>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={transferConfirmed}
                onChange={(e) => setTransferConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                I understand that transferring the chair role takes effect immediately and will be logged.
              </span>
            </label>

            <button
              type="button"
              disabled={busy || !transferTargetId || !transferConfirmed}
              onClick={handleTransferChair}
              className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-60"
            >
              {busy ? "Transferring..." : "Transfer chair role"}
            </button>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Role-change & club activity log
        </h2>
        {activity.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No activity logged yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {activity.map((item) => {
              const actorName = item.actor_id
                ? memberNameById.get(item.actor_id) ?? "System"
                : "System";
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-1 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <p className="text-slate-800">
                    {formatActivitySummary(item)}
                    <span className="ml-2 text-xs text-slate-500">
                      by {actorName}
                    </span>
                  </p>
                  <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                    {formatDateTime(item.created_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

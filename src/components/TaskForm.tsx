"use client";

import { useState, type FormEvent } from "react";
import type { Role } from "@/lib/permissions";
import type {
  ClubEventRow,
  ClubMemberRow,
  PortfolioRow,
  TaskRow,
} from "@/lib/tasks";

interface TaskFormProps {
  mode?: "create" | "edit";
  actorRole: Role;
  actorPortfolioId: string | null;
  events: ClubEventRow[];
  portfolios: PortfolioRow[];
  members: ClubMemberRow[];
  existingTasks: TaskRow[];
  initialTask?: TaskRow;
  onSaved: (task: TaskRow) => void;
  onCancel?: () => void;
}

export default function TaskForm({
  mode = "create",
  actorRole,
  actorPortfolioId,
  events,
  portfolios,
  members,
  existingTasks,
  initialTask,
  onSaved,
  onCancel,
}: TaskFormProps) {
  const isLead = actorRole === "lead";
  const selectablePortfolios = isLead
    ? portfolios.filter((p) => p.id === actorPortfolioId)
    : portfolios;

  const defaultPortfolioId =
    initialTask?.portfolio_id ??
    (isLead ? actorPortfolioId ?? "" : selectablePortfolios[0]?.id ?? "");

  const [title, setTitle] = useState(initialTask?.title ?? "");
  const [description, setDescription] = useState(initialTask?.description ?? "");
  const [eventId, setEventId] = useState(
    initialTask?.event_id ?? events[0]?.id ?? ""
  );
  const [portfolioId, setPortfolioId] = useState(defaultPortfolioId);
  const [assigneeId, setAssigneeId] = useState(initialTask?.assignee_id ?? "");
  const [due, setDue] = useState(initialTask?.due ?? "");
  const [blockedBy, setBlockedBy] = useState(initialTask?.blocked_by ?? "");
  const [needsChairApproval, setNeedsChairApproval] = useState(
    initialTask?.needs_chair_approval ?? false
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Leads can only assign to active members of their own portfolio.
  const eligibleMembers = members.filter((m) => {
    if (!m.active) return false;
    if (isLead) return m.portfolio_id === portfolioId;
    return true;
  });

  const eligibleBlockers = existingTasks.filter(
    (t) => !initialTask || t.id !== initialTask.id
  );

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    setSubmitting(true);
    setError(null);

    try {
      const endpoint =
        mode === "edit" && initialTask
          ? `/api/tasks/${initialTask.id}`
          : "/api/tasks";
      const method = mode === "edit" ? "PATCH" : "POST";

      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: cleanTitle,
          description: description.trim(),
          eventId,
          portfolioId,
          assigneeId: assigneeId || null,
          due: due || null,
          blockedBy: blockedBy || null,
          needsChairApproval,
        }),
      });

      const data = (await response.json()) as { task?: TaskRow; error?: string };
      if (!response.ok || !data.task) {
        setError(data.error || "Could not save task.");
        setSubmitting(false);
        return;
      }

      onSaved(data.task);
      if (mode === "create") {
        setTitle("");
        setDescription("");
        setAssigneeId("");
        setDue("");
        setBlockedBy("");
        setNeedsChairApproval(false);
      }
    } catch {
      setError("Network error while saving task.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {mode === "edit" ? "Edit task" : "New task"}
          </h2>
          <p className="text-xs text-slate-500">
            {isLead
              ? "As a lead, you can create and assign tasks only inside your own portfolio."
              : "Chair can create, edit, and assign tasks in any portfolio."}
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            Close
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="task-title" className="block text-sm font-medium text-slate-700">
            Task title
          </label>
          <input
            id="task-title"
            type="text"
            required
            minLength={2}
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Print volunteer ID badges"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="task-desc" className="block text-sm font-medium text-slate-700">
            Details
          </label>
          <textarea
            id="task-desc"
            rows={2}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What needs to be delivered?"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div>
          <label htmlFor="task-event" className="block text-sm font-medium text-slate-700">
            Event
          </label>
          <select
            id="task-event"
            required
            value={eventId}
            onChange={(e) => setEventId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="task-portfolio" className="block text-sm font-medium text-slate-700">
            Portfolio
          </label>
          <select
            id="task-portfolio"
            required
            disabled={isLead}
            value={portfolioId}
            onChange={(e) => {
              setPortfolioId(e.target.value);
              if (isLead) setAssigneeId("");
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-600 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {selectablePortfolios.map((port) => (
              <option key={port.id} value={port.id}>
                {port.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="task-assignee" className="block text-sm font-medium text-slate-700">
            Assignee
          </label>
          <select
            id="task-assignee"
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            <option value="">Unassigned</option>
            {eligibleMembers.map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {member.name} ({member.position || member.role})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="task-due" className="block text-sm font-medium text-slate-700">
            Due date
          </label>
          <input
            id="task-due"
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="task-blocked" className="block text-sm font-medium text-slate-700">
            Handoff dependency (optional, enforced in Phase 4a)
          </label>
          <select
            id="task-blocked"
            value={blockedBy}
            onChange={(e) => setBlockedBy(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            <option value="">None</option>
            {eligibleBlockers.map((t) => (
              <option key={t.id} value={t.id}>
                Depends on: {t.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={needsChairApproval}
          onChange={(e) => setNeedsChairApproval(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
        />
        Require chair approval after lead review (enforced in Phase 4a)
      </label>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting || events.length === 0 || selectablePortfolios.length === 0}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {submitting
            ? "Saving..."
            : mode === "edit"
              ? "Save changes"
              : "Create task"}
        </button>
      </div>
    </form>
  );
}

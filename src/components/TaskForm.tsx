"use client";

import { useState, type FormEvent } from "react";
import {
  type ClubEvent,
  type ClubMember,
  type Portfolio,
  type Task,
} from "@/lib/mock";

interface TaskFormProps {
  events: ClubEvent[];
  portfolios: Portfolio[];
  members: ClubMember[];
  existingTasks: Task[];
  onCreate: (task: Task) => void;
  onCancel?: () => void;
}

export default function TaskForm({
  events,
  portfolios,
  members,
  existingTasks,
  onCreate,
  onCancel,
}: TaskFormProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventId, setEventId] = useState(events[0]?.id ?? "");
  const [portfolioId, setPortfolioId] = useState(portfolios[0]?.id ?? "");
  const [assigneeId, setAssigneeId] = useState(members[0]?.id ?? "");
  const [due, setDue] = useState("2027-01-20");
  const [blockedBy, setBlockedBy] = useState("");
  const [needsChairApproval, setNeedsChairApproval] = useState(false);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    const newTask: Task = {
      id: `task-sample-${Date.now()}`,
      eventId,
      portfolioId,
      assigneeId,
      title: cleanTitle,
      description:
        description.trim() || "Added in sample mode. Connect Supabase in Phase 3b to save.",
      due,
      status: "todo",
      needsChairApproval,
      blockedBy: blockedBy || null,
    };

    onCreate(newTask);
    setTitle("");
    setDescription("");
    setBlockedBy("");
    setNeedsChairApproval(false);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">New task</h2>
          <p className="text-xs text-slate-500">
            Sample mode — updates appear only in this session.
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
            value={portfolioId}
            onChange={(e) => setPortfolioId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {portfolios.map((port) => (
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
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name} ({member.position})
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
            Handoff dependency (optional)
          </label>
          <select
            id="task-blocked"
            value={blockedBy}
            onChange={(e) => setBlockedBy(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            <option value="">None — unlocked immediately</option>
            {existingTasks.map((t) => (
              <option key={t.id} value={t.id}>
                Wait for: {t.title}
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
        Require chair approval after lead review
      </label>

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
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Add sample task
        </button>
      </div>
    </form>
  );
}

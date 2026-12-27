"use client";

import Link from "next/link";
import { useState } from "react";
import EventForm from "@/components/EventForm";
import TaskCard from "@/components/TaskCard";
import TaskForm from "@/components/TaskForm";
import type { Role, TaskStatus } from "@/lib/permissions";
import {
  formatShortDate,
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
  type ClubEventRow,
  type ClubMemberRow,
  type PortfolioRow,
  type TaskRow,
} from "@/lib/tasks";

interface TasksWorkspaceProps {
  clubName: string;
  actorRole: Role;
  actorPortfolioId: string | null;
  initialEvents: ClubEventRow[];
  initialPortfolios: PortfolioRow[];
  initialMembers: ClubMemberRow[];
  initialTasks: TaskRow[];
}

export default function TasksWorkspace({
  clubName,
  actorRole,
  actorPortfolioId,
  initialEvents,
  initialPortfolios,
  initialMembers,
  initialTasks,
}: TasksWorkspaceProps) {
  const [events, setEvents] = useState(initialEvents);
  const [tasks, setTasks] = useState(initialTasks);
  const [eventFilter, setEventFilter] = useState<string>("all");
  const [portfolioFilter, setPortfolioFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<TaskStatus | "all">("all");
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [showEventForm, setShowEventForm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const isChair = actorRole === "chair";
  const isLead = actorRole === "lead";
  const canCreateTask = isChair || (isLead && Boolean(actorPortfolioId));

  const filteredTasks = tasks.filter((task) => {
    if (eventFilter !== "all" && task.event_id !== eventFilter) return false;
    if (portfolioFilter !== "all" && task.portfolio_id !== portfolioFilter) return false;
    if (statusFilter !== "all" && task.status !== statusFilter) return false;
    return true;
  });

  const findPortfolio = (id: string) => initialPortfolios.find((p) => p.id === id);
  const findMember = (id: string | null) =>
    id ? initialMembers.find((m) => m.user_id === id) : undefined;
  const findTask = (id: string | null) =>
    id ? tasks.find((t) => t.id === id) : undefined;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Tasks · {clubName}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            All event tasks
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            All active club members can view tasks across portfolios. Cards on phones, status board on desktop.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {isChair && (
            <button
              type="button"
              onClick={() => {
                setShowEventForm((prev) => !prev);
                setShowTaskForm(false);
              }}
              className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {showEventForm ? "Hide event form" : "+ New event"}
            </button>
          )}
          {canCreateTask && (
            <button
              type="button"
              disabled={events.length === 0 || initialPortfolios.length === 0}
              onClick={() => {
                setShowTaskForm((prev) => !prev);
                setShowEventForm(false);
              }}
              className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {showTaskForm ? "Hide task form" : "+ New task"}
            </button>
          )}
        </div>
      </header>

      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}

      {events.length === 0 && !showEventForm && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {isChair ? (
            <p>
              No events yet. Click <span className="font-semibold">+ New event</span> to create your first event before adding tasks.
            </p>
          ) : (
            <p>No events have been created yet. Ask the club chair to create an event.</p>
          )}
        </div>
      )}

      {initialPortfolios.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          No portfolios yet.{" "}
          {isChair ? (
            <Link href="/admin" className="font-semibold underline underline-offset-2">
              Create portfolios in Admin →
            </Link>
          ) : (
            "Ask the club chair to create portfolios."
          )}
        </div>
      )}

      {showEventForm && isChair && (
        <EventForm
          onCreated={(newEvent) => {
            setEvents((prev) => [newEvent, ...prev]);
            setShowEventForm(false);
            setNotice(`Event "${newEvent.name}" created.`);
          }}
          onCancel={() => setShowEventForm(false)}
        />
      )}

      {showTaskForm && canCreateTask && events.length > 0 && initialPortfolios.length > 0 && (
        <TaskForm
          actorRole={actorRole}
          actorPortfolioId={actorPortfolioId}
          events={events}
          portfolios={initialPortfolios}
          members={initialMembers}
          existingTasks={tasks}
          onSaved={(newTask) => {
            setTasks((prev) => [newTask, ...prev]);
            setShowTaskForm(false);
            setNotice(`Task "${newTask.title}" created.`);
          }}
          onCancel={() => setShowTaskForm(false)}
        />
      )}

      {events.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {events.map((ev) => (
            <span
              key={ev.id}
              className="inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-700"
            >
              <span className="font-medium text-slate-900">{ev.name}</span>
              {ev.date ? <span className="ml-1.5 text-slate-500">· {formatShortDate(ev.date)}</span> : null}
            </span>
          ))}
        </div>
      )}

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            aria-label="Filter by event"
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 sm:w-auto"
          >
            <option value="all">All events</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by portfolio"
            value={portfolioFilter}
            onChange={(e) => setPortfolioFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 sm:w-auto"
          >
            <option value="all">All portfolios</option>
            {initialPortfolios.map((portfolio) => (
              <option key={portfolio.id} value={portfolio.id}>
                {portfolio.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TaskStatus | "all")}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 sm:w-auto"
          >
            <option value="all">All statuses</option>
            {TASK_STATUS_ORDER.map((status) => (
              <option key={status} value={status}>
                {TASK_STATUS_META[status].label}
              </option>
            ))}
          </select>
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          Showing {filteredTasks.length} of {tasks.length} tasks
        </p>
      </section>

      {/* Phone & tablet card list */}
      <section aria-label="Task list" className="space-y-3 lg:hidden">
        {filteredTasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            portfolio={findPortfolio(task.portfolio_id)}
            assignee={findMember(task.assignee_id)}
            blockerTask={findTask(task.blocked_by)}
          />
        ))}
        {filteredTasks.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            {tasks.length === 0
              ? "No tasks yet. Once tasks are created, every active club member will see them here."
              : "No tasks match the selected filters."}
          </div>
        )}
      </section>

      {/* Desktop board view */}
      <section
        aria-label="Task board"
        className="hidden lg:grid lg:grid-cols-2 lg:gap-3 xl:grid-cols-3 2xl:grid-cols-6"
      >
        {TASK_STATUS_ORDER.map((status) => {
          const meta = TASK_STATUS_META[status];
          const columnTasks = filteredTasks.filter((t) => t.status === status);
          return (
            <div
              key={status}
              className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-100/70 p-2.5"
            >
              <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                    aria-hidden="true"
                  />
                  {meta.label}
                </span>
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  {columnTasks.length}
                </span>
              </div>

              <div className="space-y-2.5">
                {columnTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    portfolio={findPortfolio(task.portfolio_id)}
                    assignee={findMember(task.assignee_id)}
                    blockerTask={findTask(task.blocked_by)}
                    compact
                  />
                ))}
                {columnTasks.length === 0 && (
                  <p className="rounded-lg border border-dashed border-slate-300 px-3 py-5 text-center text-xs text-slate-400">
                    No tasks
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}

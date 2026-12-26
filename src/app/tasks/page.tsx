"use client";

import { useState } from "react";
import TaskCard from "@/components/TaskCard";
import TaskForm from "@/components/TaskForm";
import {
  INITIAL_EVENTS,
  INITIAL_MEMBERS,
  INITIAL_PORTFOLIOS,
  INITIAL_TASKS,
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
  type Task,
  type TaskStatus,
} from "@/lib/mock";

export default function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>(INITIAL_TASKS);
  const [portfolioFilter, setPortfolioFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<TaskStatus | "all">("all");
  const [showForm, setShowForm] = useState(false);

  const filteredTasks = tasks.filter((task) => {
    if (portfolioFilter !== "all" && task.portfolioId !== portfolioFilter) {
      return false;
    }
    if (statusFilter !== "all" && task.status !== statusFilter) {
      return false;
    }
    return true;
  });

  const findPortfolio = (id: string) => INITIAL_PORTFOLIOS.find((p) => p.id === id);
  const findMember = (id: string) => INITIAL_MEMBERS.find((m) => m.id === id);
  const findTask = (id: string | null) =>
    id ? tasks.find((t) => t.id === id) : undefined;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Tasks · Cross-portfolio view
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            All event tasks
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Cards on phones, status board on desktop. Tap any task for handoff and
            approval details.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((prev) => !prev)}
          className="inline-flex w-fit items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          {showForm ? "Hide form" : "+ New task"}
        </button>
      </header>

      {showForm && (
        <TaskForm
          events={INITIAL_EVENTS}
          portfolios={INITIAL_PORTFOLIOS}
          members={INITIAL_MEMBERS}
          existingTasks={tasks}
          onCreate={(newTask) => {
            setTasks((prev) => [newTask, ...prev]);
            setShowForm(false);
          }}
          onCancel={() => setShowForm(false)}
        />
      )}

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            aria-label="Filter by portfolio"
            value={portfolioFilter}
            onChange={(e) => setPortfolioFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 sm:w-auto"
          >
            <option value="all">All portfolios</option>
            {INITIAL_PORTFOLIOS.map((portfolio) => (
              <option key={portfolio.id} value={portfolio.id}>
                {portfolio.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as TaskStatus | "all")
            }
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
            portfolio={findPortfolio(task.portfolioId)}
            assignee={findMember(task.assigneeId)}
            blockerTask={findTask(task.blockedBy)}
          />
        ))}
        {filteredTasks.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            No tasks match the selected filters.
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
                    portfolio={findPortfolio(task.portfolioId)}
                    assignee={findMember(task.assigneeId)}
                    blockerTask={findTask(task.blockedBy)}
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

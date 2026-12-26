import Link from "next/link";
import { Suspense } from "react";
import {
  getTaskById,
  INITIAL_TASK_UPDATES,
  INITIAL_TASKS,
} from "@/lib/mock";
import TaskDetailClient from "./TaskDetailClient";

export function generateStaticParams() {
  return INITIAL_TASKS.map((task) => ({ id: task.id }));
}

async function TaskDetailLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const task = getTaskById(id);

  if (!task) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-xl font-semibold text-slate-900">Task not found</h1>
        <p className="mt-2 text-sm text-slate-600">
          This sample task ID does not exist in <code className="font-mono">src/lib/mock.ts</code>.
        </p>
        <Link
          href="/tasks"
          className="mt-4 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Back to tasks
        </Link>
      </div>
    );
  }

  const updates = INITIAL_TASK_UPDATES.filter((u) => u.taskId === task.id);
  return <TaskDetailClient initialTask={task} initialUpdates={updates} />;
}

export default function TaskDetailPage({
  params,
}: PageProps<"/tasks/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
          Loading task...
        </div>
      }
    >
      <TaskDetailLoader params={params} />
    </Suspense>
  );
}

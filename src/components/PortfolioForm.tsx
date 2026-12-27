"use client";

import { useState, type FormEvent } from "react";

export interface AdminPortfolioRecord {
  id: string;
  club_id: string;
  name: string;
  created_at: string;
}

interface PortfolioFormProps {
  onCreate: (name: string) => Promise<string | null>;
}

export default function PortfolioForm({ onCreate }: PortfolioFormProps) {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;

    setSubmitting(true);
    setError(null);

    const errMessage = await onCreate(cleanName);
    setSubmitting(false);

    if (errMessage) {
      setError(errMessage);
      return;
    }

    setName("");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div>
        <h2 className="text-base font-semibold text-slate-900">Create portfolio</h2>
        <p className="text-xs text-slate-500">
          Add a team area. Assign or replace its lead from the portfolio list below or via an invite link.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor="portfolio-name" className="block text-sm font-medium text-slate-700">
            Portfolio name
          </label>
          <input
            id="portfolio-name"
            type="text"
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Hospitality"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="shrink-0 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {submitting ? "Adding..." : "Add portfolio"}
        </button>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </p>
      )}
    </form>
  );
}

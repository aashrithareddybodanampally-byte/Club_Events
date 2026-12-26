"use client";

import { useState, type FormEvent } from "react";
import { SAMPLE_CLUB_ID, type Portfolio } from "@/lib/mock";

interface PortfolioFormProps {
  onCreate: (portfolio: Portfolio) => void;
}

export default function PortfolioForm({ onCreate }: PortfolioFormProps) {
  const [name, setName] = useState("");
  const [leadName, setLeadName] = useState("");
  const [leadPosition, setLeadPosition] = useState("");

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;

    onCreate({
      id: `port-sample-${Date.now()}`,
      clubId: SAMPLE_CLUB_ID,
      name: cleanName,
      leadName: leadName.trim() || "Vacant",
      leadPosition: leadPosition.trim() || `${cleanName} Lead`,
    });

    setName("");
    setLeadName("");
    setLeadPosition("");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div>
        <h2 className="text-base font-semibold text-slate-900">Create portfolio</h2>
        <p className="text-xs text-slate-500">
          Add a team area and name its lead (sample state only).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="portfolio-name" className="block text-sm font-medium text-slate-700">
            Portfolio name
          </label>
          <input
            id="portfolio-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Hospitality"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div>
          <label htmlFor="portfolio-lead" className="block text-sm font-medium text-slate-700">
            Lead name
          </label>
          <input
            id="portfolio-lead"
            type="text"
            value={leadName}
            onChange={(e) => setLeadName(e.target.value)}
            placeholder="e.g. Nisha Kapoor"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div>
          <label htmlFor="portfolio-position" className="block text-sm font-medium text-slate-700">
            Position title
          </label>
          <input
            id="portfolio-position"
            type="text"
            value={leadPosition}
            onChange={(e) => setLeadPosition(e.target.value)}
            placeholder="e.g. Hospitality Lead"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Add portfolio
        </button>
      </div>
    </form>
  );
}

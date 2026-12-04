"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Search } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { apiFetch } from "@/lib/api";

export default function KnowledgeLibraryPage() {
  const [q, setQ] = useState("");
  const query = useQuery({
    queryKey: ["knowledge-library", q],
    queryFn: () =>
      apiFetch<{
        articles: Array<{ slug: string; title: string; category: string; summary: string; body: string }>;
      }>(`/api/v1/knowledge${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  });

  return (
    <AppShell>
      <div className="space-y-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Space Knowledge Library</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Concise scientific references covering orbital mechanics, SGP4, OMM/TLE formats, coordinate frames, and debris limitations.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-secondary)]" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter topics..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] pl-9 pr-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {(query.data?.articles || []).map((art) => (
            <article key={art.slug} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-mono text-[var(--cyan)]">
                <span>{art.category}</span>
                <BookOpen className="h-3.5 w-3.5" />
              </div>
              <h2 className="font-display text-lg font-bold">{art.title}</h2>
              <p className="text-xs font-medium text-[var(--text-secondary)]">{art.summary}</p>
              <p className="text-xs leading-relaxed text-[var(--text-primary)]/90 pt-1">{art.body}</p>
            </article>
          ))}
        </div>
      </div>
    </AppShell>
  );
}

"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { Sparkles, Send, Info } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { apiFetch } from "@/lib/api";

const SUGGESTED_QUESTIONS = [
  "What is SGP4 and what coordinate frame does it output?",
  "Why does orbital speed decrease with altitude in a circular orbit?",
  "Why does a close-approach distance not establish collision probability?",
  "Explain the selected object's orbital characteristics and limitations.",
];

function AssistantContent() {
  const searchParams = useSearchParams();
  const initialNorad = searchParams.get("norad") || "";
  const initialQuestion = searchParams.get("q") || "";
  const [question, setQuestion] = useState(initialQuestion);
  const [noradId, setNoradId] = useState(initialNorad);
  const autoAskedRef = useRef<string | null>(null);
  const [history, setHistory] = useState<
    Array<{
      question: string;
      answer: string;
      mode: string;
      warning: string | null;
      sources: Array<{ title: string; category: string }>;
    }>
  >([]);

  const chatMutation = useMutation({
    mutationFn: (qText: string) =>
      apiFetch<{
        answer: string;
        mode: string;
        warning: string | null;
        sources: Array<{ title: string; category: string }>;
      }>("/api/v1/assistant/chat", {
        method: "POST",
        body: JSON.stringify({
          question: qText,
          norad_cat_id: noradId ? Number(noradId) : null,
        }),
      }),
    onSuccess: (data, variables) => {
      setHistory((prev) => [
        ...prev,
        {
          question: variables,
          answer: data.answer,
          mode: data.mode,
          warning: data.warning,
          sources: data.sources,
        },
      ]);
      setQuestion("");
    },
  });

  useEffect(() => {
    const qParam = searchParams.get("q")?.trim() || "";
    const nParam = searchParams.get("norad")?.trim() || "";
    if (nParam) setNoradId(nParam);
    if (qParam) {
      setQuestion(qParam);
      const dedupeKey = `${nParam}::${qParam}`;
      if (autoAskedRef.current !== dedupeKey && qParam.length >= 2) {
        autoAskedRef.current = dedupeKey;
        chatMutation.mutate(qParam);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    chatMutation.mutate(question.trim());
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--violet)]">
          <Sparkles className="h-3.5 w-3.5" /> OPTIONAL GROUNDED ASSISTANT
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold">ORBIT Space Intelligence Assistant</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Explains orbital mechanics, computed object telemetry, and dataset limitations using deterministic backend context (and optional Groq LLM when configured).
        </p>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <Info className="h-4 w-4 text-[var(--cyan)]" />
          <span>Never generates synthetic coordinates, velocities, or collision probabilities.</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-[var(--text-secondary)]">Object Context (NORAD):</label>
          <input
            type="number"
            value={noradId}
            onChange={(e) => setNoradId(e.target.value)}
            placeholder="Optional (e.g. 25544)"
            className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs font-mono w-36"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {SUGGESTED_QUESTIONS.map((sq) => (
          <button
            key={sq}
            type="button"
            onClick={() => chatMutation.mutate(sq)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-left hover:border-[var(--primary)] transition-colors"
          >
            {sq}
          </button>
        ))}
      </div>

      <div className="space-y-4">
        {history.map((item, idx) => (
          <div key={idx} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="font-semibold text-sm text-[var(--cyan)]">Q: {item.question}</div>
            {item.warning && (
              <div className="rounded border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                {item.warning}
              </div>
            )}
            <div className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-primary)]">
              {item.answer}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)] text-[11px] font-mono text-[var(--text-secondary)]">
              <span>Mode: {item.mode}</span>
              <span>·</span>
              <span>Sources: {item.sources.map((s) => s.title).join(" | ")}</span>
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about SGP4, orbital regimes, catalog counts, or close approaches..."
          className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm focus:outline-none focus:border-[var(--primary)]"
        />
        <button
          type="submit"
          disabled={chatMutation.isPending}
          className="orbit-mint-pill inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          <span>{chatMutation.isPending ? "Thinking..." : "Ask"}</span>
        </button>
      </form>
    </div>
  );
}

export default function AssistantPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="p-8 text-sm font-mono">Loading assistant...</div>}>
        <AssistantContent />
      </Suspense>
    </AppShell>
  );
}

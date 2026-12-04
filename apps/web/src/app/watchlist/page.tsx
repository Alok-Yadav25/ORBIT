"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Trash2, Plus, Globe2 } from "lucide-react";
import { AppShell } from "@/components/workspace/AppShell";
import { apiFetch } from "@/lib/api";
import { useOrbitStore } from "@/stores/orbitStore";

export default function WatchlistPage() {
  const qc = useQueryClient();
  const [newNoradId, setNewNoradId] = useState("");
  const [notes, setNotes] = useState("");
  const setSelectedNoradId = useOrbitStore((s) => s.setSelectedNoradId);

  const listQuery = useQuery({
    queryKey: ["watchlist"],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: number;
          norad_cat_id: number;
          object_name: string;
          classification: string;
          regime: string | null;
          inclination_deg: number | null;
          perigee_km: number | null;
          apogee_km: number | null;
          notes: string | null;
        }>;
      }>("/api/v1/watchlists"),
  });

  const addMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/watchlists", {
        method: "POST",
        body: JSON.stringify({ norad_cat_id: Number(newNoradId), notes: notes || undefined }),
      }),
    onSuccess: () => {
      setNewNoradId("");
      setNotes("");
      void qc.invalidateQueries({ queryKey: ["watchlist"] });
    },
  });

  const delMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/v1/watchlists/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["watchlist"] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Saved Object Watchlist</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Track specific spacecraft, stations, or debris fragments in your local research watchlist.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (Number(newNoradId) > 0) addMutation.mutate();
          }}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap gap-3 items-end"
        >
          <div>
            <label className="text-xs text-[var(--text-secondary)]">NORAD Catalog ID</label>
            <input
              type="number"
              required
              value={newNoradId}
              onChange={(e) => setNewNoradId(e.target.value)}
              placeholder="e.g. 25544"
              className="mt-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs font-mono w-40"
            />
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="text-xs text-[var(--text-secondary)]">Research Note (Optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. ISS primary orbit monitoring"
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            className="orbit-mint-pill inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs"
          >
            <Plus className="h-3.5 w-3.5" /> Add Object
          </button>
        </form>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(listQuery.data?.items || []).length === 0 ? (
            <div className="col-span-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
              <Bookmark className="h-6 w-6 mx-auto mb-2 opacity-50" />
              Your watchlist is empty. Save objects from the Catalog or 3D Explorer.
            </div>
          ) : (
            (listQuery.data?.items || []).map((item) => (
              <div key={item.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs text-[var(--cyan)]">#{item.norad_cat_id}</div>
                    <Link href={`/objects/${item.norad_cat_id}`} className="font-semibold text-sm hover:text-[var(--primary)]">
                      {item.object_name}
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={() => delMutation.mutate(item.norad_cat_id)}
                    className="text-[var(--text-secondary)] hover:text-rose-400"
                    aria-label="Remove from watchlist"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="text-xs font-mono text-[var(--text-secondary)]">
                  {item.classification} · {item.regime || "—"} · {item.perigee_km ?? "—"}×{item.apogee_km ?? "—"} km
                </div>
                {item.notes && <p className="text-xs text-[var(--text-secondary)]">{item.notes}</p>}
                <div className="pt-1">
                  <Link
                    href={`/explore?norad=${item.norad_cat_id}`}
                    onClick={() => setSelectedNoradId(item.norad_cat_id)}
                    className="inline-flex items-center gap-1 text-xs text-[var(--primary)] hover:underline"
                  >
                    <Globe2 className="h-3.5 w-3.5" /> Focus on Globe
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}

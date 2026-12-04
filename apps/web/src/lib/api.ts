import type { CompactOMMElement } from "@orbit/contracts";
import { loadCatalogOfflineSnapshot, saveCatalogOfflineSnapshot } from "./offlineDb";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export class ApiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiUnavailableError";
  }
}

let workspaceToken: string | undefined;

function getWorkspaceToken(): string | undefined {
  if (typeof window === "undefined") return undefined;
  if (workspaceToken) return workspaceToken;
  try {
    const stored = localStorage.getItem("orbit-workspace-token");
    if (stored && /^[a-f0-9]{32,64}$/i.test(stored)) workspaceToken = stored;
  } catch {
    // Private browsing can disable storage; retain a token for this tab.
  }
  if (!workspaceToken) {
    workspaceToken = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    try { localStorage.setItem("orbit-workspace-token", workspaceToken); } catch { /* Tab-only workspace. */ }
  }
  return workspaceToken;
}

export async function parseApiErrorResponse(res: Response, fallback?: string): Promise<string> {
  const defaultMsg = fallback || `API error ${res.status}`;
  try {
    const text = await res.text();
    if (!text.trim()) return defaultMsg;
    try {
      const body = JSON.parse(text) as { detail?: unknown; message?: unknown };
      if (typeof body.detail === "string" && body.detail.trim()) return body.detail;
      if (typeof body.message === "string" && body.message.trim()) return body.message;
      if (Array.isArray(body.detail)) {
        return body.detail.map((issue: { loc?: unknown[]; msg?: string }) =>
          `${issue.loc?.slice(1).join(".") || "Request"}: ${issue.msg || "Invalid value"}`,
        ).join("; ").slice(0, 500);
      }
    } catch {
      // Fall through to plain-text / truncated non-JSON proxy response
    }
    return text.trim().slice(0, 220) || defaultMsg;
  } catch {
    return defaultMsg;
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = path.startsWith("http") ? path : `${API_BASE_URL}${path}`;
  try {
    const headers = new Headers(init?.headers);
    if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (url.startsWith(`${API_BASE_URL}/api/v1/settings`) || url.startsWith(`${API_BASE_URL}/api/v1/watchlists`)) {
      const token = getWorkspaceToken();
      if (token) headers.set("X-ORBIT-Workspace-Token", token);
    }
    const timeout = AbortSignal.timeout(60_000);
    const res = await fetch(url, {
      ...init,
      headers,
      signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    });
    if (!res.ok) {
      if ([502, 503, 504].includes(res.status)) {
        throw new ApiUnavailableError("ORBIT backend is starting or temporarily unavailable.");
      }
      throw new Error(await parseApiErrorResponse(res));
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof TypeError || (err instanceof Error && (err.name === "TimeoutError" || /fetch|network/i.test(err.message)))) {
      throw new ApiUnavailableError("ORBIT backend is currently unreachable.");
    }
    throw err;
  }
}

export interface CatalogResponse {
  available: boolean;
  offlineFallback?: boolean;
  snapshot: {
    id: number | null;
    label: string;
    source_key: string;
    is_fixture: boolean;
    retrieved_at: string;
  } | null;
  total: number;
  items: CompactOMMElement[];
}

export async function fetchCatalogWithOfflineFallback(params: {
  limit?: number;
  offset?: number;
  q?: string;
  classification?: string;
  regime?: string;
  group?: string;
  snapshotId?: number | null;
  cacheForOffline?: boolean;
}): Promise<CatalogResponse> {
  const sp = new URLSearchParams();
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.offset) sp.set("offset", String(params.offset));
  if (params.q) sp.set("q", params.q);
  if (params.classification) sp.set("classification", params.classification);
  if (params.regime) sp.set("regime", params.regime);
  if (params.group) sp.set("group", params.group);
  if (params.snapshotId) sp.set("snapshot_id", String(params.snapshotId));

  try {
    const data = await apiFetch<CatalogResponse>(`/api/v1/catalog?${sp.toString()}`);
    if (params.cacheForOffline && !params.offset && !params.q && !params.classification && !params.regime && !params.group && data.available && data.items.length > 0 && data.snapshot) {
      void saveCatalogOfflineSnapshot(data.items, {
        snapshotId: data.snapshot.id,
        snapshotLabel: data.snapshot.label,
        sourceKey: data.snapshot.source_key,
        isFixture: data.snapshot.is_fixture,
        retrievedAtUtc: data.snapshot.retrieved_at,
        totalObjects: data.total,
      });
    }
    return data;
  } catch (err) {
    if (err instanceof ApiUnavailableError) {
      const cached = await loadCatalogOfflineSnapshot();
      if (cached.items.length > 0 && cached.meta && (!params.snapshotId || params.snapshotId === cached.meta.snapshotId)) {
        let filtered = cached.items;
        if (params.q) {
          const term = params.q.toLowerCase();
          filtered = filtered.filter(
            (i) =>
              i.objectName.toLowerCase().includes(term) ||
              String(i.noradCatId).includes(term) ||
              (i.objectId || "").toLowerCase().includes(term),
          );
        }
        if (params.classification) {
          const set = new Set(params.classification.split(","));
          filtered = filtered.filter((i) => set.has(i.classification));
        }
        if (params.regime) {
          const set = new Set(params.regime.split(","));
          filtered = filtered.filter((i) => set.has(i.regime));
        }
        if (params.group) {
          filtered = filtered.filter((i) => i.catalogGroup === params.group);
        }
        return {
          available: true,
          offlineFallback: true,
          snapshot: {
            id: cached.meta.snapshotId,
            label: cached.meta.isTruncated
              ? `${cached.meta.snapshotLabel} (Offline Cache: ${cached.items.length.toLocaleString()} / ${cached.meta.totalObjects.toLocaleString()} objects)`
              : `${cached.meta.snapshotLabel} (Offline IndexedDB Cache)`,
            source_key: cached.meta.sourceKey,
            is_fixture: cached.meta.isFixture,
            retrieved_at: cached.meta.retrievedAtUtc,
          },
          total: filtered.length,
          items: filtered.slice(params.offset || 0, (params.offset || 0) + (params.limit || 2000)),
        };
      }
    }
    throw err;
  }
}

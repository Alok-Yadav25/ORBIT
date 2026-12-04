import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch, ApiUnavailableError, fetchCatalogWithOfflineFallback } from "@/lib/api";
import { loadCatalogOfflineSnapshot, saveCatalogOfflineSnapshot } from "@/lib/offlineDb";

vi.mock("@/lib/offlineDb", () => ({
  loadCatalogOfflineSnapshot: vi.fn(),
  saveCatalogOfflineSnapshot: vi.fn(),
}));

const cached = {
  items: [{ noradCatId: 25544, objectName: "ISS", classification: "SPACE_STATION", regime: "LEO", catalogGroup: "stations" }],
  meta: { snapshotId: 7, snapshotLabel: "Verified", sourceKey: "fixture", isFixture: true, retrievedAtUtc: "2026-11-30T00:00:00Z", totalObjects: 1 },
};

describe("API resilience and workspace isolation", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    vi.mocked(loadCatalogOfflineSnapshot).mockResolvedValue(cached as never);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it("uses cached data for backend cold-start 503 responses", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("Starting", { status: 503 }));
    const data = await fetchCatalogWithOfflineFallback({});
    expect(data.offlineFallback).toBe(true);
    expect(data.items[0].noradCatId).toBe(25544);
  });

  it("does not substitute a different historical snapshot from offline storage", async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(fetchCatalogWithOfflineFallback({ snapshotId: 99 })).rejects.toBeInstanceOf(ApiUnavailableError);
  });

  it("preserves Headers instances and sends a stable workspace token", async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response("{}"));
    await apiFetch("/api/v1/settings", { headers: new Headers({ "X-Custom": "value" }) });
    await apiFetch("/api/v1/watchlists");
    const first = new Headers(vi.mocked(fetch).mock.calls[0][1]?.headers);
    const second = new Headers(vi.mocked(fetch).mock.calls[1][1]?.headers);
    expect(first.get("X-Custom")).toBe("value");
    expect(first.get("X-ORBIT-Workspace-Token")).toMatch(/^[a-f0-9]{64}$/);
    expect(second.get("X-ORBIT-Workspace-Token")).toBe(first.get("X-ORBIT-Workspace-Token"));
    expect(first.has("Content-Type")).toBe(false);
  });

  it("does not replace the offline catalog with a filtered page", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ available: true, items: cached.items, snapshot: { id: 7 }, total: 1 })));
    await fetchCatalogWithOfflineFallback({ q: "ISS", cacheForOffline: true });
    expect(saveCatalogOfflineSnapshot).not.toHaveBeenCalled();
  });
});

import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("keeps object indexes stable after a failed record and identifies the catalog generation", async () => {
  const workerSelf = { onmessage: null as ((event: MessageEvent) => void) | null, postMessage: vi.fn() };
  vi.stubGlobal("self", workerSelf);
  await import("@/workers/propagation.worker");
  const valid = {
    noradCatId: 25544, objectName: "ISS", epoch: "2026-11-30T02:29:40.434144Z",
    meanMotion: 15.49657432, eccentricity: 0.00074348, inclinationDeg: 51.6306,
    raOfAscNodeDeg: 198.9932, argOfPericenterDeg: 79.6878, meanAnomalyDeg: 280.4949,
  };
  workerSelf.onmessage!({ data: { type: "INIT", generation: 8, items: [{ noradCatId: 1 }, valid] } } as MessageEvent);
  expect(workerSelf.postMessage.mock.calls[0][0]).toMatchObject({ type: "READY", count: 2, failed: 1, generation: 8 });
  workerSelf.onmessage!({ data: { type: "PROPAGATE", timestampMs: Date.parse("2026-11-30T12:00:00Z") } } as MessageEvent);
  const result = workerSelf.postMessage.mock.calls[1][0];
  expect(result.generation).toBe(8);
  const positions = new Float64Array(result.buffer);
  expect(positions).toHaveLength(16);
  expect(positions[7]).toBe(0);
  expect(positions[15]).toBe(1);
  expect(positions[13]).toBeGreaterThan(300);
});

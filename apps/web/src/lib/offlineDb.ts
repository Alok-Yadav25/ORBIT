import Dexie, { type Table } from "dexie";
import type { CompactOMMElement } from "@orbit/contracts";

export interface CachedCatalogMeta {
  key: string;
  snapshotId: number | null;
  snapshotLabel: string;
  sourceKey: string;
  isFixture: boolean;
  retrievedAtUtc: string;
  savedAtUtc: string;
  totalObjects: number;
  cachedObjects?: number;
  isTruncated?: boolean;
}

class OrbitOfflineDatabase extends Dexie {
  catalogObjects!: Table<CompactOMMElement, number>;
  catalogMeta!: Table<CachedCatalogMeta, string>;

  constructor() {
    super("orbit_offline_db");
    this.version(1).stores({
      catalogObjects: "noradCatId, classification, regime, catalogGroup, objectName",
      catalogMeta: "key",
    });
  }
}

export const offlineDb = typeof window !== "undefined" ? new OrbitOfflineDatabase() : null;

export async function saveCatalogOfflineSnapshot(
  items: CompactOMMElement[],
  meta: Omit<CachedCatalogMeta, "key" | "savedAtUtc">,
): Promise<void> {
  if (!offlineDb || items.length === 0) return;
  try {
    // Bound IndexedDB footprint to 25,000 objects max for browser memory health while flagging truncation explicitly
    const bounded = items.slice(0, 25000);
    await offlineDb.transaction("rw", offlineDb.catalogObjects, offlineDb.catalogMeta, async () => {
      await offlineDb.catalogObjects.clear();
      await offlineDb.catalogObjects.bulkPut(bounded);
      await offlineDb.catalogMeta.put({
        ...meta,
        key: "active_catalog",
        savedAtUtc: new Date().toISOString(),
        cachedObjects: bounded.length,
        isTruncated: meta.totalObjects > bounded.length,
      });
    });
  } catch (err) {
    console.warn("[offlineDb] Unable to cache catalog snapshot:", err);
  }
}

export async function loadCatalogOfflineSnapshot(): Promise<{
  items: CompactOMMElement[];
  meta: CachedCatalogMeta | null;
}> {
  if (!offlineDb) return { items: [], meta: null };
  try {
    const [items, meta] = await Promise.all([
      offlineDb.catalogObjects.toArray(),
      offlineDb.catalogMeta.get("active_catalog"),
    ]);
    return { items, meta: meta ?? null };
  } catch {
    return { items: [], meta: null };
  }
}

/**
 * In-memory RideStore for route tests. Mirrors PgRideStore's contract,
 * especially the keyset pagination order (`started_at DESC, id DESC`) and the
 * strict "strictly older than the cursor" filter.
 */
import { randomUUID } from "node:crypto";
import type { NewRideRow, RideCursor, RidePatch, RideRow, RideStore } from "../src/modules/rides/store.js";

function newerFirst(a: RideRow, b: RideRow): number {
  const delta = b.startedAt.getTime() - a.startedAt.getTime();
  if (delta !== 0) return delta;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** True when `row` sorts after `cursor` in (startedAt DESC, id DESC) order. */
function isAfterCursor(row: RideRow, cursor: RideCursor): boolean {
  const delta = cursor.startedAt.getTime() - row.startedAt.getTime();
  if (delta !== 0) return delta > 0;
  return row.id < cursor.id;
}

export function createFakeRideStore(): RideStore & { rides: Map<string, RideRow> } {
  const rides = new Map<string, RideRow>();

  return {
    rides,
    async create(input: NewRideRow): Promise<RideRow> {
      const now = new Date();
      const row: RideRow = {
        id: randomUUID(),
        syncStatus: "uploaded",
        createdAt: now,
        updatedAt: now,
        ...input,
      };
      rides.set(row.id, row);
      return row;
    },
    async findById(id: string): Promise<RideRow | null> {
      return rides.get(id) ?? null;
    },
    async listByUser(userId, opts): Promise<RideRow[]> {
      const mine = [...rides.values()].filter((r) => r.userId === userId).sort(newerFirst);
      const page = opts.before ? mine.filter((r) => isAfterCursor(r, opts.before as RideCursor)) : mine;
      return page.slice(0, opts.limit);
    },
    async update(id: string, patch: RidePatch): Promise<RideRow | null> {
      const row = rides.get(id);
      if (!row) return null;
      const next: RideRow = { ...row, updatedAt: new Date() };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        (next as unknown as Record<string, unknown>)[key] = value;
      }
      rides.set(id, next);
      return next;
    },
    async delete(id: string): Promise<boolean> {
      return rides.delete(id);
    },
  };
}

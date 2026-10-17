/**
 * P2 offline op-queue backends. The queue logic in `queue.ts` only speaks the
 * `OpStore` interface: unit tests use the memory backend, the browser uses
 * the IndexedDB backend (one object store, keyed by client op id), and
 * `createOpStore()` picks IndexedDB when the platform has it.
 */
import type { SavePayload } from "../record/save.js";

export interface PendingRide {
  /** Client-generated op id; the queue key. */
  id: string;
  payload: SavePayload;
  enqueuedAt: number;
}

export interface OpStore {
  enqueue(op: PendingRide): Promise<void>;
  /** FIFO by insertion order. */
  list(): Promise<PendingRide[]>;
  remove(id: string): Promise<void>;
  count(): Promise<number>;
  clear(): Promise<void>;
}

function newOpId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  return `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function newPendingRide(payload: SavePayload): PendingRide {
  return { id: newOpId(), payload, enqueuedAt: Date.now() };
}

export function memoryBackend(): OpStore {
  const ops: PendingRide[] = [];
  return {
    async enqueue(op: PendingRide): Promise<void> {
      ops.push(op);
    },
    async list(): Promise<PendingRide[]> {
      return ops.slice();
    },
    async remove(id: string): Promise<void> {
      const i = ops.findIndex((o) => o.id === id);
      if (i >= 0) ops.splice(i, 1);
    },
    async count(): Promise<number> {
      return ops.length;
    },
    async clear(): Promise<void> {
      ops.length = 0;
    },
  };
}

const IDB_DB = "gradient-offline";
const IDB_STORE = "ride-ops";

/** IndexedDB backend: durable across reloads, the P2 acceptance store. */
export function idbBackend(dbName = IDB_DB): OpStore {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = globalThis.indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(IDB_STORE, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
    });
  }

  async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const t = db.transaction(IDB_STORE, mode);
        const req = fn(t.objectStore(IDB_STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
        t.onerror = () => reject(t.error ?? new Error("IndexedDB transaction failed"));
      });
    } finally {
      db.close();
    }
  }

  return {
    async enqueue(op: PendingRide): Promise<void> {
      await tx("readwrite", (s) => s.put(op));
    },
    async list(): Promise<PendingRide[]> {
      const all = await tx("readonly", (s) => s.getAll() as IDBRequest<PendingRide[]>);
      return (Array.isArray(all) ? all : []).sort((a, b) => a.enqueuedAt - b.enqueuedAt);
    },
    async remove(id: string): Promise<void> {
      await tx("readwrite", (s) => s.delete(id));
    },
    async count(): Promise<number> {
      return tx("readonly", (s) => s.count());
    },
    async clear(): Promise<void> {
      await tx("readwrite", (s) => s.clear());
    },
  };
}

/** Browser default: IndexedDB when available, memory otherwise. */
export function createOpStore(): OpStore {
  if (typeof globalThis.indexedDB !== "undefined") return idbBackend();
  return memoryBackend();
}

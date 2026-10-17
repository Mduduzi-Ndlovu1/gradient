/**
 * P2 offline surface: apps/web/src/offline/ — IndexedDB op-queue backends,
 * FIFO flush, and the auto-sync hook the record screen uses.
 */
export { createOpStore, idbBackend, memoryBackend, newPendingRide } from "./backends.js";
export type { OpStore, PendingRide } from "./backends.js";
export { enqueueRide, flushQueue } from "./queue.js";
export type { FlushResult, PostOutcome, Poster } from "./queue.js";
export { makeRidePoster } from "./poster.js";
export type { RidePostPaths } from "./poster.js";
export { useOfflineSync } from "./use-offline-sync.js";
export type { OfflineSyncState } from "./use-offline-sync.js";

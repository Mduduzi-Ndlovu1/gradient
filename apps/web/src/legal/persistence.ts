/**
 * Legal-note visibility persistence (P5).
 *
 * SPEC.md: "the text itself must stay one tap away at all times" — the footer
 * stays reachable either way, and the *user's* show/hide choice survives a
 * reload, a remount and a return visit. The legacy prototype (`index.html`,
 * root of this repo) persisted the dismissal under exactly one key, which we
 * keep byte-for-byte so an upgrade inherits the stored choice:
 *
 *   localStorage["gradient-legal-v1"] = "open" | "hidden"
 *
 * Design notes:
 *  - Storage is an injected `StorageLike`, never a bare `window.localStorage`
 *    read, so the behaviour is testable without a DOM (this workspace has no
 *    jsdom — see docs/testing/p5.tdd.md) and survives hostile platforms.
 *  - Every access is wrapped: Safari private mode throws on `setItem`, some
 *    hardened browsers throw on the *property access*. A footer that throws
 *    while saving a preference is worse than one that forgets it, so the
 *    failure mode is "in-memory only, never an unhandled error".
 *  - Reading returns `boolean | null`: `null` means "no usable saved choice",
 *    which lets the caller apply its own fallback (`defaultOpen`) instead of
 *    silently inventing a preference the user never made.
 */

/** localStorage key the prototype used to persist the dismissal. */
export const LEGAL_STORAGE_KEY = "gradient-legal-v1";

/** Stored values. Anything else is treated as "no saved choice". */
const OPEN = "open";
const HIDDEN = "hidden";

/** The slice of the Web Storage API this module needs. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface LegalToggle {
  /**
   * Mount-time restore: the saved choice when there is one, otherwise
   * `fallback` (the caller's default). Never writes — mounting is not a choice.
   */
  initialOpen(fallback: boolean): boolean;
  /** The next visibility state for a toggle press, persisted under the key. */
  toggle(current: boolean): boolean;
}

/** The platform's Web Storage, or null when there is none / it throws. */
export function browserStorage(): StorageLike | null {
  try {
    return (globalThis as { localStorage?: StorageLike | null }).localStorage ?? null;
  } catch {
    return null; // e.g. a sandboxed iframe / blocked storage access
  }
}

/** The saved choice, or null when absent, unreadable or unrecognised. */
export function readLegalPref(storage: StorageLike | null | undefined): boolean | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(LEGAL_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === OPEN) return true;
  if (raw === HIDDEN) return false;
  return null;
}

/** Persist the choice; a storage that refuses the write is not an error. */
export function writeLegalPref(storage: StorageLike | null | undefined, open: boolean): void {
  if (!storage) return;
  try {
    storage.setItem(LEGAL_STORAGE_KEY, open ? OPEN : HIDDEN);
  } catch {
    // Quota / private mode: the choice lives in memory for this session only.
  }
}

/** Restore-and-persist controller over one storage (one component instance). */
export function createLegalToggle(storage: StorageLike | null | undefined): LegalToggle {
  return {
    initialOpen(fallback: boolean): boolean {
      return readLegalPref(storage) ?? fallback;
    },
    toggle(current: boolean): boolean {
      const next = !current;
      writeLegalPref(storage, next);
      return next;
    },
  };
}
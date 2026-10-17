/**
 * Legal footer (WO-P1-A3): the `gradient-legal-v1` footer must be present on
 * route-showing surfaces, collapsed by default, and expand when toggled.
 *
 * Renders through `react-dom/server` (the repo's DOM-test harness pattern,
 * node environment — no jsdom/happy-dom in the workspace), so the
 * collapsed/expanded pair of renders asserts the state the toggle produces.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { LegalFooter } from "./LegalFooter.js";
import { LEGAL_STORAGE_KEY, browserStorage, createLegalToggle } from "./persistence.js";
import type { StorageLike } from "./persistence.js";

const ACT =
  "Electric skateboards cannot legally be ridden on public roads or pavements in South Africa";

/**
 * Web Storage stand-in. The workspace has no DOM environment (no jsdom /
 * happy-dom — see docs/testing/p5.tdd.md "Not verified here"), so the DOM test
 * harness renders through `react-dom/server`; this fake supplies the same
 * get/set/remove semantics `window.localStorage` has, and is installed on
 * `globalThis` exactly as the browser would.
 */
class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }
}

/** Mount the footer against `storage` and report what the user would see. */
function mountWith(storage: StorageLike | null, defaultOpen?: boolean): string {
  vi.stubGlobal("localStorage", storage);
  const props = defaultOpen === undefined ? {} : { defaultOpen };
  return renderToStaticMarkup(createElement(LegalFooter, props));
}

/** The visible/expanded state the rendered markup reports. */
function renderedOpen(markup: string): boolean {
  return markup.includes('aria-expanded="true"');
}

describe("LegalFooter legal-note persistence", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the prototype's storage key", () => {
    // The prototype index.html persisted the dismissal under exactly this key,
    // and the E2E suite asserts the footer element id `#gradient-legal-v1`.
    expect(LEGAL_STORAGE_KEY).toBe("gradient-legal-v1");
  });

  it("restores the saved show choice when the footer mounts", () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGAL_STORAGE_KEY, "open");
    expect(renderedOpen(mountWith(storage))).toBe(true);
  });

  it("restores the saved hide choice when the footer mounts", () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGAL_STORAGE_KEY, "hidden");
    expect(renderedOpen(mountWith(storage))).toBe(false);
  });

  it("persists the show choice across unmount and remount", () => {
    const storage = new MemoryStorage();

    // --- Mount #1: nothing saved yet, so the collapsed default wins.
    const first = createLegalToggle(storage);
    expect(first.initialOpen(false)).toBe(false);
    expect(storage.getItem(LEGAL_STORAGE_KEY)).toBeNull(); // no choice made yet

    // --- The user taps Show. The choice is written under the prototype's key.
    expect(first.toggle(false)).toBe(true);
    expect(storage.getItem(LEGAL_STORAGE_KEY)).toBe("open");

    // --- Unmount, remount: a brand-new controller (a brand-new component
    // instance, e.g. the next visit) restores the saved choice with no props.
    const second = createLegalToggle(storage);
    expect(second.initialOpen(false)).toBe(true);
    expect(renderedOpen(mountWith(storage))).toBe(true);
  });

  it("persists the hide choice across unmount and remount", () => {
    const storage = new MemoryStorage();
    const first = createLegalToggle(storage);
    expect(first.toggle(first.initialOpen(true))).toBe(false); // user hides it again
    expect(storage.getItem(LEGAL_STORAGE_KEY)).toBe("hidden");

    const second = createLegalToggle(storage);
    expect(second.initialOpen(true)).toBe(false);
    expect(renderedOpen(mountWith(storage))).toBe(false);
  });

  it("falls back to defaultOpen when nothing is saved, or the value is unknown", () => {
    const empty = new MemoryStorage();
    expect(createLegalToggle(empty).initialOpen(true)).toBe(true);
    expect(createLegalToggle(empty).initialOpen(false)).toBe(false);

    const legacy = new MemoryStorage();
    legacy.setItem(LEGAL_STORAGE_KEY, "dismissed"); // a value we do not understand
    expect(createLegalToggle(legacy).initialOpen(true)).toBe(true);
    expect(renderedOpen(mountWith(legacy, true))).toBe(true);
  });

  it("never writes to storage before the user makes a choice", () => {
    const storage = new MemoryStorage();
    const toggle = createLegalToggle(storage);
    toggle.initialOpen(true);
    toggle.initialOpen(false);
    expect(storage.getItem(LEGAL_STORAGE_KEY)).toBeNull();
  });

  it("stays usable when storage is missing or throws (private mode / quota)", () => {
    const hostile = new MemoryStorage();
    hostile.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    hostile.getItem = () => {
      throw new Error("SecurityError");
    };

    // Missing storage entirely.
    const toggle = createLegalToggle(browserStorageNull());
    expect(toggle.initialOpen(false)).toBe(false);
    expect(toggle.toggle(false)).toBe(true);

    // Throwing storage: in-memory only, never an unhandled throw.
    const guarded = createLegalToggle(hostile);
    expect(guarded.initialOpen(true)).toBe(true);
    expect(guarded.toggle(true)).toBe(false);
  });

  it("reads the browser's localStorage when the platform has one", () => {
    const storage = new MemoryStorage();
    vi.stubGlobal("localStorage", storage);
    expect(browserStorage()).toBe(storage);

    vi.stubGlobal("localStorage", undefined);
    expect(browserStorage()).toBeNull();
  });
});

/** A platform with no Web Storage at all (server render, hardened browsers). */
function browserStorageNull(): StorageLike | null {
  vi.stubGlobal("localStorage", undefined);
  return browserStorage();
}

describe("LegalFooter", () => {
  it("renders the mandatory footer element with id gradient-legal-v1", () => {
    const markup = renderToStaticMarkup(createElement(LegalFooter));
    expect(markup).toContain("<footer");
    expect(markup).toContain('id="gradient-legal-v1"');
  });

  it("starts collapsed: aria-expanded=false, body hidden, one-tap Show visible", () => {
    const markup = renderToStaticMarkup(createElement(LegalFooter));
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('id="gradient-legal-v1-body" hidden');
    expect(markup).toContain("Legal note hidden — Show");
    // The text stays in the DOM, hidden — one tap away at all times (SPEC).
    expect(markup).toContain("National Road Traffic Act 93 of 1996");
  });

  it("expands on toggle: aria-expanded flips to true and the body un-hides", () => {
    const collapsed = renderToStaticMarkup(createElement(LegalFooter));
    expect(collapsed).toContain('aria-expanded="false"');
    // The toggle (setOpen(v => !v)) produces the expanded state:
    const expanded = renderToStaticMarkup(createElement(LegalFooter, { defaultOpen: true }));
    expect(expanded).toContain('aria-expanded="true"');
    expect(expanded).not.toContain('id="gradient-legal-v1-body" hidden');
    expect(expanded).toContain("Hide legal note");
    expect(expanded).toContain(ACT);
  });

  it("wires aria-controls on the toggle to the collapsible region", () => {
    const markup = renderToStaticMarkup(createElement(LegalFooter));
    expect(markup).toContain('aria-controls="gradient-legal-v1-body"');
  });

  it("never presents public-road riding as permissible (G-R02)", () => {
    const expanded = renderToStaticMarkup(createElement(LegalFooter, { defaultOpen: true }));
    expect(expanded).toContain(ACT);
    expect(expanded).toContain("private property");
    // The disclaimer must not affirm public-road use in any phrasing.
    expect(expanded).not.toContain("legal on public roads");
    expect(expanded).not.toContain("allowed on public roads");
  });
});

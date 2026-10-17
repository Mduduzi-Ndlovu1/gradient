/**
 * Legal footer (WO-P1-A3): the mandatory `gradient-legal-v1` disclaimer shown
 * on every surface that displays a route.
 *
 * Ported from the legacy prototype (repo-root `index.html`, `#legal` block):
 * the "Legal note." copy is verbatim. Per SPEC.md, electric skateboards cannot
 * be ridden on South African public roads — the wording frames the app as
 * planning for private property only and must never present public-road
 * riding as permissible (G-R02).
 *
 * Collapsed by default; the toggle keeps the text one tap away at all times
 * (SPEC: "the text itself must stay one tap away at all times").
 *
 * P5: the show/hide choice is persisted (see ./persistence.ts) under the
 * prototype's key `gradient-legal-v1`, so a collapsed footer stays collapsed
 * and an expanded one stays expanded across reloads and remounts. A saved
 * choice outranks `defaultOpen`; `defaultOpen` remains the seam/tests-only
 * fallback for a first visit with nothing stored.
 */
import { useCallback, useMemo, useState } from "react";
import type { JSX } from "react";
import { LEGAL_STORAGE_KEY, browserStorage, createLegalToggle } from "./persistence.js";

export { LEGAL_STORAGE_KEY };

export interface LegalFooterProps {
  /** Test seam: start expanded. Defaults to collapsed per the v1 deliverable. */
  defaultOpen?: boolean;
}

export function LegalFooter({ defaultOpen = false }: LegalFooterProps): JSX.Element {
  // One storage handle + one controller per mounted footer; the lazy useState
  // initialiser is the mount-time restore (no collapsed-then-expanded flash).
  const storage = useMemo(() => browserStorage(), []);
  const toggle = useMemo(() => createLegalToggle(storage), [storage]);
  const [open, setOpen] = useState<boolean>(() => toggle.initialOpen(defaultOpen));

  const onToggle = useCallback(() => {
    setOpen(toggle.toggle(open));
  }, [toggle, open]);

  return (
    <footer
      id={LEGAL_STORAGE_KEY}
      style={{
        borderTop: "1px solid #ccc",
        marginTop: 24,
        padding: "4px 0 16px",
        fontSize: 12,
        color: "#666",
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${LEGAL_STORAGE_KEY}-body`}
        onClick={onToggle}
        style={{
          border: "1px solid #ddd",
          borderRadius: 4,
          background: "#f7f7f7",
          padding: "6px 10px",
          cursor: "pointer",
          fontSize: 12,
          color: "#555",
        }}
      >
        {open ? "Hide legal note" : "Legal note hidden — Show"}
      </button>
      <div id={`${LEGAL_STORAGE_KEY}-body`} hidden={!open}>
        <p style={{ margin: "8px 0 0", fontSize: 12, lineHeight: 1.5 }}>
          <strong>Legal note.</strong>{" "}
          Electric skateboards cannot legally be ridden on public roads or pavements in South
          Africa — no registration category exists for a motorised skateboard under the National
          Road Traffic Act 93 of 1996, and pavements form part of the public road reserve. Treat
          this as planning for private property, estates, campuses and trails unless you've
          confirmed your own legal position.
        </p>
      </div>
    </footer>
  );
}

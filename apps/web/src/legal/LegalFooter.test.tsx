/**
 * Legal footer (WO-P1-A3): the `gradient-legal-v1` footer must be present on
 * route-showing surfaces, collapsed by default, and expand when toggled.
 *
 * Renders through `react-dom/server` (the repo's DOM-test harness pattern,
 * node environment — no jsdom/happy-dom in the workspace), so the
 * collapsed/expanded pair of renders asserts the state the toggle produces.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { LegalFooter } from "./LegalFooter.js";

const ACT =
  "Electric skateboards cannot legally be ridden on public roads or pavements in South Africa";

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

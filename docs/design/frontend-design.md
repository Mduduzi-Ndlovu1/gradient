# Gradient — Frontend Design Specification (v1, to totality)

**Status:** design contract for the React PWA (`apps/web`). Companion to `PRODUCT.md` (product), `SPEC.md` (physics/legal), `PLAN.md` (architecture). All screens below are already functionally implemented and Playwright-verified; this document upgrades them to a Strava-class experience without changing their testids or behavior.

**Implementation stack (chosen):** Tailwind CSS v4 + DaisyUI (component classes, dark theme default) + GSAP with `@gsap/react` `useGSAP` for animations. No custom CSS token system — DaisyUI's theme variables are the tokens. No `useEffect` for animation; GSAP handles its own cleanup via `useGSAP`.

**Non-negotiables carried from PRODUCT.md / SPEC.md / G-R02:**
- Legal footer `#gradient-legal-v1` is present and one tap away on every route-showing surface. Collapsed by default, persisted.
- Never present public-road/pavement riding as permissible. Private-property framing only.
- Physics (engine) is canonical; UI never recomputes Wh. It only renders engine output.
- Verdict badges are exactly `OK` / `Caution` / `Stop` (from `packages/engine` `verdict.ts`). No `Go`.
- Privacy-first: zero third-party requests during record/plan flows (asserted by `e2e/privacy.spec.ts`).

---

## 1. Design principles

1. **Glanceable at speed.** A rider checks the phone mid-ride. Numbers must be readable in motion, in sun, in gloves. Big digits, high contrast, no tiny labels.
2. **Honest physics.** The verdict and Wh are the product. Never soften a `Stop`. Never hide a climb. Color encodes physics (grade bands), not decoration.
3. **Dark by default.** Riders ride at dawn/dusk/night. Dark theme is the default; light theme is a setting.
4. **One thumb.** Primary actions (Record, Stop, Save, Plan) sit in the bottom 40% of the screen, reachable with one thumb while holding the board.
5. **Offline is a feature, not an error.** Offline state is calm, labeled, and recoverable. No red error screens for "no signal".
6. **Private-property framing, always.** Legal note is one tap away everywhere a route appears. Never a popup; never dismissible permanently.
7. **Map is the hero.** On plan and ride-detail, the map occupies the top half. Stats live below, never overlapping the route.

---

## 2. Design tokens

All tokens are CSS custom properties on `:root` (dark default) and `[data-theme="light"]`. Consumed via `var(--token)`. No hardcoded colors in components.

### 2.1 Color (dark default)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0b0f12` | App background |
| `--bg-elev` | `#141a1f` | Cards, sheets |
| `--bg-elev-2` | `#1c242b` | Nested surfaces, inputs |
| `--border` | `#263038` | Dividers, card borders |
| `--border-strong` | `#3a4650` | Focused inputs |
| `--text` | `#e8edf2` | Primary text |
| `--text-muted` | `#9aa6b2` | Secondary labels |
| `--text-dim` | `#6b7785` | Tertiary, timestamps |
| `--accent` | `#3ddc97` | Primary action (electric teal — energy) |
| `--accent-strong` | `#2bb87a` | Pressed accent |
| `--accent-contrast` | `#062014` | Text on accent |
| `--danger` | `#ff5a5f` | Destructive, rejected fixes |
| `--warn` | `#ffb020` | Caution verdict, warnings |
| `--ok` | `#3ddc97` | OK verdict (= accent) |
| `--stop` | `#ff5a5f` | Stop verdict (= danger) |

### 2.2 Grade bands (physics, from SPEC.md)

| Token | Value | Band |
|---|---|---|
| `--grade-flat` | `#3ddc97` | ≤ 3% |
| `--grade-moderate` | `#ffb020` | 3–6% |
| `--grade-steep` | `#ff7a3d` | 6–12% |
| `--grade-extreme` | `#ff3d4a` | > 12% |
| `--grade-descent` | `#4a9eff` | < 0% (counted 0 Wh) |

### 2.3 Typography

| Token | Value |
|---|---|
| `--font-sans` | `"Inter", "SF Pro Text", system-ui, sans-serif` |
| `--font-mono` | `"JetBrains Mono", "SF Mono", ui-monospace, monospace` |
| `--text-xs` | 11px · `--text-sm` 13px · `--text-base` 15px · `--text-lg` 18px · `--text-xl` 22px · `--text-2xl` 28px · `--text-3xl` 40px · `--text-display` 56px |

Stat numerals use `--font-mono`, tabular-nums, `--text-2xl`+.

### 2.4 Spacing / radius / motion

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 48 (px). Token `--s-1`…`--s-8`.
- Radius: `--r-sm` 6px, `--r-md` 10px, `--r-lg` 16px, `--r-pill` 999px.
- Elevation: `--shadow-sm` (cards), `--shadow-md` (sheets), `--shadow-lg` (modals).
- Motion: `--dur-fast` 120ms, `--dur-base` 200ms, `--dur-slow` 320ms, `--ease-out` cubic-bezier(.2,.8,.2,1). Respect `prefers-reduced-motion`.

---

## 3. Layout & navigation

- **Mobile-first.** Min width 320px. Breakpoints: `sm` 480, `md` 768, `lg` 1024.
- **Bottom tab bar** (mobile) / **side rail** (≥ md). 5 tabs: Home (engine check), Record, Plan, Rides, Settings. Replaces the current top button row.
- **Safe areas.** `env(safe-area-inset-*)` on nav and bottom action bars.
- **Content max width** 480px on phone, 720px on tablet, centered with side gutters.
- **Bottom action bar** for primary actions (Record/Stop/Save/Plan) — sticky, 72px tall, sits above the tab bar.

---

## 4. Screen specifications

### 4.1 Home / Engine check (`tab: engine`)
- Hero card: "Gradient" wordmark + tagline "Will my battery survive this hill?"
- Engine check card (synthetic route) restyled as a compact demo card with verdict badge.
- Quick actions: "Record a ride", "Plan a route" (large tappable cards).
- Empty-state illustration when no rides yet → CTA to record.

### 4.2 Record (`tab: record`)
- **Top half:** live map (future) OR large speed readout (now). Current: stats card.
- **Stats grid (2×3):** Distance (km), Avg speed, Max speed, Elapsed, Accepted fixes, Rejected (jump/fast/stale). Monospace numerals.
- **Status pill:** `idle` (muted) / `recording` (pulsing accent dot) / `stopped` (warn).
- **Bottom action bar:** Record (accent, full-width) → Stop (danger) → Save ride (accent) + Discard (ghost). Offline: Save becomes "Queue offline" with pending count badge.
- **GPS error** as a dismissible banner (not crimson paragraph).
- **Offline pending** as a calm pill: "2 rides waiting to sync".

### 4.3 Plan (`tab: plan`)
- **Top half:** map canvas (draw mode) or route preview. Route drawn with grade-colored segments.
- **Waypoint card:** From / To search with autocomplete (stub results). Swap button.
- **Plan button** (accent, full-width in bottom bar).
- **Score card (after plan):** Distance, Energy (Wh), Verdict badge (large), plus expandable "details" (climb, mass, speed, board).
- **Error surface:** `plan-error` alert with `plan-provider-error` (retry CTA) or `plan-input-error`.
- **Draw mode:** canvas with waypoint dots, count badge, "Score drawn route" button.

### 4.4 Rides / History (`tab: rides`)
- **Header:** "Ride history" + filter/sort.
- **Ride cards (virtualized, ≤20 DOM rows):** map thumbnail, date, distance, avg/max speed, Wh, verdict badge. Tap → detail.
- **Empty state:** illustration + "Record your first ride".
- **Detail:** map replay, elevation profile with grade bands, stats, parity badge, JSON/GPX export, legal footer.

### 4.5 Settings (new)
- Theme toggle (dark/light/system).
- Board profile CRUD (mass, capWh, usable, climb/brake limits) — currently only in plan.
- Units (km/h vs mph) — future.
- Legal note (always reachable).
- About / version.

---

## 5. Component inventory (new/changed)

| Component | Purpose | File (target) |
|---|---|---|
| `ThemeProvider` | dark/light/system via CSS vars + `data-theme` | `src/theme/ThemeProvider.tsx` |
| `Tabs` / `TabBar` | bottom (mobile) / side (desktop) | `src/ui/Tabs.tsx` |
| `Button` | variants: primary/ghost/danger, sizes | `src/ui/Button.tsx` |
| `Card` | elevated surface | `src/ui/Card.tsx` |
| `Stat` | label + mono numeral | `src/ui/Stat.tsx` |
| `VerdictBadge` | OK/Caution/Stop with color + icon | `src/ui/VerdictBadge.tsx` |
| `StatusPill` | recording/idle/stopped | `src/ui/StatusPill.tsx` |
| `Banner` | info/warn/error, dismissible | `src/ui/Banner.tsx` |
| `EmptyState` | illustration + CTA | `src/ui/EmptyState.tsx` |
| `LegalFooter` | existing, restyled | `src/legal/LegalFooter.tsx` |
| `MapCanvas` | grade-colored route + draw | `src/ui/MapCanvas.tsx` (extract from PlanScreen) |
| `ElevationProfile` | SVG chart with grade bands | `src/ui/ElevationProfile.tsx` (new, for ride detail + plan) |

All existing testids (`tab-plan`, `tab-rides`, `plan-*`, `record-*`, `gradient-legal-v1`, `ride-list-window`, `history-title`, `detail-*`) are **preserved** — restyling only.

---

## 6. Motion

- Recording: pulsing accent dot on status pill (1.2s loop).
- Save success: 200ms scale-in checkmark + haptic (where supported).
- Sync: toast slides up from bottom, auto-dismiss 3s.
- Verdict: badge fades + scales in (120ms) when score lands.
- Transitions between tabs: cross-fade 120ms.
- All motion disabled under `prefers-reduced-motion: reduce`.

---

## 7. Accessibility

- WCAG 2.1 AA minimum. Contrast ratios ≥ 4.5:1 text, ≥ 3:1 large/UI.
- All interactive elements ≥ 44×44px touch target.
- Focus rings visible (`--border-strong` 2px outline).
- Screen-reader labels on icon-only buttons.
- Reduced motion respected.
- Legal note reachable via keyboard; `aria-expanded` on toggle (already).

---

## 8. Responsive strategy

- Mobile (≤ 480px): single column, bottom tab bar, bottom action bar, full-width cards.
- Tablet (481–1024): two-column where useful (plan: map left, stats right); side nav.
- Desktop (≥ 1024): side rail nav, centered content max 720px, map can be larger.

---

## 9. Implementation phases (mapped to files)

| Phase | Scope | Files touched | Gate |
|---|---|---|---|
| D0 | Design tokens + global CSS + ThemeProvider | `src/styles/tokens.css`, `src/theme/ThemeProvider.tsx`, `main.tsx` | typecheck |
| D1 | Base UI components (Button, Card, Stat, Banner, EmptyState) | `src/ui/*` | unit tests |
| D2 | VerdictBadge + StatusPill + grade colors | `src/ui/VerdictBadge.tsx`, `StatusPill.tsx` | unit tests |
| D3 | App shell: bottom tab bar, safe areas, dark default | `App.tsx`, `src/ui/Tabs.tsx` | Playwright (testids preserved) |
| D4 | Record screen restyle | `RecordScreen.tsx` | Playwright record-save/history |
| D5 | Plan screen restyle + MapCanvas extract | `PlanScreen.tsx`, `src/ui/MapCanvas.tsx` | Playwright plan-route/provider-error |
| D6 | Rides/History restyle + ElevationProfile | `HistoryScreen.tsx`, `RideDetail.tsx`, `src/ui/ElevationProfile.tsx` | Playwright record-history |
| D7 | Settings screen (theme, board profiles) | `src/settings/SettingsScreen.tsx` | new tests |
| D8 | Motion + reduced-motion + haptics | all screens | Playwright + manual |
| D9 | Full Playwright re-run + visual regression (screenshots) | e2e | all 9 specs green |

Each phase keeps the 9 existing Playwright specs green (testids unchanged). New visual-regression screenshots are added but do not gate CI until D9.

---

## 10. Out of scope for this design spec

- Native app (deferred per PRODUCT.md).
- Social/feed UI (out of v1).
- Segments/leaderboards (out of v1).
- BLE telemetry (deferred).
- Brand logo/wordmark final art (placeholder "Gradient" text until brand work).
- Illustration assets (use simple SVG placeholders; real art is a separate work stream).

---

## 11. Success criteria for "design complete"

1. All 9 Playwright specs pass with the new UI (testids preserved).
2. Dark theme default; light theme toggle works; `prefers-color-scheme` respected on first visit.
3. No inline `style={{...}}` color literals remain in screen components (all via tokens).
4. Lighthouse: Performance ≥ 90, Accessibility ≥ 95, Best Practices ≥ 95 on mobile emulation.
5. Visual review: a rider shown a screenshot says "this looks like a real app, not a prototype."

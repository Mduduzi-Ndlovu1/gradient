# CEO decisions — OD-01 … OD-04 (wave 5)

**Decider:** coordinator acting under delegated CEO authority ("continue CEO privileges until the end").
**Date:** 2026-10-17 · **Repo:** `C:\Users\mdudu\Projects\gradient` · **HEAD at decision time:** `4cf0f36`

These are **reversible operating decisions**, not irreversible product commitments. Each is marked
so the human can veto without rework. They exist to unblock delivery; they do not rewrite canonical
physics (`SPEC.md`) and they do not touch the prohibited scripts (G-R11).

---

## OD-01 — The differentiator (gradient-aware range)

**Decision: (a) Accept as an explicitly-labelled hypothesis. Do not fund a validation work order now.**

- Rationale: v1 is the solo core (record + history + plan + offline). The claim "competitors do not
  compute gradient-aware range" is unverified absence (G-R10). It cannot be settled by code, and a
  dedicated validation work order would consume the remaining budget before the product ships.
- Binding consequence: **no UI copy, README, or marketing asset may assert the claim as established.**
  Where the differentiator is described, it is described as a design goal. Enforced by review, and
  re-checked in the P5 launch-readiness checklist.
- Reversible: yes — a later wave can fund validation (option b) with no rework; nothing depends on it.

## OD-02 — `PLAN.md` §3 / §17 reconciliation

**Decision: mark §3 and §17 superseded by an inline pointer to `PRODUCT.md`. Do not rewrite the canonical text.**

- Rationale: `PRODUCT.md`'s status header already states it supersedes §3/§17. Rewriting authoritative
  documents risks silent drift between `PLAN.md`, `PRODUCT.md`, and `SPEC.md` (which stays canonical for
  physics + the legal note). A visible superseded pointer is honest and non-destructive.
- Implemented as: a one-line "**Superseded by `PRODUCT.md`** — see `docs/PROGRAM.md` §1" banner at the head
  of the affected sections.
- Reversible: trivially.

## OD-03 — Stale model lists (`AGENTS.md`, `free-model-rotation.json`)

**Decision: treat as documentation defect (G-R12); do NOT silently rewrite the user's global agent config.**

- Rationale: those two files live in the **user's personal OpenCode config** (`~/.config/opencode/`), not in
  this repo. Editing the global instruction file unilaterally changes the human's own operating
  instructions — outside a product-delivery mandate and high-blast-radius. The correct CEO action is to
  **supply the corrected content in-repo and hand the human an exact patch.**
- Implemented as: `docs/free-model-rotation.live.json` (live-catalogue-derived) + a patch note in
  `docs/PROGRAM.md` G-R12. Agents continue to derive models from the live catalogue at runtime.
- Reversible: yes; the human applies or discards the patch.

## OD-04 — Ownership of the `*dead-employee*` / `rehire*` PowerShell scripts

**Decision: NO ACTION by any agent; escalate to the human.**

- Per G-R11 and §6: agents never open, run, or modify `resurrect-dead-employees.ps1`,
  `replace-dead-employee.ps1`, `replace-dead-employee-watch.ps1`, `auto-rehire-input.ps1`,
  `rehire-points.json`. This is absolute and unaffected by CEO authority.
- Status: **OPEN — awaiting human** (the only OD that stays open).

# ORCHESTRATION.md — `gradient` Agency Operating Manual

## Purpose

This is the internal operating manual for the multi-agent agency that builds the `gradient` app. It defines the hierarchy, model routing, gates, budget policy, and safety rules. It encodes only verified facts; agents must not extend it with speculation.

## Operating Model

**Hard harness limit (verified twice):** subagents CANNOT spawn subagents. A subagent's tool catalog contains no `subagent`/`task` dispatcher. Therefore **exactly one dispatcher exists: the top coordinator.** "Department leads" plan, specify, and review; the top coordinator fires all worker calls.

```
                    HUMAN (escalation target)
                            |
                   TOP COORDINATOR
             (opencode/big-pickle — $0/$0)
             sole dispatcher of all workers
        +-------------------------------------+
        |          |          |          |    |
       D1 lead   D2 lead    D3 lead    D4 lead  D5 lead
      (each a long-lived subagent session,
       referenced by sessionID, on big-pickle)
        |          |          |          |    |
      workers   workers    workers    workers  workers
   (dispatched by the top coordinator from the
    lead's work orders — leads do NOT spawn workers)
```

- Top → up to **5 department leads** (long-lived subagent sessions, referenced by **sessionID**).
- Leads **do not dispatch**; they produce work orders. The **top coordinator** dispatches all **workers** from those work orders.
- The structure is **hub-and-spoke**, not autonomous branching (see Known limitations).

## Departments

| Dept | Name |
|------|------|
| D1 | Product & Market |
| D2 | Architecture & Platform |
| D3 | Web Client |
| D4 | API & Data |
| D5 | Quality & Safety |

## Model Routing

| Model | in/out USD per Mtok | Use |
|---|---|---|
| `opencode/big-pickle` | 0 / 0 | coordinators, leads |
| `opencode-go/longcat-2.5-preview-free` | 0 / 0 | bulk mechanical |
| `opencode-go/beam-free` | 0 / 0 | bulk mechanical |
| `lmstudio/qwen3-30b-a3b-2507` (local) | 0 / 0 | optional bulk mechanical |
| `ollama/qwen3:4b-instruct` (local) | 0 / 0 | optional bulk mechanical |
| `opencode-go/mimo-v2.5` | 0.14 / 0.28 | trivial edits, grep-and-report |
| `opencode-go/glm-5.3-flash` | 0.15 / 0.50 | implementation, research, drafting |
| `opencode-go/qwen3.8-flash` | 0.15 / 0.47 | implementation alternative |
| `opencode-go/claude-haiku-5-5` | 0.10 / 0.50 | verification (different family than author) |
| `opencode-go/gpt-6-luna` | 0.10 / 0.50 | verification alternative |
| `opencode-go/deepseek-v4.1-flash` | 0.15 / 0.60 | gate/review |
| `opencode-go/glm-5.3` | 1.4 / 4.4 | **escalation only, requires justification** |

**BANNED models:** sonnet, opus, gpt-6-1-sol, gpt-6-astra, gemini-4-argon, gpt-5.5-pro, daybreak, o3-pro, kimi-k3, qwen3.8-max.

## Three-Family Rule

The **author** of an artifact and its **verifier** must be **different model families**. A reviewer sharing the author's family is **not a valid gate**.

## Gate Pipeline

Every deliverable passes through:

1. **Author** produces the artifact.
2. **Verification** against sources/facts.
3. **Rubric/review gate**.

A **FAIL** returns the artifact to remediation and re-gate — **reuse the gate session** to save context.

## Budget Policy

Per wave: the wave declares a **spawn cap** and a **USD cap** before it starts. The coordinator **halts and escalates at the cap**. **No wave starts without a declared cap.**

## Token-Control Rules

**Output-path convention:** workers write long artifacts to **FILES** and reply with a **short summary only (≤10 lines)**, so artifact text never enters the coordinator's context. This is the **primary token-control mechanism**.

## Rules of Engagement

- Workers must **never invent** URLs, statistics, products, or quotes.
- Unsourced claims are labelled `[UNVERIFIED]` or `[ASSUMPTION]`.
- Research work orders declare **max search/fetch counts**.

## Escalation

| Trigger | Action |
|---|---|
| Two failed attempts at one artifact | Escalate to the human |
| Budget cap hit | Escalate |
| Decision that changes product scope | Escalate |

## Forbidden Files

No agent may **read, run, or modify** the following files; their ownership is unconfirmed:

- `resurrect-dead-employees.ps1`
- `replace-dead-employee.ps1`
- `replace-dead-employee-watch.ps1`
- `auto-rehire-input.ps1`
- `rehire-points.json`

## Known Limitations

The hierarchy is **hub-and-spoke, NOT autonomous branching**. There is no multi-level dispatch: every worker call in every department is fired by the single top coordinator, because the harness forbids subagents from spawning subagents. Consequences: the coordinator is a serialization point and a failure bottleneck; leads influence work only through work orders, not through direct dispatch; throughput scales with coordinator bandwidth, not with department count.

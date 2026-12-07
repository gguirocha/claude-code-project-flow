# Project Document: {{Project name}}

> **Current status** (updated at every gate; any new session resumes from here)
> Phase: {{Open · G1 · Building (stage N of M) · Stage review · Security · Acceptance · Closed}} · Health: 🟢/🟡/🔴 ({{reason}})
> Next step: {{…}} · Blockers: {{none / …}} · Updated: {{YYYY-MM-DD}}

## 1. Identification
| Field | Value |
|---|---|
| Code / board card | {{PRJ-YYYY-NNN}} / {{link or "none"}} |
| Target system / environment | {{system}} / {{environment}} |
| Origin | {{ticket # / direct request / internal initiative}} |
| Sponsor (approves and decides) | {{role}} |
| Requester (validates and accepts) | {{team / role}} |
| Project Manager | {{name}} |
| Technical Lead | {{name}} |
| Size / priority | S·M·L / High·Medium·Low (value {{1-5}} × effort {{1-5}}) |
| Start / baseline deadline / current deadline | {{date}} / {{date}} / {{date}} |

## 2. Justification and goal
Problem (PRD summary), why now, and a measurable one-sentence goal.

## 3. Stakeholders (RACI)
| Person / team | Role | R | A | C | I |
|---|---|---|---|---|---|

## 4. Scope
**In:** … · **Out:** … · **Assumptions:** … · **Constraints:** …

## 5. Deliverables (stages)
| # | Outcome delivered | Definition of done | Status |
|---|---|---|---|
| 1 | | | pending / built (awaiting review) / approved / rejected → redo |

## 6. Schedule (planned × actual)
| Milestone / stage | Planned | Actual | Variance |
|---|---|---|---|
| G1 Scope approved | | | |
| Stage 1 | | | |
| G2 Stage review (all) | | | |
| G3 Release | | | |
| G4 Acceptance | | | |

## 7. Risks
| Risk | Prob. (L/M/H) | Impact (L/M/H) | Response | Owner | Status |
|---|---|---|---|---|---|

## 8. Indicators and benefits
| Indicator | Baseline | Target | Result (close) | 30-day review |
|---|---|---|---|---|

---
*Sections 1–8 approved at G1 = Project Charter. Everything below is filled during delivery.*

## 9. Solution (technical summary)
Architecture in 5–10 lines, systems touched, key decisions (link to ADRs). Details live in the repo, not here.

## 10. Quality evidence
| Stage | Tests (unit / e2e) | Review (code + language + database) | CRITICAL/HIGH findings fixed |
|---|---|---|---|

**Security (G3):** review on {{date}}: {{n}} findings, {{n}} fixed, caveats: …
**Quality gate / coverage:** …

## 10b. Consolidated stage review (G2)
| Stage | What now works | How it was proven | User decision (approved/rejected + reason) | Date |
|---|---|---|---|---|

## 11. Change control
| # | Date | Change | Impact (time/scope) | Approved by |
|---|---|---|---|---|

## 12. Deployment and rollback
What was deployed, where, when, by whom; how to undo it.

**First-real-use check:** what ({{e.g. Monday 07:00 report}}) · when ({{DD/MM HH:MM}}) · how (read-only) ·
scheduled task ({{id | "FAILED: reason" | "manual"}}) · result ({{ok/problem + date}})

## 13. Sign-offs
| Gate | Who | Date | Caveats |
|---|---|---|---|
| G1 Scope (sponsor + requester) | | | |
| G2 Stage review (technical lead / PM) | | | |
| G3 Technical release (PM) | | | |
| G4 Acceptance (requester) | | | |
| Close (sponsor) | | | |

## 14. Close and lessons learned
**30-day benefit review:** date {{DD/MM/YYYY}} · scheduled task {{id | "FAILED: reason" | "manual"}}

Planned × actual (time, scope), what worked, what to repeat or avoid, items handed over to operations.

## Log
| Date | Event |
|---|---|
| {{date}} | Project opened |

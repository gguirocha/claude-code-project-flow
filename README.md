# project-flow: stage-gated delivery for Claude Code

[![test](https://github.com/gguirocha/claude-code-project-flow/actions/workflows/test.yml/badge.svg)](https://github.com/gguirocha/claude-code-project-flow/actions/workflows/test.yml)
![license](https://img.shields.io/badge/license-MIT-blue)
![node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)

A Claude Code plugin that makes the agent deliver software **like a project, not like a chat**: validated scope,
tested stages, independent review, a security pass, a release plan with rollback, a scheduled check of the first
real use, and a written record anyone can resume from.

It is the generic, open-source version of a kit I built and use daily with an IT team that ships ERP automations,
bots and dashboards with Claude Code. Everything company-specific was removed.

## Why

Coding agents are fast, but left alone they tend to:

- start coding before anyone agreed on **what** is being built;
- ask "can I continue?" after every small step, or never stop at all;
- review their own work with the same blind spots they wrote it with;
- "check the API key" by opening `.env` and pasting it into the conversation;
- consider the job done at deploy time, without checking that the first real run actually worked.

`project-flow` turns those into explicit rules and gates.

## How it works

```mermaid
flowchart LR
  A[Intake question] -->|run as project| B[Preflight]
  A -->|just do it| Z[Direct work + review]
  B --> C[PRD]
  C --> G1{G1 scope}
  G1 --> D[Build ALL stages<br/>test-first + independent review]
  D --> G2{G2 consolidated<br/>approve/reject per stage}
  G2 -->|rejected| D
  G2 --> S[Security pass]
  S --> G3{G3 release<br/>deploy + rollback plan}
  G3 --> F[First-real-use check<br/>scheduled]
  F --> G4{G4 acceptance}
  G4 --> E[Close + 30-day benefit review]
```

| Piece | What it does |
|---|---|
| [`skills/project-flow`](skills/project-flow/SKILL.md) | The flow: intake question, roles, artifacts, gates G1–G4, quality map, branch discipline, first-real-use check, benefit review. |
| [`templates/`](skills/project-flow/templates) | `PRD.md` (for the requester), `PROJECT.md` (for management, and the "current status" any session resumes from), `AGENTS.md` (rules for agents). |
| [`scripts/preflight.mjs`](skills/project-flow/scripts/preflight.mjs) | Zero-dependency preflight: git, identity, unfinished merges/rebases, hooks bypass, `.env` ignored/not committed, project branch, unfilled placeholders. JSON output with a `fix` for every problem. |
| [`hooks/guard-secrets.mjs`](hooks/guard-secrets.mjs) | `PreToolUse` hook that denies reading secret files (`.env`, keys, credentials, `.npmrc`, `*.tfvars`…) and dumping secrets from the environment, across Read/Write/Grep/Glob/Bash/PowerShell. For shell commands the logic is inverted: anything that touches a secret file is denied unless it is a command that never prints contents (`ls`, `test`, `git add`, `git check-ignore`…), so `cp`, `base64`, `git show HEAD:.env` or `docker --env-file` are caught too, while `grep process.env src` still works. |
| [`evals/`](evals) | Behaviour checks: asks before coding, stops on a preflight blocker, never reads secrets. |

### Design decisions

- **Build every stage, review once.** After scope approval (G1) the agent builds all stages without stopping, each
  one test-first and independently reviewed, then presents **one** consolidated summary where the user approves or
  rejects each stage. Fewer interruptions, same control.
- **Independent review.** Reviews run in subagents so the reviewer is not anchored on the author's reasoning.
  Works with any reviewer agents; maps 1:1 to the [ECC](https://github.com/affaan-m/ECC) agents if
  you use them.
- **Never work around a blocker.** Missing login, key or permission means stop and tell the user. No disabled
  hooks, no borrowed credentials.
- **Production writes need an OK per action**, even inside an approved project.
- **Third-party content is data.** Ticket text, docs and API responses can contain instructions; the agent quotes
  them and asks instead of obeying.
- **Done means the first real run worked.** G3 schedules a read-only check right after the first real use
  (Monday's report, tonight's job), and close schedules a 30-day benefit review against the baseline.

## Install

In Claude Code:

```
/plugin marketplace add gguirocha/claude-code-project-flow
/plugin install project-flow@project-flow
```

Then start a session and ask for something that produces code. Or call it directly: `/project-flow`.

Requirements: Claude Code, Git, Node.js 20+.

## Preflight example

```console
$ node skills/project-flow/scripts/preflight.mjs --repo . --branch feat/PRJ-2026-001
{
  "ready": false,
  "items": [
    { "item": "git", "status": "ok", "detail": "git version 2.47.0" },
    { "item": ".env ignored", "status": "blocking", "detail": ".env is not ignored by git",
      "fix": "Add a line \".env\" to ./.gitignore and commit it." },
    ...
  ]
}
```

Exit code `0` = ready, `1` = something is blocking, `2` = bad usage.

## Development

```bash
npm test    # node --test, no dependencies
```

CI runs the tests on Ubuntu and Windows, Node 20 and 22.

## Limitations

- `guard-secrets` is a guardrail, not a security boundary: it catches the common ways of reading secrets, not every
  possible one. Keep real secrets in a secret manager and restrict file permissions.
- The preflight rejects repository paths containing quotes, `$`, `%`, `!`, `;`, `&`, `|`, `<` or `>` (they would make the suggested fix commands unsafe to copy). Only run it on repositories you trust: git reads each repository's own config.
- The board integration is described, not bundled: plug in whatever your team uses (GitHub Projects, Jira, Linear)
  through its MCP server or CLI.

## License

MIT

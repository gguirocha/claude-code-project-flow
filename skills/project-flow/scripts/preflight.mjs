#!/usr/bin/env node
// Preflight for the project-flow skill.
// Checks that git and the project repository are in a state where the flow can run safely, and says exactly
// how to fix anything that is not. Zero dependencies.
//
// Design: every check is a pure function. Anything that touches git or the disk is injected (`runGit`, `exists`,
// `readFile`), so the checks are unit-tested without a real repository. The CLI at the bottom wires the real ones.
//
// Only point it at repositories you trust: git reads the repository's own config when it runs there.
//
// Output: JSON { ready, items: [{ item, status, detail, fix }] }. Exit 0 = ready, 1 = blocking item, 2 = bad usage.
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const OK = "ok";
export const BLOCKING = "blocking";
export const WARNING = "warning";

const entry = (item, status, detail, fix = null) => ({ item, status, detail, fix });

// Paths with quotes, newlines, % or $ would turn the suggested fix into a broken (or dangerous) command.
// Folders whose path contains these characters are rejected (documented limitation in the README).
export const isSafePath = (p) => typeof p === "string" && p.length > 0 && !/["'\r\n%`$!;&|<>]/.test(p);

// Branch names allowed in the suggested commands (git's own rules are wider; this keeps the fix copy-paste safe).
// Must start with a letter or digit so it can never be read as an option (e.g. "-f", "--orphan").
export const isSafeBranch = (b) => typeof b === "string" && /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,99}$/.test(b) && !b.includes("..");

export function checkGit({ runGit }) {
  const r = runGit(["--version"]);
  return r.ok
    ? entry("git", OK, r.out.split("\n")[0].trim())
    : entry("git", BLOCKING, "git not found", "Install Git (https://git-scm.com) and open a new session.");
}

export function checkIdentity({ runGit, repo }) {
  const args = repo ? ["-C", repo] : [];
  const name = runGit([...args, "config", "user.name"]);
  const email = runGit([...args, "config", "user.email"]);
  return name.ok && name.out.trim() && email.ok && email.out.trim()
    ? entry("git identity", OK, "user.name and user.email are set")
    : entry("git identity", BLOCKING, "user.name / user.email not set",
      'Run: git config --global user.name "Your Name" and git config --global user.email "you@example.com".');
}

export function checkRepo({ runGit, exists, readFile, repo, branch }) {
  const items = [];
  if (!isSafePath(repo)) {
    return [entry("repository", BLOCKING, "invalid repository path", "Pass --repo with a folder path without quotes or newlines.")];
  }
  if (!exists(repo)) {
    return [entry("repository", BLOCKING, `folder not found: ${repo}`, "Create the folder or pass the right --repo.")];
  }
  const top = runGit(["-C", repo, "rev-parse", "--show-toplevel"]);
  if (!top.ok) {
    return [entry("repository", BLOCKING, "folder is not a git repository",
      `Run: git -C "${repo}" init, then commit "chore: open project".`)];
  }
  items.push(entry("repository", OK, "git repository found"));

  const gitDir = runGit(["-C", repo, "rev-parse", "--absolute-git-dir"]);
  const g = gitDir.ok ? gitDir.out.trim() : path.join(repo, ".git");
  const pending = ["rebase-merge", "rebase-apply", "MERGE_HEAD", "index.lock"].find((f) => exists(path.join(g, f)));
  if (pending) {
    items.push(entry("unfinished git operation", BLOCKING, `a ${pending} is in progress`,
      pending === "index.lock"
        ? "Close other programs using this repository; if none is, delete .git/index.lock."
        : `Finish or abort it (see git -C "${repo}" status).`));
  }

  // Hooks are part of the safety net (secret scanning, tests). A configured hooksPath silently replaces them.
  // Only persisted config counts (local/global), not one-off -c flags.
  const diverted = ["--local", "--global"].filter((scope) => {
    const hp = runGit(["-C", repo, "config", scope, "--get", "core.hooksPath"]);
    return hp.ok && hp.out.trim();
  });
  if (diverted.length) {
    items.push(entry("git hooks", WARNING,
      `core.hooksPath is set (${diverted.map((s) => s.slice(2)).join(", ")}): repository hooks may be ignored`,
      "Make sure the configured hooks folder includes your secret scanning; otherwise unset core.hooksPath."));
  }

  // .env must never be committed.
  const ignored = runGit(["-C", repo, "check-ignore", "-q", ".env"]);
  if (!ignored.ok) {
    items.push(entry(".env ignored", BLOCKING, ".env is not ignored by git",
      `Add a line ".env" to ${path.join(repo, ".gitignore")} and commit it.`));
  } else {
    items.push(entry(".env ignored", OK, ".env is git-ignored"));
  }
  const tracked = runGit(["-C", repo, "ls-files", "--error-unmatch", ".env"]);
  if (tracked.ok) {
    items.push(entry(".env tracked", BLOCKING, ".env is already committed",
      `Run git -C "${repo}" rm --cached .env, commit, and rotate every secret it contained.`));
  }

  if (branch !== undefined) {
    if (!isSafeBranch(branch)) {
      items.push(entry("project branch", BLOCKING, "invalid branch name", "Use a name like feat/PRJ-2026-001."));
    } else {
      // symbolic-ref also works on a fresh repository with no commits yet (rev-parse HEAD fails there).
      const cur = runGit(["-C", repo, "symbolic-ref", "--short", "-q", "HEAD"]);
      const current = cur.ok ? cur.out.trim() : "";
      items.push(current === branch
        ? entry("project branch", OK, `on ${branch}`)
        : entry("project branch", BLOCKING, `on "${current || "unknown"}", expected "${branch}"`,
          `Run: git -C "${repo}" switch ${branch} (or git switch -c ${branch} to create it).`));
    }
  }

  // Templates were filled in? Missing docs are a warning: the "open" step creates them.
  for (const doc of ["docs/PRD.md", "docs/PROJECT.md", "AGENTS.md"]) {
    if (!exists(path.join(repo, doc))) {
      items.push(entry(`document ${doc}`, WARNING, "not created yet", "Created by the project-flow skill when the project opens."));
    } else {
      let text = "";
      try { text = readFile(path.join(repo, doc)); } catch { /* unreadable counts as empty */ }
      items.push(/\{\{[^}]+\}\}/.test(text)
        ? entry(`document ${doc}`, WARNING, "still has {{placeholders}}", "Fill them in or mark the gap as TBD with an owner.")
        : entry(`document ${doc}`, OK, "present"));
    }
  }
  return items;
}

export function preflight(deps, { repo, branch } = {}) {
  const items = [checkGit(deps)];
  if (items[0].status === OK) {
    // Read identity from the repo only if it exists; otherwise the global config (the repo check reports the folder).
    const usableRepo = repo !== undefined && isSafePath(repo) && deps.exists(repo) ? repo : undefined;
    items.push(checkIdentity({ ...deps, repo: usableRepo }));
    if (repo !== undefined) items.push(...checkRepo({ ...deps, repo, branch }));
  }
  return { ready: !items.some((i) => i.status === BLOCKING), items };
}

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--repo" || a === "--branch") {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      out[a.slice(2)] = v;
      i++;
    } else if (a === "--help" || a === "-h") {
      out.help = true;
    } else {
      throw new Error(`unknown option: ${a}`);
    }
  }
  return out;
}

// ---------- CLI ----------
const realDeps = {
  runGit: (args) => {
    const r = spawnSync("git", args, { encoding: "utf8", timeout: 15000, windowsHide: true });
    return { ok: r.status === 0, out: (r.stdout || "").toString() };
  },
  exists: (p) => fs.existsSync(p),
  readFile: (p) => fs.readFileSync(p, "utf8"),
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`${e.message}\nUsage: node preflight.mjs [--repo <folder>] [--branch <feat/PRJ-YYYY-NNN>]`);
    process.exit(2);
  }
  if (opts.help) {
    console.log("Usage: node preflight.mjs [--repo <folder>] [--branch <feat/PRJ-YYYY-NNN>]");
    process.exit(0);
  }
  const result = preflight(realDeps, { repo: opts.repo ? path.resolve(opts.repo) : undefined, branch: opts.branch });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ready ? 0 : 1);
}

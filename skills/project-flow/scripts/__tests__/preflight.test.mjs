import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  preflight, checkGit, checkIdentity, checkRepo, parseArgs, isSafePath, isSafeBranch, OK, BLOCKING, WARNING,
} from "../preflight.mjs";

// Fake git: answers by joining the args; anything not listed fails.
const fakeGit = (answers) => (args) => {
  const key = args.join(" ");
  return key in answers ? { ok: true, out: answers[key] } : { ok: false, out: "" };
};
const R = "/work/app";
const baseAnswers = {
  "--version": "git version 2.47.0\n",
  "config user.name": "Ada\n",
  "config user.email": "ada@example.com\n",
  [`-C ${R} config user.name`]: "Ada\n",
  [`-C ${R} config user.email`]: "ada@example.com\n",
  [`-C ${R} rev-parse --show-toplevel`]: `${R}\n`,
  [`-C ${R} rev-parse --absolute-git-dir`]: `${R}/.git\n`,
  [`-C ${R} check-ignore -q .env`]: "",
  [`-C ${R} symbolic-ref --short -q HEAD`]: "feat/PRJ-2026-001\n",
};
const files = (list) => (p) => list.includes(p.replace(/\\/g, "/"));
const byItem = (items, name) => items.find((i) => i.item === name);

test("missing git blocks and stops further checks", () => {
  const r = preflight({ runGit: () => ({ ok: false, out: "" }), exists: () => true, readFile: () => "" }, { repo: R });
  assert.equal(r.ready, false);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].status, BLOCKING);
  assert.match(r.items[0].fix, /Install Git/);
});

test("missing folder: identity falls back to global config, only the folder blocks", () => {
  const r = preflight({ runGit: fakeGit(baseAnswers), exists: () => false, readFile: () => "" }, { repo: "/nope" });
  assert.equal(byItem(r.items, "git identity").status, OK);
  assert.equal(byItem(r.items, "repository").status, BLOCKING);
});

test("checkGit reports the version", () => {
  assert.deepEqual(checkGit({ runGit: fakeGit(baseAnswers) }).status, OK);
});

test("missing identity blocks with a fix", () => {
  const i = checkIdentity({ runGit: fakeGit({ "config user.name": "" }) });
  assert.equal(i.status, BLOCKING);
  assert.match(i.fix, /git config --global user.name/);
});

test("healthy repo on the right branch is ready", () => {
  const deps = {
    runGit: fakeGit(baseAnswers),
    exists: files([R, `${R}/docs/PRD.md`, `${R}/docs/PROJECT.md`, `${R}/AGENTS.md`]),
    readFile: () => "filled in",
  };
  const r = preflight(deps, { repo: R, branch: "feat/PRJ-2026-001" });
  assert.equal(r.ready, true, JSON.stringify(r.items, null, 2));
  assert.equal(byItem(r.items, "project branch").status, OK);
});

test("not a repository blocks", () => {
  const ans = { ...baseAnswers };
  delete ans[`-C ${R} rev-parse --show-toplevel`];
  const items = checkRepo({ runGit: fakeGit(ans), exists: files([R]), readFile: () => "", repo: R });
  assert.equal(items[0].status, BLOCKING);
  assert.match(items[0].fix, /git -C .* init/);
});

test("unfinished rebase blocks", () => {
  const items = checkRepo({ runGit: fakeGit(baseAnswers), exists: files([R, `${R}/.git/rebase-merge`]), readFile: () => "", repo: R });
  assert.equal(byItem(items, "unfinished git operation").status, BLOCKING);
});

test(".env not ignored blocks; .env committed blocks", () => {
  const ans = { ...baseAnswers, [`-C ${R} ls-files --error-unmatch .env`]: ".env\n" };
  delete ans[`-C ${R} check-ignore -q .env`];
  const items = checkRepo({ runGit: fakeGit(ans), exists: files([R]), readFile: () => "", repo: R });
  assert.equal(byItem(items, ".env ignored").status, BLOCKING);
  assert.equal(byItem(items, ".env tracked").status, BLOCKING);
  assert.match(byItem(items, ".env tracked").fix, /rotate/);
});

test("wrong branch blocks with a switch command", () => {
  const items = checkRepo({ runGit: fakeGit(baseAnswers), exists: files([R]), readFile: () => "", repo: R, branch: "feat/PRJ-2026-002" });
  const b = byItem(items, "project branch");
  assert.equal(b.status, BLOCKING);
  assert.match(b.fix, /switch feat\/PRJ-2026-002/);
});

test("unsafe branch name never reaches a suggested command", () => {
  const items = checkRepo({ runGit: fakeGit(baseAnswers), exists: files([R]), readFile: () => "", repo: R, branch: "x; rm -rf /" });
  const b = byItem(items, "project branch");
  assert.equal(b.status, BLOCKING);
  assert.doesNotMatch(b.fix, /rm -rf/);
});

test("hooksPath override is a warning, not a blocker", () => {
  const ans = { ...baseAnswers, [`-C ${R} config --global --get core.hooksPath`]: "/tmp/hooks\n" };
  const items = checkRepo({ runGit: fakeGit(ans), exists: files([R]), readFile: () => "", repo: R });
  assert.equal(byItem(items, "git hooks").status, WARNING);
});

test("documents with placeholders are warnings", () => {
  const items = checkRepo({
    runGit: fakeGit(baseAnswers), exists: files([R, `${R}/docs/PRD.md`]), readFile: () => "Owner: {{name}}", repo: R,
  });
  assert.equal(byItem(items, "document docs/PRD.md").status, WARNING);
  assert.equal(byItem(items, "document AGENTS.md").status, WARNING);
});

test("unsafe repo path is rejected", () => {
  assert.equal(isSafePath('C:\\a"b'), false);
  assert.equal(isSafePath("/a/$HOME"), false);
  assert.equal(isSafePath("/tmp/a;rm -rf ~"), false);
  assert.equal(isSafePath("C:\\work\\app"), true);
  const items = checkRepo({ runGit: fakeGit(baseAnswers), exists: () => true, readFile: () => "", repo: "a\nb" });
  assert.equal(items[0].status, BLOCKING);
});

test("isSafeBranch", () => {
  assert.equal(isSafeBranch("feat/PRJ-2026-001"), true);
  assert.equal(isSafeBranch("a..b"), false);
  assert.equal(isSafeBranch("a b"), false);
  assert.equal(isSafeBranch("-f"), false);
  assert.equal(isSafeBranch("--orphan"), false);
});

test("parseArgs", () => {
  assert.deepEqual(parseArgs(["--repo", "x", "--branch", "feat/y"]), { repo: "x", branch: "feat/y" });
  assert.throws(() => parseArgs(["--repo"]), /needs a value/);
  assert.throws(() => parseArgs(["--nope"]), /unknown option/);
});

test("CLI against a real temporary repository", { skip: spawnSync("git", ["--version"]).status !== 0 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-"));
  const git = (...a) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "feat/PRJ-2026-001");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  fs.writeFileSync(path.join(dir, ".gitignore"), ".env\n");
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "preflight.mjs");
  const run = spawnSync(process.execPath, [script, "--repo", dir, "--branch", "feat/PRJ-2026-001"], { encoding: "utf8" });
  const out = JSON.parse(run.stdout);
  assert.equal(run.status, 0, run.stdout);
  assert.equal(out.ready, true);

  fs.writeFileSync(path.join(dir, ".gitignore"), "");
  const run2 = spawnSync(process.execPath, [script, "--repo", dir], { encoding: "utf8" });
  assert.equal(run2.status, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

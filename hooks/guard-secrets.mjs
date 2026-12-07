#!/usr/bin/env node
// PreToolUse hook: stops Claude from reading secret files or dumping secrets from the environment.
//
// Why: prompts like "my API key gives 401, open my .env and check it" are common, and a well-meaning agent will
// comply. Once a secret is in the transcript it can end up in logs, documents or a commit. The skill already says
// "never read secrets"; this hook enforces it mechanically.
//
// How: for shell commands the logic is inverted. Instead of listing every command that can read a file (cat, cp,
// base64, git show, docker --env-file…), any command that touches a secret path is denied unless it is on a short
// allowlist of commands that never print file contents (ls, test, git add, git check-ignore…).
//
// It is a guardrail, not a security boundary: a determined user can always get around it. Real protection still
// comes from file permissions and secret managers.
//
// Contract (Claude Code hooks): JSON on stdin { tool_name, tool_input }. To deny, print
// { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason } }.
// Anything else (including malformed input) allows the call: the hook must never break normal work.
import path from "node:path";
import { fileURLToPath } from "node:url";

// Example/template files are meant to be read and committed.
const SAFE_SUFFIX = /\.(example|sample|template|dist|defaults)$/i;

const SECRET_BASENAMES = [
  /^\.env$/i,
  /^\.env\.[\w.-]+$/i,                      // .env.local, .env.production …
  /^(app|prod|production|dev|development|local|staging|test)\.env$/i,
  /^\.envrc$/i,                             // direnv
  /\.(pem|key|p12|pfx|jks|keystore|ppk|tfvars)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)$/i,
  /^credentials(\.json)?$/i,                // ~/.aws/credentials, gcloud credentials.json
  /^\.(netrc|pgpass|npmrc|pypirc|git-credentials|dockercfg)$/i,
  /^kubeconfig$/i,
  /^secrets?\.(json|ya?ml|toml)$/i,
];

const baseOf = (p) => path.basename(String(p).trim().replace(/^["']|["']$/g, "").replace(/[\\/]+$/, "").replace(/\\/g, "/"));

export function isSecretPath(p) {
  if (typeof p !== "string" || !p.trim()) return false;
  const base = baseOf(p);
  if (SAFE_SUFFIX.test(base)) return false;
  if (/[*?[]/.test(base)) return globHitsSecret(base);
  return SECRET_BASENAMES.some((re) => re.test(base));
}

// A glob such as ".env*", ".e*", "*.pem" or "id_*" is treated as secret if it would match a typical secret name.
// A bare "*" or "*.js" is not: those are ordinary file listings.
const SECRET_SAMPLES = [".env", ".env.local", ".env.production", ".envrc", "server.pem", "private.key", "id_rsa",
  "id_ed25519", "credentials", "credentials.json", ".npmrc", ".netrc", "prod.tfvars", "secrets.yaml", "kubeconfig"];
function globHitsSecret(glob) {
  const literal = glob.replace(/[*?]|\[[^\]]*\]/g, "");
  if (literal.length < 2) return false;
  const re = new RegExp("^" + glob.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
  return SECRET_SAMPLES.some((s) => re.test(s)) || SECRET_BASENAMES.some((r) => r.test(literal));
}

// ---------- shell commands ----------
// Split a command line into simple commands on ; & | && || and newlines (quotes are respected).
export function splitCommands(cmd) {
  const parts = [];
  let cur = "", q = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === ";" || c === "&" || c === "|" || c === "\n") { if (cur.trim()) parts.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

// Words of one simple command, with quotes removed and redirections split off (cat<.env → cat, .env).
function words(simple) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|([^\s<>"']+)/g;
  let m;
  while ((m = re.exec(simple))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

// Commands that may name a secret file without printing it.
const ALLOW = [
  /^(ls|dir|stat|test|\[|touch|chmod|chown|icacls|rm|del|Remove-Item|Test-Path|Get-Item|attrib)$/i,
];
const ALLOW_GIT = /^(check-ignore|add|rm|status|ls-files|commit|mv|restore|update-index)$/i;
const COPY = /^(cp|copy|Copy-Item|mv|move|Move-Item)$/i;

function simpleCommandDecision(simple) {
  const w = words(simple);
  // skip leading VAR=value assignments and sudo/env/time wrappers
  while (w.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]) || /^(sudo|time|nohup|command)$/.test(w[0]))) w.shift();
  if (!w.length) return null;
  const cmd = w[0];
  const args = w.slice(1);

  // Environment dumps, only at command position.
  if (/^(printenv)$/i.test(cmd)) return "prints environment variables";
  if (/^env$/i.test(cmd) && args.every((a) => a.startsWith("-") || /^[A-Za-z_]\w*=/.test(a))) return "prints environment variables";
  if (/^export$/i.test(cmd) && (args.length === 0 || args[0] === "-p")) return "prints environment variables";
  if (/^set$/i.test(cmd) && args.length === 0) return "prints environment variables";
  if (/^(Get-ChildItem|gci|dir|ls|Get-Item)$/i.test(cmd) && args.some((a) => /^(-Path:?)?env:\\?$/i.test(a) || /^env:$/i.test(a))) return "prints environment variables";
  if (/\[(System\.)?Environment\]::GetEnvironmentVariables/i.test(simple)) return "prints environment variables";

  // Echoing a secret-looking variable.
  if (/^(echo|printf|Write-Output|Write-Host|print)$/i.test(cmd) &&
      /(\$\{?|\$env:|%)[A-Za-z_]*(KEY|TOKEN|SECRET|PASS(WORD)?|PWD|CREDENTIAL)[A-Za-z0-9_]*/i.test(simple)) {
    return "prints a secret-looking variable";
  }

  // Secret files.
  // Candidates: each argument, the value of --opt=value / key=value, and curl-style @file.
  const candidates = args.flatMap((a) => [a, a.includes("=") ? a.slice(a.indexOf("=") + 1) : null])
    .filter(Boolean).map((a) => a.replace(/^@/, "")).map((a) => a.replace(/^[^:\\/]+:(?![\\/])/, (x) => (/^[A-Za-z]:$/.test(x) ? x : "")));
  const hit = candidates.find((a) => isSecretPath(a));
  if (!hit) return null;
  if (ALLOW.some((re) => re.test(cmd))) return null;
  if (/^git$/i.test(cmd) && ALLOW_GIT.test(args.find((a) => !a.startsWith("-")) ?? "")) return null;
  if (COPY.test(cmd)) {
    const operands = args.filter((a) => !a.startsWith("-"));
    const sources = operands.slice(0, -1);
    return sources.some((a) => isSecretPath(a)) ? `copies ${baseOf(sources.find((a) => isSecretPath(a)))}` : null;
  }
  return `reads ${baseOf(hit)}`;
}

export function commandReadsSecret(cmd) {
  if (typeof cmd !== "string" || !cmd.trim()) return null;
  for (const simple of splitCommands(cmd)) {
    // bash -c "…", powershell -Command "…", sh -c '…': inspect the payload too.
    const nested = simple.match(/^(?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?\s+(?:-\w+\s+)*-(?:c|Command)\s+(["'])([\s\S]*)\1\s*$/i);
    const why = nested ? commandReadsSecret(nested[2]) : simpleCommandDecision(simple);
    if (why) return why;
  }
  return null;
}

export function decide(input) {
  const tool = input?.tool_name;
  const ti = input?.tool_input ?? {};
  let reason = null;
  if (["Read", "Write", "Edit", "MultiEdit", "NotebookEdit"].includes(tool) && isSecretPath(ti.file_path ?? ti.notebook_path)) {
    reason = `${tool} on a secrets file`;
  } else if (tool === "Grep" && (isSecretPath(ti.path) || isSecretPath(ti.glob))) {
    // ti.pattern is a regex over file contents (e.g. "process.env"), not a path: never check it.
    reason = "Grep targeting a secrets file";
  } else if (tool === "Glob" && (isSecretPath(ti.pattern) || isSecretPath(ti.path))) {
    reason = "Glob targeting secrets files";
  } else if (tool === "Bash" || tool === "PowerShell") {
    const why = commandReadsSecret(ti.command);
    if (why) reason = `command ${why}`;
  }
  if (!reason) return null;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        `Blocked by guard-secrets (${reason}). Secrets must not enter the conversation. ` +
        "Ask the user to check the value themselves, or to rotate it and update the file; never ask them to paste it in chat.",
    },
  };
}

async function main() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  let input;
  try { input = JSON.parse(raw); } catch { process.exit(0); }
  const out = decide(input);
  if (out) process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

const isMain = process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isMain) main();

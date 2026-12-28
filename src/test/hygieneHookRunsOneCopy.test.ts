/*
 * GUARD (2026-12-25): sessions that start together run ONE copy of each
 * background job in .claude/hooks/git-hygiene.sh, not one each.
 *
 * Six sessions started together, each saw the same old stranded.json, and six
 * stranded-work scans ran at once for over 16 minutes until the 8 GB Mac ran
 * out of memory. The weekly jobs had the same gap (look at the stamp, then
 * touch it) and the every-session housekeeping had no check at all.
 *
 * Runs the REAL hook three times at once with a temporary HOME and stub
 * node/git/npm. Each stub notes its start and then waits, so every copy that
 * was going to start has started before any finishes. The `touch` stub is slow
 * on purpose: it holds the look-then-touch gap open.
 */
// @mutate .claude/hooks/git-hygiene.sh |   mkdir "$1" 2>/dev/null && { echo "$2" >"$1/pid"; return 0; } |   mkdir -p "$1" 2>/dev/null && { echo "$2" >"$1/pid"; return 0; }
// @mutate .claude/hooks/git-hygiene.sh |     trap 'rm -rf "$lock"' EXIT |     :
// @mutate .claude/hooks/git-hygiene.sh |   lock_is_abandoned "$1" \|\| return 1 |   return 1
// @mutate .claude/hooks/git-hygiene.sh |   [ -n "$(find "$1" -maxdepth 0 -mmin +120 2>/dev/null)" ] \|\| return 1 |   :
// @mutate .claude/hooks/git-hygiene.sh | in *git-hygiene*) return 1 ;; esac | in *git-hygiene*) return 0 ;; esac
// @mutate .claude/hooks/git-hygiene.sh | run_once housekeeping housekeeping | housekeeping >/dev/null 2>&1 &
// @mutate .claude/hooks/git-hygiene.sh |     if [ -n "$secret" ]; then |     if false; then
// @mutate .claude/hooks/git-hygiene.sh | .lh-b-ws .lh-ota " | .lh-b-ws "
// @mutate .claude/hooks/git-hygiene.sh | -- docs scripts .claude | -- scripts .claude
// @mutate .claude/hooks/git-hygiene.sh |   [ -n "$named" ] \|\| { | true \|\| {
// @mutate scripts/prune-git-hygiene.mjs |     closeSync(openSync(LOCK, "wx")); |     closeSync(openSync(LOCK, "w"));
// @mutate scripts/lib/strandedContent.mjs | lines.add(ownCopy(s)); | lines.add(s);
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readdirSync } from "./helpers/trackedFiles";

const REPO = process.cwd();
const HOOKS = resolve(REPO, ".claude/hooks");
const HOOK = join(HOOKS, "git-hygiene.sh");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let root = "", home = "", project = "", bin = "", state = "";
const started = () => (existsSync(join(root, "started")) ? readFileSync(join(root, "started"), "utf8").split("\n").filter(Boolean) : []);
const count = (job: string) => started().filter((l) => l === job).length;
const locks = () => readdirSync(state).filter((f) => f.includes(".lock"));
const release = () => writeFileSync(join(root, "release"), "");
const stub = (name: string, body: string) => {
  writeFileSync(join(bin, name), `#!/bin/bash\nroot='${root}'\nnote() { echo "$1" >>"$root/started"; for _ in $(seq 200); do [ -e "$root/release" ] && return; sleep 0.1; done; }\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 150; i++) { if (ok()) return; await sleep(100); }
  throw new Error(`timed out waiting for ${what}; started: ${started().join(", ")}; locks: ${locks().join(", ")}`);
}
function runHook() {
  return new Promise<{ code: number | null; ms: number }>((done, fail) => {
    const t = Date.now();
    const p = spawn("/bin/bash", [HOOK], {
      cwd: project, stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, CLAUDE_PROJECT_DIR: project },
    });
    p.stdout.resume(); p.stderr.resume();
    p.on("error", fail);
    // "close" also waits for the pipes: a job still holding the hook's output would hold up a session start.
    p.on("close", (code) => done({ code, ms: Date.now() - t }));
  });
}
const JOBS = ["stranded-scan", "disk-cleanup", "branch-backup", "housekeeping", "pile-up"];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "lh-hook-once-"));
  home = join(root, "home"); project = join(root, "project"); bin = join(root, "bin"); state = join(home, ".lh-hygiene");
  for (const d of [state, bin, join(project, "scripts")]) mkdirSync(d, { recursive: true });
  for (const f of ["prune-git-hygiene.mjs", "stranded-work.mjs"]) writeFileSync(join(project, "scripts", f), "");
  stub("node", `case "$1" in *stranded-work.mjs) note stranded-scan; echo '{}' >"$4" ;; esac`);
  stub("npm", "note disk-cleanup");
  stub("git", `case "$1 $2" in "bundle create") note branch-backup ;; "fetch -q") note housekeeping ;; "grep -h") note pile-up ;; esac`);
  stub("touch", `sleep 0.5; exec /usr/bin/touch "$@"`);
});
afterEach(async () => {
  release();
  try { await until(() => locks().length === 0, "jobs to finish"); } catch { /* a planted lock: nothing is running */ }
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

describe("git-hygiene.sh runs one copy of each background job", () => {
  it("three sessions starting together start each job once, and none of them waits", async () => {
    const runs = await Promise.all([runHook(), runHook(), runHook()]);
    for (const r of runs) { expect(r.code).toBe(0); expect(r.ms).toBeLessThan(5000); }
    await until(() => JOBS.every((j) => count(j) > 0), "every job to start");
    await sleep(1500);
    expect(Object.fromEntries(JOBS.map((j) => [j, count(j)]))).toEqual(Object.fromEntries(JOBS.map((j) => [j, 1])));
    release();
    await until(() => locks().length === 0, "every lock to be released");
    // The report and the stamps are fresh now: a later session repeats none of those jobs.
    expect((await runHook()).code).toBe(0);
    await until(() => count("housekeeping") === 2, "the next session's housekeeping");
    await sleep(1000);
    for (const j of JOBS.filter((x) => x !== "housekeeping")) expect(count(j), j).toBe(1);
  }, 60_000);

  const plantLock = (hoursOld: number, pid: number) => {
    const lock = join(state, "stranded-scan.lock");
    mkdirSync(lock);
    writeFileSync(join(lock, "pid"), `${pid}\n`);
    const at = new Date(Date.now() - hoursOld * 3600_000);
    utimesSync(lock, at, at);
  };
  it("clears a lock a crash left over 2 hours ago", async () => {
    plantLock(3, 2 ** 30);
    await Promise.all([runHook(), runHook(), runHook()]);
    await until(() => count("stranded-scan") > 0, "the scan");
    await sleep(1000);
    expect(count("stranded-scan")).toBe(1);
  }, 60_000);

  it("leaves a young lock alone", async () => {
    plantLock(1, 2 ** 30);
    await runHook();
    await until(() => count("housekeeping") === 1, "the other jobs");
    await sleep(1000);
    expect(count("stranded-scan")).toBe(0);
    rmSync(join(state, "stranded-scan.lock"), { recursive: true });
  }, 60_000);

  it("never clears the lock of a scan that is still running, however old", async () => {
    await runHook();
    await until(() => count("stranded-scan") === 1, "the first scan");
    const at = new Date(Date.now() - 3 * 3600_000);
    utimesSync(join(state, "stranded-scan.lock"), at, at);
    await runHook();
    await sleep(1500);
    expect(count("stranded-scan")).toBe(1);
  }, 60_000);

  it("every background job in .claude/hooks goes through run_once, or is the prune script with its own lock", () => {
    const jobs: string[] = [];
    const hooks = readdirSync(HOOKS).filter((x) => x.endsWith(".sh"));
    expect(hooks.length).toBeGreaterThan(1);
    for (const f of hooks) {
      for (const line of readFileSync(join(HOOKS, f), "utf8").split("\n")) {
        if (line.trimStart().startsWith("#")) continue;
        if (/(^|[^&>])&\s*(\)|$)/.test(line) || /\b(nohup|disown|setsid)\b/.test(line)) jobs.push(`${f}: ${line.trim()}`);
      }
    }
    expect(jobs).toEqual([
      `git-hygiene.sh: ) >>"$HOME/.lh-hygiene/hygiene.log" 2>&1 </dev/null &`, // run_once itself
      `git-hygiene.sh: (cd "$dir" && nohup node "$script" --auto >>"$HOME/.lh-hygiene/hygiene.log" 2>&1 </dev/null &) >/dev/null 2>&1`,
    ]);
    const calls = readFileSync(HOOK, "utf8").match(/^run_once \S+ \S+$/gm) ?? [];
    expect(calls.map((c) => c.split(" ")[1]).sort()).toEqual([...JOBS].sort());
  });

  it("prune-git-hygiene.mjs --auto stops at once while another copy holds its lock", () => {
    const prune = () => execFileSync(process.execPath, [resolve(REPO, "scripts/prune-git-hygiene.mjs"), "--auto", "--no-fetch"], {
      cwd: project, stdio: "ignore", env: { ...process.env, HOME: home, LH_HYGIENE_DIR: state, GIT_CEILING_DIRECTORIES: root },
    });
    writeFileSync(join(state, "lock"), "");
    prune();
    expect(existsSync(join(state, "last-run"))).toBe(false); // the stamp is written only by a copy that got the lock
    rmSync(join(state, "lock"));
    prune();
    expect(existsSync(join(state, "last-run"))).toBe(true);
    expect(existsSync(join(state, "lock"))).toBe(false);
  }, 60_000);
});

describe("the pile-up step deletes scratch, never a key", () => {
  const old = (folder: string, file: string) => {
    mkdirSync(join(home, folder, "sub"), { recursive: true });
    writeFileSync(join(home, folder, "sub", file), "x");
    const at = new Date(Date.now() - 30 * 24 * 3600_000);
    for (const p of [join(home, folder, "sub", file), join(home, folder, "sub"), join(home, folder)]) utimesSync(p, at, at);
  };
  const left = () => readdirSync(home).filter((f) => f.startsWith(".lh-") && f !== ".lh-hygiene" && f !== ".lh-backups").sort();
  const log = () => readFileSync(join(state, "hygiene.log"), "utf8");
  const realGit = (...docs: string[]) => {
    rmSync(join(bin, "git"));
    execFileSync("git", ["init", "-q"], { cwd: project });
    mkdirSync(join(project, "docs"));
    for (const d of docs) writeFileSync(join(project, "docs", "TOOLS.md"), d);
    execFileSync("git", ["add", "-A"], { cwd: project });
    release();
  };
  const finish = async () => {
    await runHook();
    await until(() => log().includes("pile-up:") && locks().length === 0, "the pile-up step");
    await sleep(1000); // a hook without locks may still be deleting
  };

  it("keeps old folders that hold a key, and any folder docs/ names; removes plain scratch", async () => {
    const SECRETS = ["a.pem", "b.p8", "c.P12", "d.key", ".env.local", "client-secret.json", "credentials.json"];
    SECRETS.forEach((f, i) => old(`.lh-holds-${i}`, f));
    old(".lh-ota", "notes.txt"); // kept by name, whatever is in it
    old(".lh-docs-only", "notes.txt");
    old(".lh-scratch", "notes.txt");
    realGit("The tool keeps its state in ~/.lh-docs-only\n");
    await finish();
    expect(left()).toEqual([".lh-docs-only", ...SECRETS.map((_, i) => `.lh-holds-${i}`), ".lh-ota"]);
    expect(log().match(/holds keys or secrets; NOT deleted/g)).toHaveLength(SECRETS.length);
  }, 60_000);

  it("keeps an old .lh-ota with the signing key", async () => {
    old(".lh-ota", "ota-signing-key.pem");
    old(".lh-scratch", "notes.txt");
    realGit("The tool keeps its state in ~/.lh-docs-only\n");
    await finish();
    expect(left()).toEqual([".lh-ota"]);
  }, 60_000);

  it("deletes nothing when the repo's folder names cannot be read", async () => {
    old(".lh-scratch", "notes.txt");
    release(); // the stub git answers nothing
    await finish();
    expect(left()).toEqual([".lh-scratch"]);
  }, 60_000);
});

describe("the scan's index of main holds its lines, not the git output they were cut from", () => {
  it("80 MB of git output with ten lines worth keeping leaves under 20 MB behind", () => {
    const lib = pathToFileURL(resolve(REPO, "scripts/lib/strandedContent.mjs")).href;
    const script = `
      const { buildMainIndex } = await import(${JSON.stringify(lib)});
      let n = 0;
      const git = (a) => a[0] === "ls-tree"
        ? Array.from({ length: 4000 }, (_, i) => "src/f" + i + ".ts").join("\\n")
        : Buffer.from("short\\n".repeat(1.4e6) + "export const uniqueLineNumber" + n++ + " = true;\\n").toString("utf8");
      const index = buildMainIndex(git, "main");
      await new Promise((r) => setTimeout(r, 50));
      gc(); gc();
      const m = process.memoryUsage();
      console.log(JSON.stringify({ lines: index.size, mb: (m.heapUsed + m.external) / 1048576 }));`;
    const out = JSON.parse(execFileSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], { encoding: "utf8" }));
    expect(out.lines).toBe(10);
    expect(out.mb).toBeLessThan(20);
  }, 60_000);
});

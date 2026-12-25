/**
 * #5338: three edge functions removed from the repo on 2026-12-24 kept running
 * on prod, because functions-deploy.yml never removes one. The list in
 * supabase/retired-functions.json is deleted by scripts/delete-retired-functions.mjs.
 * This runs the real script against a stub API and pins what it must refuse,
 * and runs the wait script that keeps it from deleting before the migrations are
 * on prod or while an older functions-deploy could put a function back.
 */
// @mutate scripts/delete-retired-functions.mjs |     if (inRepo.has(name)) out.push(`${name} is still in supabase/functions/`); |
// @mutate scripts/delete-retired-functions.mjs |   return retired.map((e) => e.name).filter((n) => d.has(n)); |   return [...d];
// @mutate scripts/delete-retired-functions.mjs |     return left.length ? 1 : 0; |     return 0;
// @mutate scripts/delete-retired-functions.mjs | /^[A-Za-z0-9_-]+$/ | /^[A-Za-z0-9_-]+/
// @mutate scripts/delete-retired-functions.mjs | if (typeof e.reason !== "string" \|\| !e.reason.trim()) | if (false)
// @mutate scripts/delete-retired-functions.mjs |       } catch (e) {\n        console.log(`DELETE | } catch (e) {\n        throw e;\n        console.log(`DELETE
// @mutate scripts/ci/wait-retired-functions-ready.mjs |   if (own && running(own)) return | if (false) return
// @mutate scripts/ci/wait-retired-functions-ready.mjs |   if (own && !passed(own) && own.conclusion !== "cancelled") return | if (false) return
// @mutate scripts/ci/wait-retired-functions-ready.mjs |   if (!own && waited < RUN_APPEARS_SECONDS) return | if (false) return
// @mutate scripts/ci/wait-retired-functions-ready.mjs |   if (!covering.some(passed)) { | if (false) {
// @mutate scripts/ci/wait-retired-functions-ready.mjs |   if (earlier) return | if (false) return
// @mutate scripts/ci/wait-retired-functions-ready.mjs |       if (d.action === "stop") return stop(why); | if (d.action === "stop") return 0;
// @mutate scripts/ci/wait-retired-functions-ready.mjs |     if (waited + poll > budget) return stop( | if (waited + poll > budget) return 0 && stop(
// @mutate .github/workflows/retired-functions.yml |         run: node scripts/ci/wait-retired-functions-ready.mjs | run: echo skipped
// @mutate .github/workflows/retired-functions.yml |       - "scripts/lib/apiBase.mjs"\n |
import { afterEach, describe, expect, it } from "vitest";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
// @ts-expect-error - plain .mjs tool script, no types
import { RUN_APPEARS_SECONDS, decide } from "../../scripts/ci/wait-retired-functions-ready.mjs";
// @ts-expect-error - plain .mjs tool script, no types
import { refusals, toDelete } from "../../scripts/delete-retired-functions.mjs";

const ROOT = resolve(__dirname, "../..");
const { retired } = JSON.parse(readFileSync(resolve(ROOT, "supabase/retired-functions.json"), "utf8")) as {
  retired: Array<{ name: string; removedIn?: string; neverInRepo?: boolean; reason?: string; approved: string }>;
};
const DIRS = readdirSync(resolve(ROOT, "supabase/functions"));
const ok = { name: "old-fn", removedIn: "bb415bad0e", approved: "owner" };

let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  server = undefined;
});

/** Runs the real script against a stub holding `deployed`; `stuck` names answer 500 to DELETE, `dropped` ones hang up. */
async function run(deployed: string[], stuck: string[] = [], dropped: string[] = []) {
  const live = new Set(deployed);
  const deleted: string[] = [];
  server = createServer((req, res) => {
    const slug = (req.url ?? "").split("/functions/")[1];
    if (req.method === "DELETE" && slug) {
      if (dropped.includes(slug)) return void req.socket.destroy();
      if (stuck.includes(slug)) res.statusCode = 500;
      else {
        live.delete(slug);
        deleted.push(slug);
      }
      return res.end("{}");
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify([...live].map((s) => ({ slug: s }))));
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const code = await new Promise<number>((r) =>
    execFile(
      process.execPath,
      ["scripts/delete-retired-functions.mjs"],
      { cwd: ROOT, env: { ...process.env, SUPABASE_ACCESS_TOKEN: "stub", SUPABASE_PROJECT_REF: "stub", LH_SUPABASE_API_BASE: `http://127.0.0.1:${port}` } },
      (e) => r(e ? Number(e.code) : 0),
    ),
  );
  return { code, deleted: deleted.sort() };
}

describe("retired edge functions are deleted from prod", () => {
  const names = retired.map((r) => r.name).sort();

  it("the committed list is usable: nothing on it still has source", () => {
    expect(names.length).toBeGreaterThan(2);
    expect(refusals(retired, DIRS)).toEqual([]);
  });

  it("refuses a function the repo still ships, a bad name, a repeat and a missing approval", () => {
    expect(refusals([{ ...ok, name: "create-payment" }], DIRS)).toEqual(["create-payment is still in supabase/functions/"]);
    expect(refusals([{ ...ok, name: "../secrets" }], DIRS)).toHaveLength(1);
    expect(refusals([ok, ok], DIRS)).toEqual(["old-fn is listed twice"]);
    expect(refusals([{ ...ok, approved: "" }], DIRS)).toEqual(["old-fn names no approval"]);
    expect(refusals([], DIRS)).toHaveLength(1);
  });

  it("takes any name Supabase allows, and nothing that could change the URL path", () => {
    for (const name of ["Old_Fn", "_tmp", "-x", "a1"]) expect(refusals([{ ...ok, name }], DIRS), name).toEqual([]);
    for (const name of ["", ".", "..", "a/b", "a\\b", "a%2fb", "a?b", "a#b", "a b", "a\n"]) {
      expect(refusals([{ ...ok, name }], DIRS), JSON.stringify(name)).toHaveLength(1);
    }
  });

  it("takes neverInRepo with a reason in place of the removing commit", () => {
    const tmp = { name: "tmp-fn", neverInRepo: true, reason: "deployed by hand for a test", approved: "owner" };
    expect(refusals([tmp], DIRS)).toEqual([]);
    expect(refusals([{ ...tmp, reason: " " }], DIRS)).toEqual(["tmp-fn was never in the repo and gives no reason"]);
    expect(refusals([{ ...tmp, neverInRepo: "yes" }], DIRS)).toEqual(["tmp-fn names no commit that removed it"]);
    expect(refusals([{ ...tmp, removedIn: ok.removedIn }], DIRS)).toHaveLength(1);
    expect(refusals([{ ...tmp, approved: "" }], DIRS)).toEqual(["tmp-fn names no approval"]);
    expect(refusals([{ ...tmp, name: "create-payment" }], DIRS)).toEqual(["create-payment is still in supabase/functions/"]);
  });

  it("picks only listed names that prod still has", () => {
    expect(toDelete([ok], ["old-fn", "create-payment"])).toEqual(["old-fn"]);
    expect(toDelete([ok], ["create-payment"])).toEqual([]);
  });

  it("deletes exactly the listed functions and leaves the rest", async () => {
    expect(await run([...names, "create-payment", "stripe-webhook"])).toEqual({ code: 0, deleted: names });
  });

  it("is red when a listed function is still deployed afterwards", async () => {
    const r = await run([...names, "create-payment"], [names[0]]);
    expect(r.code).toBe(1);
    expect(r.deleted).toEqual(names.slice(1));
  });

  it("a DELETE that gets no answer does not stop the others, and is still red", async () => {
    const r = await run([...names, "create-payment"], [], [names[0]]);
    expect(r).toEqual({ code: 1, deleted: names.slice(1) });
  });
});

type Run = { head_sha: string; status: string; conclusion?: string | null };
const done = (head_sha: string, conclusion = "success"): Run => ({ head_sha, status: "completed", conclusion });
const going = (head_sha: string, status = "in_progress"): Run => ({ head_sha, status, conclusion: null });

describe("nothing is deleted before the migrations are on prod", () => {
  // Commits in order: "old", "mig" (the newest migration), "this", "later".
  const order = ["old", "mig", "this", "later"];
  const since = (from: string) => (sha: string) => order.indexOf(sha) >= order.indexOf(from);
  const at = (dbRuns: Run[], fnRuns: Run[] = [], waited = RUN_APPEARS_SECONDS) =>
    decide({ sha: "this", dbRuns, fnRuns, waited, hasMigrations: since("mig"), hasThisCommit: since("this") }).action;

  it("follows this commit's own db-deploy run", () => {
    for (const s of ["queued", "pending", "waiting", "requested", "in_progress"]) expect(at([going("this", s), done("mig")]), s).toBe("wait");
    expect(at([done("this")])).toBe("go");
    for (const c of ["failure", "timed_out", "startup_failure"]) expect(at([done("this", c), done("mig")]), c).toBe("stop");
  });

  it("a push with no db-deploy run goes ahead only once the run has had time to appear", () => {
    expect(at([done("mig")], [], RUN_APPEARS_SECONDS - 1)).toBe("wait");
    expect(at([done("mig")])).toBe("go");
  });

  it("an earlier push's migration that is not on prod holds or stops it", () => {
    expect(at([done("mig", "failure"), done("old")])).toBe("stop");
    expect(at([going("mig"), done("old")])).toBe("wait");
    expect(at([done("old")])).toBe("wait");
    expect(at([])).toBe("wait");
  });

  it("a run cancelled by a newer one is judged by the newer one", () => {
    expect(at([going("later"), done("this", "cancelled")])).toBe("wait");
    expect(at([done("later"), done("this", "cancelled")])).toBe("go");
    expect(at([done("later", "failure"), done("this", "cancelled")])).toBe("stop");
  });

  it("waits for a functions-deploy of an earlier commit, not for this commit's or a later one", () => {
    for (const s of ["queued", "pending", "in_progress"]) expect(at([done("this")], [going("this"), going("old", s)]), s).toBe("wait");
    expect(at([done("this")], [going("later"), going("this"), done("old")])).toBe("go");
  });
});

describe("the wait script, run for real against a stub GitHub", () => {
  let repo = "";
  afterEach(() => rmSync(repo, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT")));

  /** A repo with a migration commit, then this commit; `runs` gets both shas. */
  async function wait(runs: (mig: string, sha: string) => { db: Run[]; fn: Run[] } | null) {
    repo = mkdtempSync(join(tmpdir(), "retired-"));
    const git = (...a: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...a], { cwd: repo, env, encoding: "utf8" }).trim();
    git("init", "-q");
    mkdirSync(join(repo, "supabase/migrations"), { recursive: true });
    writeFileSync(join(repo, "supabase/migrations/1.sql"), "select 1;");
    git("add", ".");
    git("commit", "-qm", "migration");
    const mig = git("rev-parse", "HEAD");
    git("commit", "-qm", "list", "--allow-empty");
    const sha = git("rev-parse", "HEAD");
    const answer = runs(mig, sha);
    server = createServer((req, res) => {
      if (!answer) res.statusCode = 502;
      res.end(JSON.stringify(answer ? { workflow_runs: req.url?.includes("/db-deploy.yml/") ? answer.db : answer.fn } : {}));
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    return new Promise<{ code: number; out: string }>((r) =>
      execFile(
        process.execPath,
        [resolve(ROOT, "scripts/ci/wait-retired-functions-ready.mjs")],
        {
          cwd: repo,
          env: { ...env, GITHUB_REPOSITORY: "o/r", GITHUB_SHA: sha, GITHUB_TOKEN: "stub", LH_GITHUB_API_BASE: `http://127.0.0.1:${port}`, LH_WAIT_BUDGET_SECONDS: "0.3", LH_WAIT_POLL_SECONDS: "0.1" },
        },
        (e, out) => r({ code: e ? Number(e.code) : 0, out }),
      ),
    );
  }

  it("exits 0 when this commit's db-deploy succeeded", async () => {
    expect((await wait((_, sha) => ({ db: [done(sha)], fn: [] }))).code).toBe(0);
  });

  it("exits 1 when it failed", async () => {
    const r = await wait((mig, sha) => ({ db: [done(sha, "failure"), done(mig)], fn: [] }));
    expect(r.code).toBe(1);
    expect(r.out).toContain("did not succeed");
  });

  it("exits 1 when an older functions-deploy never ends, or the runs cannot be read", async () => {
    const r = await wait((mig, sha) => ({ db: [done(sha)], fn: [going(mig)] }));
    expect(r.code).toBe(1);
    expect(r.out).toContain("gave up");
    server?.close();
    rmSync(repo, { recursive: true, force: true });
    const bad = await wait(() => null);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain("could not read the deploy runs");
  });
});

describe("retired-functions.yml", () => {
  const wf = parse(readFileSync(resolve(ROOT, ".github/workflows/retired-functions.yml"), "utf8"));
  const steps = wf.jobs.delete.steps as { uses?: string; run?: string; if?: string; with?: Record<string, unknown>; "continue-on-error"?: unknown }[];

  it("waits before it deletes, with the access, history and time the wait needs", () => {
    const wait = steps.findIndex((s) => s.run === "node scripts/ci/wait-retired-functions-ready.mjs");
    const del = steps.findIndex((s) => s.run === "node scripts/delete-retired-functions.mjs");
    expect(wait).toBeGreaterThan(-1);
    expect(del).toBeGreaterThan(wait);
    for (const s of [steps[wait], steps[del]]) expect([s.if, s["continue-on-error"]]).toEqual([undefined, undefined]);
    expect(steps.find((s) => s.uses?.startsWith("actions/checkout@"))?.with?.["fetch-depth"]).toBe(0);
    expect(wf.permissions).toEqual({ contents: "read", actions: "read" });
    expect(wf.jobs.delete["timeout-minutes"]).toBeGreaterThanOrEqual(60);
  });

  it("runs when the list, the workflow, or any script it uses changes", () => {
    const used = new Set(["supabase/retired-functions.json", ".github/workflows/retired-functions.yml"]);
    const add = (file: string) => {
      if (used.has(file)) return;
      used.add(file);
      const src = readFileSync(resolve(ROOT, file), "utf8");
      for (const m of src.matchAll(/from "(\.[^"]+)"/g)) add(join(file, "..", m[1]));
    };
    for (const s of steps) if (s.run) add(s.run.replace(/^node /, ""));
    expect(used.size).toBeGreaterThanOrEqual(5);
    expect([...used].filter((f) => !existsSync(resolve(ROOT, f)))).toEqual([]);
    expect([...((wf.on ?? wf["true"]).push.paths as string[])].sort()).toEqual([...used].sort());
  });
});

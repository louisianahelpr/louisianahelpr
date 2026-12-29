/**
 * CLASS GUARD (docs/OPEN.md Q743): the shared-accounts lock is a QUEUE, not a
 * last-one-wins slot.
 *
 * Every job driving the shared prod test accounts holds the job-level group
 * `prod-lifecycle-shared-accounts` (Q326, sharedAccountJobsHoldOneLock.test.ts).
 * GitHub keeps ONE pending job per concurrency group and cancels it when a third
 * arrives, so a group alone silently drops runs: e2e-journeys 36215839785,
 * 36215921402 and 36217255758 (2026-09-26) and press-every-control 36297157445
 * (2026-09-27 05:26:28Z, two seconds after loading-states-refresh 36297208529
 * queued behind prod-audit 36290267474). A cancelled run is a hidden red.
 *
 * The fix: every locked job `needs:` a lock-free job that runs
 * scripts/e2e/wait-shared-accounts.mjs, which joins the group only when no job
 * is waiting in it and no older run is ahead. This guard, built from the
 * workflow files themselves, requires that of EVERY locked job, and checks the
 * waiter's own inventory parser against a real YAML parse. It is red on the
 * pre-Q743 tree (nine workflows, none with a waiter): the @mutate lines below
 * re-prove that in the vacuity run.
 */
// @mutate .github/workflows/prod-audit.yml |     needs: [preflight, wait-accounts]\n    if: needs.preflight.outputs.have_accounts == 'true' |     needs: preflight\n    if: needs.preflight.outputs.have_accounts == 'true'
// @mutate .github/workflows/e2e-journeys.yml | if: always() && needs.wait-accounts-webkit.result == 'success' && needs.wait-accounts.result == 'success' && needs.preflight | if: always() && needs.preflight
// @mutate .github/workflows/e2e-journeys.yml |     needs: [preflight, journeys, wait-accounts, wait-accounts-webkit] |     needs: [preflight, journeys, wait-accounts]
// @mutate .github/workflows/e2e-real-backend.yml |     needs: [preflight, prod-lifecycle, wait-accounts, wait-accounts-gift] |     needs: [preflight, prod-lifecycle, wait-accounts]
// @mutate .github/workflows/press-every-control.yml |     timeout-minutes: 350 # waiter, leg 1\n    permissions:\n      actions: read |     timeout-minutes: 350 # waiter, leg 1\n    permissions:\n      actions: none
// @mutate scripts/e2e/wait-shared-accounts.mjs | lockJobs.length < locked.length && !YIELDS_BETWEEN_LEGS.has(run.path) | lockJobs.length < locked.length
// @mutate scripts/e2e/wait-shared-accounts.mjs | /rate limit/i.test(body)) return 5 * 60_000; | false) return 5 * 60_000;
// @mutate scripts/e2e/wait-shared-accounts.mjs |       if (e?.waitMs != null) { |       if (false) {
// @mutate scripts/e2e/wait-shared-accounts.mjs | (DRIVES_ACCOUNTS.has(run.event) \|\| pushDriver) | (DRIVES_ACCOUNTS.has(run.event))
// @mutate scripts/e2e/wait-shared-accounts.mjs |   if (status !== 403 && status !== 429) return null; |   if (status !== 403) return null;
// @mutate .github/workflows/feature-switch-audience.yml |     name: Hidden switches stay hidden from an ordinary account\n    needs: wait-accounts\n |     name: Hidden switches stay hidden from an ordinary account\n
// @mutate scripts/e2e/wait-shared-accounts.mjs | return { go: false, why: `the default branch's workflow list is unreadable | return { go: true, why: `the default branch's workflow list is unreadable
// @mutate scripts/e2e/wait-shared-accounts.mjs |   for (const [p, js] of Object.entries(other)) { |   for (const [p, js] of Object.entries({})) {
// @mutate scripts/e2e/wait-shared-accounts.mjs | if (Object.keys(out).length === 0) throw new Error(`the ${branch} | if (false) throw new Error(`the ${branch}
// @mutate scripts/e2e/wait-shared-accounts.mjs | if (gitBlobSha(local) === e.sha) text = local; | text = local;
// @mutate scripts/e2e/wait-shared-accounts.mjs | const d = await nextDecision(me, inventory, merged, deps); | const d = await nextDecision(me, inventory, inventory, deps);
// @mutate scripts/e2e/wait-shared-accounts.mjs |   const first = yieldsTo(me, runs, inventory); |   const first = null;
// @mutate scripts/e2e/wait-shared-accounts.mjs |     && decide({ id: r.id, created_at: r.created_at }, runs, inventory).go) ?? null; |   ) ?? null;
// @mutate scripts/e2e/wait-shared-accounts.mjs |   const newer = supersededBy(me, runs); |   const newer = null;
// @mutate scripts/e2e/wait-shared-accounts.mjs | r.path === me.path && older(me, r) | r.path === me.path
// @mutate .github/workflows/vacuity.yml | needs.wait-accounts-4.result == 'success' && needs.wait-accounts-4.outputs.superseded != 'true' | needs.wait-accounts-4.result == 'success'
import { describe, expect, it } from "vitest";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import {
  decide, defaultBranchInventory, drivesAccounts, gitBlobSha, lockedJobs, lockedJobsInText, LOCK, mergeInventories, nextDecision,
  queueMember, rateLimitWaitMs, STALE_RUN_MS, supersededBy,
} from "../../scripts/e2e/wait-shared-accounts.mjs";
import { STALE_RUN_MS as CANARY_STALE_RUN_MS } from "../../scripts/canary/shared-accounts-busy.mjs";

const WF_DIR = resolve(__dirname, "../../.github/workflows");
const WAITER = "scripts/e2e/wait-shared-accounts.mjs";

type Job = {
  name?: string;
  needs?: string | string[];
  if?: string;
  concurrency?: string | { group?: string };
  permissions?: Record<string, string> | string;
  "timeout-minutes"?: number;
  steps?: { run?: string }[];
};
type Wf = { jobs?: Record<string, Job> };

const groupOf = (j: Job) => (typeof j.concurrency === "string" ? j.concurrency : j.concurrency?.group);
const needsOf = (j: Job) => (j.needs === undefined ? [] : Array.isArray(j.needs) ? j.needs : [j.needs]);
const isWaiter = (j: Job) => (j.steps ?? []).some((s) => String(s.run ?? "").includes(WAITER));

/** Every job `key` depends on, directly or through others. */
function ancestors(jobs: Record<string, Job>, key: string, seen = new Set<string>()): Set<string> {
  for (const n of needsOf(jobs[key] ?? {})) {
    if (seen.has(n)) continue;
    seen.add(n);
    ancestors(jobs, n, seen);
  }
  return seen;
}

export function lockQueueViolations(dir = WF_DIR): string[] {
  const out: string[] = [];
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
    const jobs = (parse(readFileSync(join(dir, file), "utf8")) as Wf).jobs ?? {};
    for (const [key, job] of Object.entries(jobs)) {
      if (groupOf(job) !== LOCK) continue;
      const waiters = needsOf(job).filter((n) => jobs[n] && isWaiter(jobs[n]));
      if (waiters.length === 0) {
        out.push(`${file}:${key} holds ${LOCK} but needs no job running ${WAITER}`);
        continue;
      }
      // `always()` ignores a failed/timed-out waiter and would walk into the lock anyway.
      if (/always\(\)/.test(String(job.if ?? "")) && !waiters.some((w) => String(job.if).includes(`needs.${w}.result == 'success'`)))
        out.push(`${file}:${key} runs on always() without requiring needs.<waiter>.result == 'success'`);
      // A LOCKED LEG AFTER A LOCKED LEG (journeys -> journeys-webkit) must
      // queue again: a waiter that finished before the previous leg started
      // says nothing about who is pending in the group when this leg arrives.
      // Without one, the leg enters the group the second the previous leg lets
      // go and cancels the run waiting there (e2e-real-backend 38527096325's
      // money loop, 2026-10-14 07:42:25Z, bumped by journeys-webkit).
      const anc = ancestors(jobs, key);
      for (const prev of [...anc].filter((a) => jobs[a] && groupOf(jobs[a]) === LOCK)) {
        if (!waiters.some((w) => ancestors(jobs, w).has(prev)))
          out.push(`${file}:${key} follows locked leg ${prev} but none of its waiters runs after ${prev}`);
      }
      for (const w of waiters) {
        const wj = jobs[w];
        if (groupOf(wj)) out.push(`${file}:${w} (the waiter) must hold no concurrency group; it would itself be bumped`);
        const perms = wj.permissions;
        if (typeof perms !== "object" || perms.actions !== "read")
          out.push(`${file}:${w} needs \`permissions: actions: read\` to see the queue`);
        if ((wj["timeout-minutes"] ?? 0) < 180) out.push(`${file}:${w} times out before the longest holder (prod-audit, 180 min) can finish`);
      }
    }
  }
  return out;
}

describe("Q743: the shared-accounts lock is entered through a FIFO queue", () => {
  it("can fail: a second locked leg reusing the run's first waiter (the 2026-10-14 journeys-webkit shape) is red", () => {
    const tmp = resolve(__dirname, "../../node_modules/.cache/q743-legs-guard");
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const src = readFileSync(join(WF_DIR, "e2e-journeys.yml"), "utf8");
    const old = src
      .replace("needs: [preflight, journeys, wait-accounts, wait-accounts-webkit]", "needs: [preflight, journeys, wait-accounts]")
      .replace("needs.wait-accounts-webkit.result == 'success' && ", "");
    expect(old).not.toBe(src);
    writeFileSync(join(tmp, "e2e-journeys.yml"), old);
    expect(lockQueueViolations(tmp)).toEqual([
      "e2e-journeys.yml:journeys-webkit follows locked leg journeys but none of its waiters runs after journeys",
    ]);
    rmSync(tmp, { recursive: true, force: true });
  });

  it("every job holding the lock needs a lock-free waiter (and cannot bypass it)", () => {
    expect(lockQueueViolations()).toEqual([]);
  });

  it("the waiter's dependency-free parser finds exactly the locked jobs a real YAML parse finds", () => {
    const fromYaml: Record<string, string[]> = {};
    for (const file of readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f)).sort()) {
      const jobs = (parse(readFileSync(join(WF_DIR, file), "utf8")) as Wf).jobs ?? {};
      const keys = Object.entries(jobs).filter(([, j]) => groupOf(j) === LOCK).map(([k]) => k);
      if (keys.length) fromYaml[`.github/workflows/${file}`] = keys;
    }
    const fromScript = Object.fromEntries(
      Object.entries(lockedJobs(WF_DIR)).map(([p, js]) => [p, js.map((j) => j.key)]),
    );
    expect(Object.keys(fromYaml).length).toBeGreaterThanOrEqual(9);
    expect(fromScript).toEqual(fromYaml);
  });

  it("can fail: the pre-Q743 shape (lock jobs needing only preflight) is red", () => {
    const tmp = resolve(__dirname, "../../node_modules/.cache/q743-guard");
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const src = readFileSync(join(WF_DIR, "prod-audit.yml"), "utf8");
    writeFileSync(join(tmp, "prod-audit.yml"), src.replace("needs: [preflight, wait-accounts]", "needs: preflight"));
    expect(lockQueueViolations(tmp)).toEqual([
      `prod-audit.yml:prod-audit holds ${LOCK} but needs no job running ${WAITER}`,
    ]);
    rmSync(tmp, { recursive: true, force: true });
  });
});

// The decision itself, on the measured shapes.
const inv = {
  ".github/workflows/prod-audit.yml": [{ key: "prod-audit", name: "Prod audit (prod-audit)" }],
  ".github/workflows/press-every-control.yml": [1, 2, 3, 4, 5, 6].map((n) => ({
    key: `press-${n}`,
    name: `Press every control (leg ${n} of 6, shards ${2 * n - 1} and ${2 * n}, 375, prod)`,
  })),
  ".github/workflows/vacuity.yml": [1, 2].map((n) => ({ key: `vacuity-e2e-${n}`, name: `Playwright guards shown able to fail (leg ${n} of 9)` })),
  ".github/workflows/feature-switch-audience.yml": [{ key: "audience", name: "Hidden switches stay hidden from an ordinary account" }],
  ".github/workflows/e2e-journeys.yml": [
    { key: "journeys", name: "Journeys (journeys)" },
    { key: "journeys-webkit", name: "Journeys (journeys-webkit)" },
  ],
  ".github/workflows/e2e-abuse-notifications.yml": [{ key: "suites", name: "Abuse & notifications (${{ matrix.project }})" }],
};
const run = (id: number, at: string, path: string, jobs: { name: string; status: string; conclusion?: string }[]) => ({
  id,
  created_at: at,
  name: path,
  path: `.github/workflows/${path}`,
  html_url: `run/${id}`,
  jobs,
});

describe("Q743: wait-shared-accounts decide()", () => {
  const audit = run(36290267474, "2026-09-27T03:02:50Z", "prod-audit.yml", [
    { name: "What can run", status: "completed", conclusion: "success" },
    { name: "Prod audit (prod-audit)", status: "in_progress" },
  ]);
  const pressPending = run(36297157445, "2026-09-27T05:20:00Z", "press-every-control.yml", [
    { name: "Press every control (leg 1 of 6, shards 1 and 2, 375, prod)", status: "pending" },
  ]);

  it("the 2026-09-27 05:26Z shape: loading-states must NOT join while press waits in the group", () => {
    const me = { id: 36297208529, created_at: "2026-09-27T05:26:26Z" };
    expect(decide(me, [audit, pressPending], inv).go).toBe(false);
  });

  it("joins when the holder runs and nothing waits", () => {
    const me = { id: 36297208529, created_at: "2026-09-27T05:26:26Z" };
    expect(decide(me, [audit], inv).go).toBe(true);
  });

  it("first in, first served: an older run still in its waiter goes first", () => {
    const olderWaiting = run(10, "2026-09-27T05:00:00Z", "press-every-control.yml", [
      { name: "Wait for the shared accounts (queue)", status: "in_progress" },
    ]);
    expect(decide({ id: 20, created_at: "2026-09-27T05:10:00Z" }, [audit, olderWaiting], inv).go).toBe(false);
    // ...and the older one is not held back by the newer.
    const newer = run(20, "2026-09-27T05:10:00Z", "prod-audit.yml", [
      { name: "Wait for the shared accounts (queue)", status: "in_progress" },
    ]);
    expect(decide({ id: 10, created_at: "2026-09-27T05:00:00Z" }, [audit, newer], inv).go).toBe(true);
  });

  it("an older run between its two locked legs (journeys -> webkit) goes first", () => {
    const between = run(10, "2026-09-27T05:00:00Z", "e2e-journeys.yml", [
      { name: "Journeys (journeys)", status: "completed", conclusion: "success" },
    ]);
    expect(decide({ id: 20, created_at: "2026-09-27T05:10:00Z" }, [between], inv).go).toBe(false);
  });

  it("press-every-control yields between its legs: a newer run goes, a journeys run between legs still blocks", () => {
    const pressBetween = run(10, "2026-09-27T05:00:00Z", "press-every-control.yml", [
      { name: "Wait for the shared accounts (queue, leg 1)", status: "completed", conclusion: "success" },
      { name: "Press every control (leg 1 of 6, shards 1 and 2, 375, prod)", status: "completed", conclusion: "success" },
      { name: "Wait for the shared accounts (queue, leg 2)", status: "in_progress" },
    ]);
    const me = { id: 20, created_at: "2026-09-27T05:10:00Z" };
    expect(decide(me, [pressBetween], inv)).toEqual({ go: true, why: "no job waiting for the lock and no older run ahead" });
    const journeysBetween = run(11, "2026-09-27T05:01:00Z", "e2e-journeys.yml", [
      { name: "Journeys (journeys)", status: "completed", conclusion: "success" },
    ]);
    expect(decide(me, [pressBetween, journeysBetween], inv).go).toBe(false);
    // A press leg that is WAITING in the group still blocks, like any other job.
    const pressLegPending = run(10, "2026-09-27T05:00:00Z", "press-every-control.yml", [
      { name: "Press every control (leg 1 of 6, shards 1 and 2, 375, prod)", status: "completed", conclusion: "success" },
      { name: "Press every control (leg 2 of 6, shards 3 and 4, 375, prod)", status: "pending" },
    ]);
    expect(decide(me, [pressLegPending], inv).go).toBe(false);
  });

  // 2026-12-28: three release pushes' browser legs held the accounts all day; feature-switch-audience died waiting (#5411).
  const LEG = "Playwright guards shown able to fail (leg 1 of 9)";
  const pushRun = (id: number, at: string, jobs: { name: string; status: string; conclusion?: string }[]) => ({ ...run(id, at, "vacuity.yml", jobs), event: "push" });
  const release = pushRun(10, "2026-12-28T15:57:00Z", [
    { name: LEG, status: "completed", conclusion: "failure" },
    { name: "Wait for the shared accounts (queue, e2e leg 2 of 9)", status: "in_progress" },
  ]);
  const legTwo = { id: 10, created_at: release.created_at, path: release.path, event: "push" };
  const nightly = run(20, "2026-12-28T21:38:00Z", "feature-switch-audience.yml", [{ name: "Wait for the shared accounts (queue)", status: "in_progress" }]);

  it("a waiting run gets in between two browser legs, and it does go", () => {
    expect(decide(legTwo, [release, nightly], inv)).toMatchObject({ go: false, why: expect.stringContaining("letting feature-switch-audience.yml") });
    expect(decide({ id: 20, created_at: nightly.created_at }, [release, nightly], inv).go).toBe(true);
    // Nobody waiting: the next leg goes.
    expect(decide(legTwo, [release], inv).go).toBe(true);
  });

  it("never waits for a run that is itself held up, so no two runs wait on each other", () => {
    const heldUp = run(15, "2026-12-28T17:00:00Z", "e2e-journeys.yml", [{ name: "What can run", status: "in_progress" }]);
    expect(decide({ id: 20, created_at: nightly.created_at }, [release, heldUp, nightly], inv).go).toBe(false);
    expect(decide(legTwo, [release, nightly, { ...heldUp, created_at: "2026-12-28T17:00:00Z" }], inv).go).toBe(true);
    // Two that both let others pass, both between legs: the older one goes, the other waits for it.
    const press = run(12, "2026-12-28T16:30:00Z", "press-every-control.yml", [
      { name: "Press every control (leg 1 of 6, shards 1 and 2, 375, prod)", status: "completed", conclusion: "success" },
      { name: "Wait for the shared accounts (queue, leg 2)", status: "in_progress" },
    ]);
    expect(decide(legTwo, [release, press], inv).go).toBe(true);
    expect(decide({ id: 12, created_at: press.created_at, path: press.path }, [release, press], inv).go).toBe(false);
  });

  it("a newer push with browser legs replaces the older push's unstarted ones, never the other way round", async () => {
    const newer = pushRun(30, "2026-12-28T18:58:00Z", [{ name: "Wait for the shared accounts (queue)", status: "in_progress" }]);
    const newerMe = { id: 30, created_at: newer.created_at, path: newer.path, event: "push" };
    expect(supersededBy(legTwo, [release, newer])?.id).toBe(30);
    expect(supersededBy(newerMe, [release, newer])).toBeNull();
    // A newer push with no browser legs replaces nothing, and neither does or is a scheduled full set.
    const noLegs = pushRun(31, "2026-12-28T20:08:00Z", [{ name: "Wait for the shared accounts (queue)", status: "completed", conclusion: "skipped" }]);
    expect(supersededBy(legTwo, [release, noLegs])).toBeNull();
    expect(supersededBy({ ...legTwo, event: "schedule" }, [release, newer])).toBeNull();
    expect(supersededBy(legTwo, [release, { ...newer, event: "schedule" }])).toBeNull();
    const d = await nextDecision(legTwo, inv, inv, { loadDefault: async () => inv, snapshotRuns: async () => [release, newer] });
    expect(d).toMatchObject({ go: true, superseded: true });
  });

  it("every browser leg of vacuity.yml is skipped when its own waiter was replaced", () => {
    const jobs = (parse(readFileSync(join(WF_DIR, "vacuity.yml"), "utf8")) as { jobs: Record<string, Job & { outputs?: Record<string, string> }> }).jobs;
    const legs = Object.entries(jobs).filter(([, j]) => groupOf(j) === LOCK);
    expect(legs.length).toBeGreaterThan(8);
    for (const [key, j] of legs) {
      const waiter = needsOf(j).find((n) => isWaiter(jobs[n]))!;
      expect(j.if, key).toContain(`needs.${waiter}.outputs.superseded != 'true'`);
      expect(jobs[waiter].outputs?.superseded, waiter).toBe("${{ steps.queue.outputs.superseded }}");
      expect((jobs[waiter].steps ?? []).find((st) => String(st.run ?? "").includes(WAITER)), waiter).toMatchObject({ id: "queue" });
    }
  });

  it("a matrix leg waiting for the lock counts as waiting", () => {
    const abuse = run(30, "2026-09-27T06:00:00Z", "e2e-abuse-notifications.yml", [
      { name: "Abuse & notifications (journeys-webkit)", status: "queued" },
    ]);
    expect(decide({ id: 20, created_at: "2026-09-27T05:10:00Z" }, [abuse], inv).go).toBe(false);
  });

  it("a run parked at workflow level (no jobs) is not in the queue: no prod-load deadlock", () => {
    const parked = run(5, "2026-09-27T04:00:00Z", "press-every-control.yml", []);
    expect(decide({ id: 20, created_at: "2026-09-27T05:10:00Z" }, [parked], inv).go).toBe(true);
  });

  it("an older run whose locked jobs were all skipped is not ahead", () => {
    const skipped = run(5, "2026-09-27T04:00:00Z", "prod-audit.yml", [
      { name: "Prod audit (prod-audit)", status: "completed", conclusion: "skipped" },
      { name: "Report nightly result", status: "in_progress" },
    ]);
    expect(decide({ id: 20, created_at: "2026-09-27T05:10:00Z" }, [skipped], inv).go).toBe(true);
  });

  it("a ghost run in progress 14 h is not ahead (e2e-real-backend 36796252514, 2026-10-01)", () => {
    const ghost = run(36796252514, "2026-10-01T00:27:13Z", "e2e-real-backend.yml", [
      { name: "What can run", status: "completed", conclusion: "success" },
      { name: "Wait for the shared accounts (queue)", status: "in_progress" },
    ]);
    const me = { id: 36828817500, created_at: "2026-10-01T14:39:00Z" };
    expect(decide(me, [ghost], inv).go).toBe(true);
    // The same run 9 h old could still be real: it holds the queue.
    expect(decide({ ...me, created_at: "2026-10-01T09:27:13Z" }, [ghost], inv).go).toBe(false);
  });

  it("the queue and the canary agree on when a run is a ghost", () => {
    expect(STALE_RUN_MS).toBe(CANARY_STALE_RUN_MS);
  });

  // 2026-10-02: e2e-real-backend's push leg became a dispatched main batch
  // (scripts/ci/main-batch.mjs); its locked jobs are gated off inputs.batch,
  // so it must not be counted as a run in the queue.
  it("a main-batch dispatch is not in the queue; schedule and manual dispatch are; push is not", () => {
    expect(drivesAccounts({ event: "workflow_dispatch", display_title: "E2E real backend (main batch 0123abcd)" })).toBe(false);
    expect(drivesAccounts({ event: "workflow_dispatch", display_title: "E2E real backend" })).toBe(true);
    expect(drivesAccounts({ event: "schedule", display_title: "E2E real backend" })).toBe(true);
    expect(drivesAccounts({ event: "push", display_title: "x" })).toBe(false);
    // Q551: vacuity.yml's push run can reach its `vacuity-e2e` lock job, so the other waiters must see it.
    expect(drivesAccounts({ event: "push", path: ".github/workflows/vacuity.yml", display_title: "x" })).toBe(true);
    expect(drivesAccounts({ event: "push", path: ".github/workflows/vacuity.yml@refs/heads/main", display_title: "x" })).toBe(true);
    expect(drivesAccounts({ event: "push", path: ".github/workflows/test.yml", display_title: "x" })).toBe(false);
    expect(drivesAccounts({ event: "pull_request", path: ".github/workflows/vacuity.yml", display_title: "x" })).toBe(false);
  });
});

// 2026-09-28: every waiter hit HTTP 403 on /actions/runs from 01:39Z, gave up
// after 10 tries and joined the group together, and GitHub cancelled the runs
// they bumped (slow-network 36364455813, privacy-journey 36364457749,
// e2e-journeys 36364643259, press 36364641356). A rate limit must mean "wait for
// the reset", never "fall through and join".
describe("wait-shared-accounts rateLimitWaitMs()", () => {
  const now = 1_790_560_000_000;
  it("an exhausted primary limit waits until the reset", () => {
    const headers = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(now / 1000 + 600) };
    expect(rateLimitWaitMs({ status: 403, headers }, now)).toBe(605_000);
  });
  it("a secondary limit honours retry-after, and a bare 'rate limit' body still waits", () => {
    expect(rateLimitWaitMs({ status: 429, headers: { "retry-after": "90" } }, now)).toBe(90_000);
    expect(rateLimitWaitMs({ status: 403, body: '{"message":"You have exceeded a secondary rate limit"}' }, now)).toBe(300_000);
  });
  it("a permissions 403 or a 500 is NOT a rate limit (counts toward the fall-through)", () => {
    const body = '{"message":"Resource not accessible by integration"}';
    expect(rateLimitWaitMs({ status: 403, headers: { "x-ratelimit-remaining": "812" }, body }, now)).toBeNull();
    expect(rateLimitWaitMs({ status: 500 }, now)).toBeNull();
  });
  it("the poll loop sleeps on a rate limit instead of counting a failure", () => {
    const src = readFileSync(resolve(__dirname, "../../scripts/e2e/wait-shared-accounts.mjs"), "utf8");
    const loop = src.slice(src.indexOf("for (;;)"));
    expect(loop.indexOf("e?.waitMs != null")).toBeGreaterThan(-1);
    expect(loop.indexOf("e?.waitMs != null")).toBeLessThan(loop.indexOf("failures += 1"));
  });
});

// Q1008 triage, 2026-11-05: ios-biometric-device-check 41981626734 was cancelled at 06:59:02Z ("a higher
// priority waiting request for prod-lifecycle-shared-accounts exists") by e2e-journeys 41983991424, dispatched
// on ready/b2-q1035-messages-thread. That waiter's inventory came from its own ref, cut before the iOS
// workflow landed: 12 workflows to main's 13, so it never saw the waiting job and logged GO. The waiter now
// merges in the default branch's workflow list, and waits (fail closed) when it cannot read it.
describe("wait-shared-accounts reads the default branch's locked workflows too", () => {
  const IOS = ".github/workflows/ios-biometric-device-check.yml";
  const iosText = readFileSync(resolve(__dirname, "../..", IOS), "utf8");
  const iosJob = "Face ID sheet appears and the gate opens (simulator)";
  const oldRef = Object.fromEntries(Object.entries(lockedJobs(WF_DIR)).filter(([p]) => p !== IOS));
  const ours = {
    id: 41981626734, created_at: "2026-11-05T06:37:13Z", name: "iOS biometric device check", path: IOS, html_url: "u",
    event: "workflow_dispatch", display_title: "iOS biometric device check",
    jobs: [{ name: "Wait for the shared accounts (queue)", status: "completed", conclusion: "success" }, { name: iosJob, status: "pending" }],
  };
  const me = { id: 41983991424, created_at: "2026-11-05T06:58:36Z" };
  const TMP = resolve(__dirname, "../../node_modules/.cache/q1008-waiter-guard");

  it("the incident: an old ref's inventory drops the run, the merged one waits for it", () => {
    expect(lockedJobsInText(iosText).map((j) => j.name)).toEqual([iosJob]);
    expect(queueMember(ours, oldRef)).toBe(false);
    const merged = mergeInventories(oldRef, { [IOS]: lockedJobsInText(iosText) });
    expect(queueMember(ours, merged)).toBe(true);
    expect(decide(me, [ours], merged).go).toBe(false);
    expect(Object.keys(merged).length).toBeGreaterThan(Object.keys(oldRef).length);
  });

  // A fake GitHub: the tree lists two files; `local` is what this ref has on disk.
  function fakeRepo(files: Record<string, string>, local: Record<string, string>) {
    const dir = join(TMP, `wf-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir, { recursive: true });
    for (const [f, t] of Object.entries(local)) writeFileSync(join(dir, f), t);
    const blobReads: string[] = [];
    const read = async (path: string) => {
      if (path === "/repos/o/r") return { default_branch: "main" };
      if (path === "/repos/o/r/git/trees/main:.github/workflows") {
        return { truncated: false, tree: Object.entries(files).map(([f, t]) => ({ path: f, type: "blob", sha: gitBlobSha(t) })) };
      }
      const sha = path.split("/git/blobs/")[1];
      const hit = Object.values(files).find((t) => gitBlobSha(t) === sha);
      if (!hit) throw new Error(`unexpected read ${path}`);
      blobReads.push(sha);
      return { content: Buffer.from(hit).toString("base64"), encoding: "base64" };
    };
    return { dir, read, blobReads };
  }
  const plain = "name: x\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n";

  it("reads a blob only for a file missing or different here, and finds its locked job", async () => {
    const { dir, read, blobReads } = fakeRepo({ "ios-biometric-device-check.yml": iosText, "plain.yml": plain }, { "plain.yml": plain });
    const inv = await defaultBranchInventory("o/r", "t", dir, read);
    expect(inv).toEqual({ [IOS]: lockedJobsInText(iosText) });
    expect(blobReads).toEqual([gitBlobSha(iosText)]);
    // A STALE local copy (this ref has the file without the lock) is not trusted: main's bytes are read.
    const stale = fakeRepo({ "ios-biometric-device-check.yml": iosText }, { "ios-biometric-device-check.yml": plain });
    expect(await defaultBranchInventory("o/r", "t", stale.dir, stale.read)).toEqual({ [IOS]: lockedJobsInText(iosText) });
    expect(stale.blobReads.length).toBe(1);
  });

  it("an empty answer is a failure, not 'nothing is locked'", async () => {
    const { dir, read } = fakeRepo({ "plain.yml": plain }, {});
    await expect(defaultBranchInventory("o/r", "t", dir, read)).rejects.toThrow(/lists no locked job/);
  });

  it("git blob ids match git's own (the empty blob)", () => {
    expect(gitBlobSha("")).toBe("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
  });

  it("FAIL CLOSED: an unreadable default branch answers wait, every poll, until it reads", async () => {
    const snapshotRuns = async () => [];
    const down = { loadDefault: async () => { throw new Error("HTTP 502"); }, snapshotRuns };
    for (let i = 0; i < 12; i++) {
      const d = await nextDecision(me, oldRef, null, down);
      expect(d.go).toBe(false);
      expect(d.merged).toBeNull();
    }
    const up = { loadDefault: async () => ({ [IOS]: lockedJobsInText(iosText) }), snapshotRuns: async () => [ours] };
    const waiting = await nextDecision(me, oldRef, null, up);
    expect(waiting.go).toBe(false);
    expect(waiting.merged?.[IOS]).toBeTruthy();
    expect((await nextDecision(me, oldRef, waiting.merged, { ...up, snapshotRuns })).go).toBe(true);
  });

  it("a rate limit on the default-branch read is rethrown, so the loop sleeps to the reset", async () => {
    const limited = { loadDefault: async () => { throw Object.assign(new Error("HTTP 403"), { waitMs: 1000 }); }, snapshotRuns: async () => [] };
    await expect(nextDecision(me, oldRef, null, limited)).rejects.toThrow("HTTP 403");
  });

  it("main() and --dry-run decide on the merged inventory", () => {
    const src = readFileSync(resolve(__dirname, "../../scripts/e2e/wait-shared-accounts.mjs"), "utf8");
    const loop = src.slice(src.indexOf("let merged = null;"));
    expect(loop).toMatch(/^let merged = null;[\s\S]*?const d = await nextDecision\(me, inventory, merged, deps\);/);
    expect(src).toMatch(/const all = mergeInventories\(inventory, await defaultBranchInventory\(repo, token\)\);\s*const runs = await snapshot\(repo, token, all\);/);
  });
});

/**
 * Prod-hitting scheduled workflows never pile up on the database.
 *
 * WHAT THIS CATCHES: prod (free-tier t4g.nano) went down for a day on
 * 2026-09-13 because ~9 nightly workflows fired inside 06:00–09:20 UTC and
 * drained the disk-IO allowance. The class is "two prod-hitting crons close
 * enough to overlap", plus the two things that make it worse: a workflow that
 * can run concurrently with another prod-hitting one, and a cron that fires
 * more often than hourly (prod-errors was every 15 minutes).
 *
 * The prod-hitting set is DERIVED from the workflow files, never listed here:
 * any scheduled workflow whose non-comment lines reference the prod Supabase
 * ref/URL, the project-ref secret, the E2E Supabase URL, a PLAYWRIGHT_* env
 * var (credentials, deployed base URL; not the local WEB_SERVER flag), or a Playwright project that
 * drives prod (journeys, a11y-prod, prod-audit, race). A new workflow that
 * touches prod is covered the day it lands.
 *
 * Rules, all evaluated over a full week of fire times (day-of-week aware):
 *   1. every prod-hitting workflow declares workflow-level
 *      `concurrency: group: prod-load` with `cancel-in-progress: false`
 *      (an expression is accepted only if it yields 'prod-load' for
 *      `schedule` events);
 *   2. no cron fires more often than hourly;
 *   3. no two fires of daily-or-rarer prod-hitting crons are within 90 min
 *      of each other (circularly, across midnight and the week boundary).
 *      A recurring monitor (more than one fire per day, i.e. prod-errors)
 *      is exempt from rule 3 — hourly would violate it against itself — but
 *      must keep at least 30 min clear of every daily fire.
 *   4. a workflow that accepts `workflow_dispatch` must not put that dispatch
 *      in the SHARED `prod-load` group — the group may be taken for
 *      `schedule` only. Rule 3 spaces the CRONS so they never queue behind
 *      each other; nothing spaces a dispatch, and a dispatch is exactly how a
 *      fix gets re-verified.
 *   5. no prod-load run is due while another prod-load run's WORST-CASE
 *      length (derived from its job graph: timeout-minutes x matrix waves)
 *      still holds the group — see `worstCaseMinutes` (Q318).
 *
 * WHAT RULE 4 CATCHES (2026-09-21, issues #1595 and #1626). `cancel-in-progress:
 * false` does not mean "queue forever". GitHub keeps exactly ONE *pending* run
 * per concurrency group, so a third run entering the group CANCELS the one
 * already waiting. At 04:54Z four prod-load workflows were dispatched inside
 * four minutes and cancelled each other in a chain: e2e-journeys at 04:55:00,
 * nightly-webkit at 04:55:31, a11y-webkit-prod at 04:58:29; only
 * press-every-control survived, and it survived by doing the cancelling.
 *
 * A run cancelled at the WORKFLOW level has no jobs at all — not even the
 * `if: always()` notify job that keeps the `nightly-red` issue in sync. So the
 * cancellation reported nothing, the two issues stayed open on suites whose
 * failures had in one case already been fixed, and #1595 aged 207 hours.
 * "Cancelled" is a hidden red: it is neither a pass nor a failure, and only
 * nightly-red-age.yml eventually notices.
 *
 * e2e-real-backend.yml has made this schedule-vs-dispatch split since the
 * money loop lost a dispatch the same way; rule 4 is that fix, generalised to
 * every workflow instead of the one that got burned.
 *
 * EXEMPTIONS are BY NAME with a stated reason, in `EXEMPT` below, and only
 * ever lift rules 2 and 3 (frequency and spacing). An exempt workflow must
 * still declare a workflow-level concurrency group with
 * cancel-in-progress: false, and that group must NOT be prod-load — GitHub
 * keeps one pending run per group, so a high-frequency monitor parked there
 * would silently cancel a queued suite. Exemption is for a monitor whose
 * whole per-run cost is a couple of anonymous single-row requests; it is
 * never for a test suite.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

// PROD_WORKFLOWS_DIR: point at another checkout's workflows for a red proof.
const WORKFLOWS = process.env.PROD_WORKFLOWS_DIR ?? resolve(__dirname, "../../.github/workflows");
const WEEK = 7 * 24 * 60;
const MIN_GAP = 90;
const MONITOR_CLEARANCE = 30;

/**
 * Workflows exempt from the frequency (rule 2) and spacing (rule 3) rules,
 * by file name, each with the reason it costs prod essentially nothing.
 * Rule 1 still applies in its stricter form (see `violations`).
 */
// @two-way src/test/prodWorkflowSpacing.test.ts:const staleExempt =
export const EXEMPT: Record<string, string> = {
  "prod-deploy.yml":
    "The web deploy, not a test suite (Q1824): its only prod touch is one read-only Management API query of " +
    "supabase_migrations.schema_migrations per run, to hold the deploy until prod has applied the migrations the " +
    "shipped commit needs. It must stay on its 20-minute batch (Q271) and in its own non-cancelling prod-deploy group.",
  "uptime.yml":
    "Uptime is a monitor, not a test suite: one anonymous GET of index.html plus " +
    "one anonymous single-row select from open_jobs_browse every 10 minutes " +
    "(~6 reads an hour, less than a single page view). Spacing it to 90 min " +
    "would defeat the point — the 2026-09-13 outage lasted a day unnoticed.",
  "morning-page.yml":
    "The morning page (Q67) is a daily report, not a test suite: two read-only " +
    "aggregate queries on public.ops_alert_ledger (tens of rows) through the " +
    "Management API, once a day at 07:05 Central. Every 90-min slot in the " +
    "owner's morning is taken by a suite; the page must land before the owner wakes.",
  "app-store-reviews.yml":
    "A monitor, not a suite (Q289): one read-only Management API query of public.ops_alert_ledger " +
    "(three rows at most) plus one ops_alert_record call per NEW App Store review rated 3 or less, " +
    "once a day. Its other traffic goes to App Store Connect, not prod.",
  "schedule-heartbeat.yml":
    "A monitor, not a suite: its only prod touch is CJ-011's cron-detectors-alive.mjs, one read-only " +
    "Management API query of cron.job / cron.job_run_details for four jobs, once a day. The rest " +
    "of the workflow reads the GitHub API. Nothing it does loads prod the way a suite does.",
  "quota-monitor.yml":
    "A monitor, not a suite (Q63/Q72/Q3/Q317; moved here 2026-11-04 by Q2710, lead decision 11-01 OPS-2 option A): " +
    "four read-only checks once a day (one read_only Management API SQL statement each for quotas, analytics freshness " +
    "and the connection budget, one Management API logs query, one Stripe TEST GET /v1/balance) plus ledger records. " +
    "No browser, no journey, no writes; its 23:17 slot carries the nightly live smoke on Sun/Mon/Wed.",
  "prod-freshness.yml":
    "A monitor, not a suite: its only database touch is check-live-update-current.mjs (IOS-01), one read-only " +
    "Management API query an hour of current_terms_version() and client_compat_floor(). The rest reads files the " +
    "website serves. It keeps its hourly slot, so an iPhone update that falls behind the database is known within the hour.",
  "feature-switch-audience.yml":
    "A monitor, not a suite (hidden feature switches, 20261012031120): one service-role read of " +
    "feature_switches (a handful of rows), one auth user lookup for its probe account, three " +
    "single-row reads, two service-role session mints and one feature_enabled_for call per switch " +
    "for each of three callers, once a day. No browser, no journey, no writes beyond the probe account.",
};

/**
 * Hourly prod-hitting monitors that keep rules 2 and 3 (hourly at most, 30 min
 * clear of every daily fire) but hold their OWN concurrency group instead of
 * prod-load, by file name -> group. Two-way: each entry must be a prod-hitting
 * workflow that fires more than once a day and really declares that group.
 */
// @two-way src/test/prodWorkflowSpacing.test.ts:const staleHourly =
export const HOURLY_OWN_GROUP: Record<string, string> = {
  "prod-errors.yml": "prod-errors",
  // docs/OPEN.md Q61: the hourly core-loop canary. A few hundred requests an
  // hour, counted and capped by its own spec (REQUEST_BUDGET).
  "core-loop-canary.yml": "core-loop-canary",
};

/**
 * Q1161 (2026-10-04): the prod-load queue. A queued workflow's scheduled runs are
 * ordered by a FIFO job (scripts/ci/wait-prod-load.mjs, first job
 * `prod-load-turn`) instead of the shared workflow-level group, which GitHub's
 * one-pending-run rule turned into a run-cancelling slot once crons arrived
 * 127-501 min late (src/test/prodLoadQueue.test.ts). Rules 3 and 5 still space
 * the crons: the queue only decides what happens when GitHub delivers them late.
 */
export function usesQueue(src: string): boolean {
  return stripComments(src).includes("node scripts/ci/wait-prod-load.mjs");
}

const PROD_SIGNALS: RegExp[] = [
  /fncmgoasalhdgfwzhsqa/,
  // A direct PostgREST call from a workflow file — how uptime.yml reads prod.
  /\/rest\/v1\//,
  /SUPABASE_PROJECT_REF/,
  /E2E_SUPABASE_URL/,
  // Credentials, deployed base URL, prod Supabase URL/key. NOT
  // PLAYWRIGHT_WEB_SERVER, which boots a local preview (the mocked happy-path).
  /\bPLAYWRIGHT_(?!WEB_SERVER\b)[A-Z_]+/,
  /--project[= ]["']?(journeys|a11y-prod|prod-audit|race)/,
];

function stripComments(src: string): string {
  return src
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .map((l) => l.replace(/\s+#.*$/, ""))
    .join("\n");
}

export function cronsOf(src: string): string[] {
  const lines = stripComments(src).split("\n");
  const out: string[] = [];
  let inSchedule = false;
  let indent = -1;
  for (const line of lines) {
    const m = /^(\s*)schedule:\s*$/.exec(line);
    if (m) {
      inSchedule = true;
      indent = m[1].length;
      continue;
    }
    if (!inSchedule || line.trim() === "") continue;
    const lead = /^(\s*)/.exec(line)![1].length;
    if (lead <= indent) {
      inSchedule = false;
      continue;
    }
    const c = /-\s*cron:\s*["']([^"']+)["']/.exec(line);
    if (c) out.push(c[1].trim());
  }
  return out;
}

export function concurrencyOf(src: string): { group?: string; cancel?: string } {
  const lines = stripComments(src).split("\n");
  const i = lines.findIndex((l) => /^concurrency:\s*$/.test(l));
  if (i < 0) return {};
  const res: { group?: string; cancel?: string } = {};
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j];
    if (l.trim() === "") continue;
    if (!/^\s/.test(l)) break;
    const g = /^\s+group:\s*(.+?)\s*$/.exec(l);
    if (g) res.group = g[1].replace(/^["']|["']$/g, "");
    const c = /^\s+cancel-in-progress:\s*(.+?)\s*$/.exec(l);
    if (c) res.cancel = c[1];
  }
  return res;
}

function expandField(field: string, lo: number, hi: number): number[] {
  const vals = new Set<number>();
  for (const part of field.split(",")) {
    const [range, stepS] = part.split("/");
    const step = stepS ? Number(stepS) : 1;
    let a: number;
    let b: number;
    if (range === "*") {
      a = lo;
      b = hi;
    } else if (range.includes("-")) {
      [a, b] = range.split("-").map(Number);
    } else {
      a = Number(range);
      b = stepS ? hi : a;
    }
    if (![a, b, step].every(Number.isInteger) || a < lo || b > hi || step < 1) {
      throw new Error(`unsupported cron field "${field}"`);
    }
    for (let v = a; v <= b; v += step) vals.add(v);
  }
  return [...vals].sort((x, y) => x - y);
}

/** Minutes-of-week (Sunday 00:00 UTC = 0) at which the cron fires. */
export function fireMinutes(cron: string): number[] {
  const f = cron.split(/\s+/);
  if (f.length !== 5) throw new Error(`cron "${cron}" must have 5 fields`);
  const [min, hour, dom, mon, dow] = f;
  // Day-of-month / month schedules cannot be laid on a weekly grid (and
  // "*/2" day-of-month fires on the 31st AND the 1st). Use day-of-week.
  if (dom !== "*" || mon !== "*") {
    throw new Error(`cron "${cron}": use day-of-week, not day-of-month/month`);
  }
  const days = expandField(dow.replace(/\b7\b/g, "0"), 0, 6);
  const out: number[] = [];
  for (const d of days)
    for (const h of expandField(hour, 0, 23))
      for (const m of expandField(min, 0, 59)) out.push(d * 1440 + h * 60 + m);
  return out.sort((a, b) => a - b);
}

function circDist(a: number, b: number): number {
  const d = Math.abs(a - b) % WEEK;
  return Math.min(d, WEEK - d);
}

function fmt(m: number): string {
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][Math.floor(m / 1440)];
  const h = String(Math.floor((m % 1440) / 60)).padStart(2, "0");
  const mm = String(m % 60).padStart(2, "0");
  return `${day} ${h}:${mm}`;
}

export interface Wf {
  file: string;
  src: string;
  crons: string[];
}

/**
 * `VITE_SUPABASE_URL` / `_PROJECT_ID` assignments are build-time constants
 * the bundle needs to mount at all; on their own they say nothing about
 * traffic (ui-sweep.yml bakes them in and mocks every Supabase call). A
 * workflow that really drives prod also carries credentials, the project-ref
 * secret or a prod Playwright project, and is caught by those.
 */
function signalText(src: string): string {
  return stripComments(src)
    .split("\n")
    .filter((l) => !/^\s*VITE_SUPABASE_(URL|PROJECT_ID):/.test(l))
    .join("\n");
}

export function prodHitting(wfs: Wf[]): Wf[] {
  return wfs.filter((w) => w.crons.length > 0 && PROD_SIGNALS.some((re) => re.test(signalText(w.src))));
}

/**
 * Does this workflow accept `workflow_dispatch`? Rule 4 only applies to
 * workflows a human or an agent can fire by hand — a schedule-only workflow
 * cannot be dispatched into a queue it would then lose.
 */
export function declaresDispatch(src: string): boolean {
  return /^\s*workflow_dispatch:/m.test(stripComments(src));
}

/**
 * Rule 4's group is the SHARED one. A workflow whose dispatch lands in its own
 * per-workflow group is fine even if that group is a constant: the only run it
 * can ever cancel is another dispatch of itself, which is what the dispatcher
 * asked for. What is never fine is a dispatch landing in a group other
 * workflows also hold, because then an unrelated workflow silently kills it.
 */
const SHARED_GROUP = "prod-load";

/**
 * Workflows allowed to keep their DISPATCH in the shared group, by file name,
 * each with the reason losing a queued run is the safer of the two failures.
 *
 * The split rule 4 asks for is only safe when something ELSE still stops two
 * runs driving the shared prod test accounts at once. e2e-journeys.yml,
 * prod-audit.yml and (since 2026-09-25) e2e-abuse-notifications.yml have that
 * something: their JOBS hold
 * `prod-lifecycle-shared-accounts`, so a private workflow-level group costs
 * them nothing. A workflow without that lock (a matrix one shared job-level
 * lock would serialise against itself) would keep `prod-load` as its account
 * lock, and taking its dispatch out would let a dispatched run drive
 * poster-e2e beside another suite already driving it.
 *
 * Losing a queued dispatch is recoverable and, since 2026-09-22, loud.
 * Corrupted prod fixtures are neither. Prefer a job-level lock and delete the
 * entry whenever a workflow's shape allows one.
 */
export const DISPATCH_SHARES_GROUP: Record<string, string> = {
  // Empty since 2026-09-26: press-every-control.yml (Q326) and then
  // a11y-webkit-prod.yml (its `fixtures` job took the account lock) both left.
};

export function violations(wfs: Wf[]): string[] {
  const out: string[] = [];
  const prod = prodHitting(wfs);

  // Rule 1: concurrency.
  for (const w of prod) {
    const { group, cancel } = concurrencyOf(w.src);
    if (EXEMPT[w.file]) {
      // Exempt from frequency/spacing, NOT from having its own safe group.
      if (!group) out.push(`${w.file}: exempt workflows still need a workflow-level concurrency group`);
      else if (group === "prod-load")
        out.push(`${w.file}: exempt workflows must NOT sit in prod-load (a frequent run there cancels queued suites)`);
      if (cancel !== "false") {
        out.push(`${w.file}: concurrency cancel-in-progress is "${cancel ?? "(unset)"}", must be false`);
      }
      continue;
    }
    // The hourly monitors have their own groups: GitHub keeps only ONE pending
    // run per group, so an hourly run in prod-load would cancel a heavy suite
    // that is queued behind an overrunning one. They are 30 min clear anyway.
    const literal = group === "prod-load" || (!!HOURLY_OWN_GROUP[w.file] && group === HOURLY_OWN_GROUP[w.file]);
    // Q1161: ordered by the FIFO queue job, with a per-run group of its own.
    const queued = usesQueue(w.src) && !!group && !/prod-load/.test(group);
    const scheduleExpr =
      !!group && /github\.event_name\s*==\s*'schedule'\s*&&\s*'prod-load'/.test(group);
    if (!literal && !scheduleExpr && !queued) {
      out.push(`${w.file}: workflow-level concurrency group is "${group ?? "(none)"}", not prod-load, and it does not run the prod-load queue (scripts/ci/wait-prod-load.mjs)`);
    }
    if (cancel !== "false") {
      out.push(`${w.file}: concurrency cancel-in-progress is "${cancel ?? "(unset)"}", must be false`);
    }
    // Rule 4: a workflow_dispatch must not land in the SHARED group, unless
    // that group is the only thing keeping it off the shared prod accounts.
    if (group === SHARED_GROUP && declaresDispatch(w.src) && !DISPATCH_SHARES_GROUP[w.file]) {
      out.push(
        `${w.file}: declares workflow_dispatch but its group is the shared "${SHARED_GROUP}" for EVERY event — ` +
          `a dispatch queued there is cancelled by the next workflow to enter the group. ` +
          `Use \${{ github.event_name == 'schedule' && '${SHARED_GROUP}' || format('${w.file.replace(/\.ya?ml$/, "")}-{0}', github.run_id) }}`,
      );
    }
  }

  // Rule 2: nothing more often than hourly; Rule 3: spacing.
  const daily: { file: string; at: number }[] = [];
  const monitors: { file: string; at: number }[] = [];
  for (const w of prod) {
    if (EXEMPT[w.file]) continue;
    for (const cron of w.crons) {
      let fires: number[];
      try {
        fires = fireMinutes(cron);
      } catch (e) {
        out.push(`${w.file}: ${(e as Error).message}`);
        continue;
      }
      for (let i = 0; i < fires.length; i++) {
        const gap = circDist(fires[i], fires[(i + 1) % fires.length]);
        if (fires.length > 1 && gap < 60) {
          out.push(`${w.file}: cron "${cron}" fires every ${gap} min (more often than hourly)`);
          break;
        }
      }
      const perDay = fires.length / new Set(fires.map((m) => Math.floor(m / 1440))).size;
      const bucket = perDay > 1 ? monitors : daily;
      for (const at of fires) bucket.push({ file: w.file, at });
    }
  }
  daily.sort((a, b) => a.at - b.at);
  for (let i = 0; i < daily.length; i++) {
    const a = daily[i];
    const b = daily[(i + 1) % daily.length];
    if (daily.length > 1 && circDist(a.at, b.at) < MIN_GAP) {
      out.push(
        `${a.file} (${fmt(a.at)}) and ${b.file} (${fmt(b.at)}) are ${circDist(a.at, b.at)} min apart (< ${MIN_GAP})`,
      );
    }
  }
  const seen = new Set<string>();
  for (const m of monitors) {
    for (const d of daily) {
      const key = `${m.file}|${d.file}`;
      if (!seen.has(key) && circDist(m.at, d.at) < MONITOR_CLEARANCE) {
        seen.add(key);
        out.push(`${m.file} (${fmt(m.at)}) fires ${circDist(m.at, d.at)} min from ${d.file} (${fmt(d.at)})`);
      }
    }
  }
  return out;
}

/**
 * RULE 5 — RUN LENGTH (docs/OPEN.md Q318, 2026-09-23). Rule 3 spaces the
 * START times; it knew nothing about how long a run lasts. When
 * press-every-control went to `max-parallel: 2` its 03:17 run grew to
 * ~2 x 150 min and still held prod-load at 05:17 (db-drift-detect) and 07:17
 * (db-backup). GitHub keeps ONE pending run per group, so the 07:17 backup
 * cancelled the pending 05:17 drift-detect: a hidden red "cancelled" with no
 * notify job. Measured: on 2026-09-23 drift-detect sat 61 min pending behind
 * press (it normally finishes inside a minute).
 *
 * So each prod-load run's WORST-CASE length is derived from its own file — the
 * critical path through its job graph, each job counted as
 * `timeout-minutes` (GitHub's 360 when unset) x the waves its matrix runs in
 * (ceil(entries / max-parallel); a matrix job holding a job-level concurrency
 * group runs one entry at a time) — and no other prod-load run may be due
 * before it ends. Nothing is listed by hand: raise a timeout or a matrix and
 * the window grows with it.
 */
const GITHUB_DEFAULT_TIMEOUT = 360;

type YJob = {
  if?: unknown;
  needs?: string | string[];
  "timeout-minutes"?: unknown;
  concurrency?: unknown;
  strategy?: { "max-parallel"?: unknown; matrix?: unknown };
  steps?: { run?: unknown }[];
};

/**
 * The queue jobs count as 0 minutes: the shared-accounts queue (Q743,
 * scripts/e2e/wait-shared-accounts.mjs) waits only while ANOTHER run is at the
 * account lock, and the prod-load queue (Q1161, scripts/ci/wait-prod-load.mjs)
 * waits only while an OLDER scheduled run is in flight, which is the lateness
 * this model exists to keep rare, not a part of the run's own length. Their
 * 350-min timeouts are a stop, not a run length.
 */
const isAccountQueue = (j: YJob) =>
  (j.steps ?? []).some((st) => /scripts\/e2e\/wait-shared-accounts\.mjs|scripts\/ci\/wait-prod-load\.mjs/.test(String(st?.run ?? "")));

/**
 * A job that only a dispatch starts adds nothing to a SCHEDULED run, which is all this model spaces: the press sweep's
 * release legs (2026-12-27) go on past the night's six until every row is pressed.
 */
const DISPATCH_ONLY = /github\.event_name == 'workflow_dispatch'/;
const isDispatchOnly = (j: YJob) => DISPATCH_ONLY.test(String(j.if ?? "")) && !/\|\|/.test(String(j.if ?? ""));

/**
 * A job that sits out ONE of its workflow's crons (`github.event.schedule != '17 1 * * 4'`): prod-audit runs its two
 * halves on two days (2026-12-28), so each fire is modelled with the legs that fire starts, and only those.
 */
const sitsOut = (j: YJob, cron: string | undefined) => {
  const cond = String(j.if ?? "");
  return !!cron && !/\|\|/.test(cond) && cond.includes(`github.event.schedule != '${cron}'`);
};

function matrixEntries(matrix: unknown): number {
  if (matrix === undefined) return 1;
  if (typeof matrix !== "object" || matrix === null) {
    throw new Error("matrix is an expression; its size cannot be modelled");
  }
  const m = matrix as Record<string, unknown>;
  const axes = Object.entries(m).filter(([k]) => k !== "include" && k !== "exclude");
  // An axis chosen between literal lists, fromJSON(… && '[1,2]' || '[1]') (vacuity's unit legs), counts as its longest.
  const sizeOf = (k: string, v: unknown): number => {
    if (Array.isArray(v)) return v.length;
    const lists = /^\$\{\{ fromJSON\(.*\) \}\}$/.test(String(v)) ? [...String(v).matchAll(/'(\[[^\]']*\])'/g)].map((m) => (JSON.parse(m[1]) as unknown[]).length) : [];
    if (!lists.length) throw new Error(`matrix axis "${k}" is not a literal list`);
    return Math.max(...lists);
  };
  const product = axes.reduce((n, [k, v]) => n * sizeOf(k, v), 1);
  const include = Array.isArray(m.include) ? m.include.length : 0;
  // Upper bound: include entries may extend existing combinations rather than
  // add new ones, and excludes are ignored. Worst case is the point.
  return axes.length ? product + include : Math.max(include, 1);
}

/** Worst-case minutes from a run's start to its last job's end; with `cron`, of the run that fire starts. */
export function worstCaseMinutes(src: string, cron?: string): number {
  const doc = parseYaml(src) as { jobs?: Record<string, YJob> };
  const jobs = doc?.jobs ?? {};
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  /** Dispatch-only itself or sitting this cron out, or it needs the success of a job that is (press-N of its wait-N). */
  const offSchedule = (name: string): boolean => {
    const j = jobs[name];
    if (!j) return false;
    if (isDispatchOnly(j) || sitsOut(j, cron)) return true;
    const needs = j.needs === undefined ? [] : Array.isArray(j.needs) ? j.needs : [j.needs];
    return needs.some((n) => String(j.if ?? "").includes(`needs.${n}.result == 'success'`) && !/\|\|/.test(String(j.if ?? "")) && offSchedule(n));
  };
  const endOf = (name: string): number => {
    const hit = memo.get(name);
    if (hit !== undefined) return hit;
    const j = jobs[name];
    if (!j) throw new Error(`needs unknown job "${name}"`);
    if (visiting.has(name)) throw new Error(`job graph cycle at "${name}"`);
    visiting.add(name);
    const needs = j.needs === undefined ? [] : Array.isArray(j.needs) ? j.needs : [j.needs];
    const start = needs.reduce((mx, n) => Math.max(mx, endOf(n)), 0);
    const t = isAccountQueue(j) || offSchedule(name)
      ? 0
      : typeof j["timeout-minutes"] === "number"
        ? j["timeout-minutes"]
        : GITHUB_DEFAULT_TIMEOUT;
    const entries = matrixEntries(j.strategy?.matrix);
    const mp = typeof j.strategy?.["max-parallel"] === "number" ? j.strategy["max-parallel"] : entries;
    const perWave = j.concurrency ? 1 : Math.max(1, Math.min(mp, entries));
    const end = start + t * Math.ceil(entries / perWave);
    visiting.delete(name);
    memo.set(name, end);
    return end;
  };
  return Object.keys(jobs).reduce((mx, n) => Math.max(mx, endOf(n)), 0);
}

/** Workflows whose SCHEDULED runs enter the prod-load queue (Q1161) or, in a legacy fixture, the shared group. */
function inProdLoad(w: Wf): boolean {
  const { group } = concurrencyOf(w.src);
  return (
    usesQueue(w.src) ||
    group === SHARED_GROUP || (!!group && /github\.event_name\s*==\s*'schedule'\s*&&\s*'prod-load'/.test(group))
  );
}

export function overlapViolations(wfs: Wf[]): string[] {
  const out: string[] = [];
  const runs: { file: string; at: number; len: number }[] = [];
  for (const w of prodHitting(wfs)) {
    if (EXEMPT[w.file] || !inProdLoad(w)) continue;
    for (const cron of w.crons) {
      let len: number;
      try {
        len = worstCaseMinutes(w.src, cron);
      } catch (e) {
        out.push(`${w.file}: cannot model its worst-case run length: ${(e as Error).message}`);
        break;
      }
      let fires: number[];
      try {
        fires = fireMinutes(cron);
      } catch {
        continue; // rule 2/3 already report an unparseable cron
      }
      for (const at of fires) runs.push({ file: w.file, at, len });
    }
  }
  for (const a of runs) {
    for (const b of runs) {
      if (a === b) continue;
      const after = (((b.at - a.at) % WEEK) + WEEK) % WEEK;
      if (after > 0 && after < a.len) {
        out.push(
          `${b.file} (${fmt(b.at)}) is due ${after} min into ${a.file} (${fmt(a.at)}), ` +
            `whose worst case holds prod-load for ${a.len} min`,
        );
      }
    }
  }
  return out;
}

/**
 * FREE :17 SLOTS (docs/OPEN.md Q322). Every daily-or-rarer prod-load cron fires
 * at :17 on an odd hour (the 120-min grid rule 3's 90-min spacing leaves), so
 * the week holds 84 slots. A slot is FREE when no prod-load run fires in it and
 * no run's worst case (rule 5) still holds the group there: a new schedule, or
 * a raised timeout, can only land in a free one. Returns the free slots as
 * week-minutes.
 */
export function freeSlots(wfs: Wf[]): number[] {
  const runs: { at: number; len: number }[] = [];
  for (const w of prodHitting(wfs)) {
    if (EXEMPT[w.file] || !inProdLoad(w)) continue;
    for (const cron of w.crons) for (const at of fireMinutes(cron)) runs.push({ at, len: worstCaseMinutes(w.src, cron) });
  }
  const free: number[] = [];
  for (let slot = 60 + 17; slot < WEEK; slot += 120) {
    const busy = runs.some(({ at, len }) => {
      const after = (((slot - at) % WEEK) + WEEK) % WEEK;
      return after === 0 || after < len;
    });
    if (!busy) free.push(slot);
  }
  return free;
}

function loadWorkflows(): Wf[] {
  return readdirSync(WORKFLOWS)
    .filter((f) => /\.ya?ml$/.test(f))
    .map((file) => {
      const src = readFileSync(join(WORKFLOWS, file), "utf8");
      return { file, src, crons: cronsOf(src) };
    });
}

// Re-anchored 2026-10-04 (Q1161): prod-audit.yml no longer takes the shared group
// at all; it waits in the prod-load queue and holds a per-run group. Rule 1 must
// go red when that group is one of the shared name again (the 2026-09-21 bug).
// @mutate .github/workflows/prod-audit.yml | group: ${{ format('prod-audit-{0}', github.run_id) }} | group: ${{ format('prod-load-{0}', github.run_id) }}
// Rule 5 (Q318), red on the original bug: drift-detect or backup back at
// 05:17 / 07:17, inside the 03:17 press run's two-wave worst case; and a
// timeout raise alone (no cron moved) must widen the window and go red too.
// @mutate .github/workflows/db-drift-detect.yml | - cron: "17 13 * * *" | - cron: "17 5 * * *"
// Q1721 (2026-10-12), red on the original bug: the sweep back at Sun 07:17 covers
// db-drift-detect's Sunday fire (rule 5), and drift skipping Sundays again fails
// the every-day test below; so does e2e-journeys back at 60 min (its worst case
// covering the next run's slot; since 2026-12-27 five legs of 50 and 39 fill two slots exactly).
// @mutate .github/workflows/vacuity.yml | - cron: "17 5 * * 0" | - cron: "17 7 * * 0"
// @mutate .github/workflows/prod-audit.yml | needs: [preflight, prod-audit-4]\n    if: ${{ !cancelled() && needs.preflight.outputs.have_accounts == 'true' && inputs.vacuity_only == '' && github.event.schedule != '17 1 * * 0' }} | needs: [preflight, prod-audit-4]\n    if: ${{ !cancelled() && needs.preflight.outputs.have_accounts == 'true' && inputs.vacuity_only == '' }}
// @mutate .github/workflows/db-drift-detect.yml | - cron: "17 13 * * *" | - cron: "17 13 * * 1-6"
// @mutate .github/workflows/e2e-journeys.yml |     timeout-minutes: 50 # journeys leg (chromium) |     timeout-minutes: 56 # journeys leg (chromium)
// @mutate src/test/prodWorkflowSpacing.test.ts |     const t = isAccountQueue(j) \|\| offSchedule(name) |     const t = isAccountQueue(j)
// @mutate .github/workflows/press-every-control.yml | needs: [press-6]\n    if: ${{ !cancelled() && github.event_name == 'workflow_dispatch' && inputs.routes == '' }} | needs: [press-6]\n    if: ${{ !cancelled() }}
// @mutate .github/workflows/db-backup.yml | - cron: "17 15 * * *" | - cron: "17 7 * * *"
// @mutate .github/workflows/e2e-abuse-notifications.yml |     timeout-minutes: 60 |     timeout-minutes: 250
describe("prod-hitting workflow schedules", () => {
  const wfs = loadWorkflows();

  it("derives a non-trivial prod-hitting set from the workflow files", () => {
    const names = prodHitting(wfs).map((w) => w.file);
    // Sanity floor, not a registry: these are known to hit prod today, so a
    // broken derivation (e.g. a regex that matches nothing) cannot go green.
    for (const f of ["prod-audit.yml", "e2e-journeys.yml", "prod-errors.yml", "db-drift-detect.yml", "uptime.yml"]) {
      expect(names).toContain(f);
    }
  });

  it("every exemption names a real prod-hitting workflow and carries a reason", () => {
    const names = prodHitting(wfs).map((w) => w.file);
    for (const [file, reason] of Object.entries(EXEMPT)) {
      // A stale exemption is worse than none: it would silently cover a file
      // that no longer exists while the guard reports green.
      expect(names, `${file} is exempt but is not classified prod-hitting`).toContain(file);
      expect(reason.length, `${file} exemption needs a stated reason`).toBeGreaterThan(40);
    }
    // TWO-WAY: with its exemption lifted, an exempt workflow must still break
    // the frequency/spacing rules it is excused from. If it would pass them,
    // the exemption excuses nothing and must go.
    const saved = { ...EXEMPT };
    let unexempted: string[] = [];
    try {
      for (const k of Object.keys(EXEMPT)) delete EXEMPT[k];
      unexempted = violations(wfs);
    } finally {
      Object.assign(EXEMPT, saved);
    }
    const staleExempt = Object.keys(saved).filter((f) => !unexempted.some((v) => v.startsWith(`${f}: `)));
    expect(staleExempt.map((f) => `stale baseline entry ${f} — remove it (lower the baseline)`)).toEqual([]);
  });

  it("every rule-4 exemption names a real file that really is in the shared group", () => {
    const byName = Object.fromEntries(wfs.map((w) => [w.file, w]));
    for (const [file, reason] of Object.entries(DISPATCH_SHARES_GROUP)) {
      // A stale exemption is worse than none — it would silently cover a file
      // that no longer exists, or one that has since been given a safe group.
      expect(byName[file], `${file} is rule-4 exempt but is not a workflow file`).toBeDefined();
      expect(concurrencyOf(byName[file].src).group, `${file} is rule-4 exempt but is not in ${SHARED_GROUP}`).toBe(
        SHARED_GROUP,
      );
      expect(declaresDispatch(byName[file].src), `${file} is rule-4 exempt but takes no dispatch`).toBe(true);
      expect(reason.length, `${file} rule-4 exemption needs a stated reason`).toBeGreaterThan(40);
      // The exemption exists BECAUSE there is no job-level account lock. If one
      // appears, prod-load has stopped being load-bearing and the entry goes.
      // stripComments, because each of these files EXPLAINS the missing lock
      // by name in the comment above its group — the word being present is not
      // the lock being present.
      expect(
        stripComments(byName[file].src).includes("prod-lifecycle-shared-accounts"),
        `${file} now has a job-level account lock — drop its rule-4 exemption and split the dispatch`,
      ).toBe(false);
    }
  });

  it("every hourly own-group monitor is a real multi-fire prod workflow holding that group", () => {
    const prod = new Map(prodHitting(wfs).map((w) => [w.file, w]));
    const staleHourly = Object.entries(HOURLY_OWN_GROUP).filter(([file, group]) => {
      const w = prod.get(file);
      if (!w) return true;
      const perDay = w.crons.flatMap(fireMinutes).length / 7;
      return perDay <= 1 || concurrencyOf(w.src).group !== group;
    });
    expect(staleHourly.map(([f]) => `stale baseline entry ${f} — remove it (lower the baseline)`)).toEqual([]);
    expect(Object.keys(HOURLY_OWN_GROUP).length).toBeGreaterThan(1);
  });

  it("no overlaps, prod-load concurrency on each, nothing more often than hourly", () => {
    expect(violations(wfs)).toEqual([]);
  });

  // Q1721: db-drift-detect went Mon-Sat on 2026-10-12 because the weekly sweep
  // had no room, and nothing noticed the two-day gap. The daily database checks
  // (drift, backup) keep all seven days; make room in the week instead.
  it("Q1721: the daily database checks fire on every day of the week", () => {
    const daily = ["db-drift-detect.yml", "db-backup.yml"];
    const missing: string[] = [];
    for (const file of daily) {
      const w = wfs.find((x) => x.file === file);
      expect(w, `${file} exists`).toBeTruthy();
      const days = new Set(w!.crons.flatMap(fireMinutes).map((m) => Math.floor(m / 1440)));
      for (let d = 0; d < 7; d++) if (!days.has(d)) missing.push(`${file} does not fire on ${fmt(d * 1440).slice(0, 3)}`);
    }
    expect(missing).toEqual([]);
  });

  it("rule 5: no prod-load run is due while another's worst case still holds the group (Q318)", () => {
    const modelled = prodHitting(wfs).filter((w) => !EXEMPT[w.file] && inProdLoad(w));
    // Inventory floor: the model must see the long suites, or it proves nothing.
    expect(modelled.length).toBeGreaterThan(10);
    const press = wfs.find((w) => w.file === "press-every-control.yml")!;
    // Six leg jobs of 57 min in a chain, then the summary and notify.
    expect(worstCaseMinutes(press.src)).toBeGreaterThan(300);
    const print = modelled
      .map((w) => `${w.file}: ${worstCaseMinutes(w.src)} min @ ${w.crons.join(" ; ")}`)
      .join("\n");
    expect(overlapViolations(wfs), `worst-case run lengths:\n${print}`).toEqual([]);
  });

  // EXACT, both ways ("every number we track stays current"): a schedule that
  // takes a slot, or a timeout cut that frees one, updates this list in the
  // same commit. On 2026-09-23 it was EMPTY (Q322: 84 of 84 booked); cutting
  // prod-audit's timeout from 300 to its measured 100-min max x1.8 freed two.
  // @mutate .github/workflows/prod-audit.yml |     timeout-minutes: 55 # prod-audit leg 1 (Q889) |     timeout-minutes: 300 # prod-audit leg 1 (Q889)
  it("Q322: the free :17 slots in the prod-load week are exactly these", () => {
    const free = freeSlots(wfs).map(fmt);
    // 2026-09-27: open-done-when.yml took both (Sun + Thu 05:17).
    // 2026-10-01: the timeout cuts that put every shared-account lock holder
    // under 60 minutes (sharedAccountLockJobsAreShort) freed these two.
    // 2026-10-06: e2e-real-backend took both (nightly-red #2375): a11y-webkit-
    // prod's two locked engine legs hold the group past its old 11:17 Mon/Wed/Fri.
    // 2026-10-12 (Q1721): e2e-journeys' worst case 127 -> 119 freed Tue/Fri
    // 07:17 and Thu 11:17; open-done-when moved Sun/Thu 05:17 -> Tue/Fri 07:17 so
    // vacuity could start at Sun 05:17 and db-drift-detect got its Sunday back.
    // 2026-11-01 (OPS-2, B65): e2e-real-backend took Thu 05:17 (4 runs a week).
    // 2026-11-04 (Q2710, OPS-2 option A): quota-monitor left the prod-load week
    // (EXEMPT), freeing 23:17 every day; nightly-live-smoke took Sun/Mon/Wed.
    // 2026-12-15 (DEC-605): declutter-payout-proof took Thu 11:17 (its porch photo needs a daytime Chicago run).
    // 2026-12-27: e2e-journeys runs in five legs (240 min, two slots a run: Tue/Fri 05:17, Thu 07:17). open-done-when
    // took Tue and Fri 23:17 and edge-function-smoke Thu 23:17, the short runs that sat in its second slot.
    expect(free).toEqual(["Sat 23:17"]);
  });

  it("a dispatch-only leg, and the leg that needs it, add nothing to a scheduled run; any other leg does", () => {
    const legs = (cond: string) =>
      `jobs:\n  one:\n    timeout-minutes: 50\n  wait:\n    needs: [one]\n    if: \${{ !cancelled()${cond} }}\n    timeout-minutes: 5\n` +
      "  two:\n    needs: [wait]\n    if: ${{ !cancelled() && needs.wait.result == 'success' }}\n    timeout-minutes: 50\n";
    expect(worstCaseMinutes(legs(" && github.event_name == 'workflow_dispatch' && inputs.routes == ''"))).toBe(50);
    expect(worstCaseMinutes(legs(""))).toBe(105);
    // "schedule or dispatch" runs on a schedule.
    expect(worstCaseMinutes(legs(" && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')"))).toBe(105);
  });

  it("a leg that sits one cron out counts on the others only, and a leg choice counts as its longest list", () => {
    const day = (n: number, cron: string) => `  ${n === 1 ? "sun" : "thu"}:\n    if: github.event.schedule != '${cron}'\n    timeout-minutes: ${n * 50}\n`;
    const src = `jobs:\n${day(1, "17 1 * * 4")}${day(2, "17 1 * * 0")}`;
    expect([worstCaseMinutes(src, "17 1 * * 0"), worstCaseMinutes(src, "17 1 * * 4"), worstCaseMinutes(src)]).toEqual([50, 100, 100]);
    // The real one: neither half fits beside the other before the next run is due.
    const audit = wfs.find((w) => w.file === "prod-audit.yml")!;
    expect(audit.crons).toHaveLength(2);
    for (const c of audit.crons) expect(worstCaseMinutes(audit.src, c), c).toBeLessThanOrEqual(240);
    expect(worstCaseMinutes(audit.src)).toBeGreaterThan(400);
    const legs = (axis: string) => `jobs:\n  a:\n    timeout-minutes: 10\n    strategy:\n      max-parallel: 1\n      matrix:\n        leg: ${axis}\n`;
    expect(worstCaseMinutes(legs("${{ fromJSON(github.event_name == 'schedule' && '[1,2,3]' || '[1]') }}"))).toBe(30);
    expect(() => worstCaseMinutes(legs("${{ inputs.legs }}"))).toThrow(/not a literal list/);
  });

  it("rule 5 can fail: the Q318 shape (press 03:17 with two waves, drift 05:17, backup 07:17) is red", () => {
    const job = (extra: string) => `jobs:\n  a:\n    runs-on: x\n${extra}`;
    const suite = (file: string, cron: string, jobs: string): Wf => ({
      file,
      src:
        `on:\n  schedule:\n    - cron: "${cron}"\nconcurrency:\n  group: prod-load\n  cancel-in-progress: false\n` +
        `env:\n  PLAYWRIGHT_POSTER_EMAIL: x\n${jobs}`,
      crons: [cron],
    });
    const pressSrc =
      "jobs:\n  press:\n    timeout-minutes: 150\n    strategy:\n      max-parallel: 2\n      matrix:\n        shard: [1, 2, 3, 4]\n" +
      "  cleanup:\n    needs: [press]\n    timeout-minutes: 15\n  notify:\n    needs: [press, cleanup]\n    timeout-minutes: 5\n";
    expect(worstCaseMinutes(pressSrc)).toBe(320);
    // One wave (no max-parallel) is 170: the pre-Q317 shape fitted before 05:17... barely.
    expect(worstCaseMinutes(pressSrc.replace("      max-parallel: 2\n", ""))).toBe(170);
    // A matrix job holding a job-level group runs its entries one at a time.
    expect(
      worstCaseMinutes("jobs:\n  a:\n    timeout-minutes: 60\n    concurrency:\n      group: g\n    strategy:\n      matrix:\n        include:\n          - p: 1\n          - p: 2\n"),
    ).toBe(120);
    // No timeout-minutes means GitHub's 360.
    expect(worstCaseMinutes(job(""))).toBe(360);
    const q318 = [
      suite("press-every-control.yml", "17 3 * * 1,3,6", pressSrc),
      suite("db-drift-detect.yml", "17 5 * * *", job("    timeout-minutes: 5\n")),
      suite("db-backup.yml", "17 7 * * *", job("    timeout-minutes: 30\n")),
    ];
    const v = overlapViolations(q318);
    expect(v.some((s) => s.startsWith("db-drift-detect.yml (Mon 05:17) is due 120 min into press-every-control.yml"))).toBe(true);
    expect(v.some((s) => s.startsWith("db-backup.yml (Mon 07:17) is due 240 min into press-every-control.yml"))).toBe(true);
    // Rule 3 alone was green on this exact shape — that is the gap rule 5 closes.
    expect(violations(q318)).toEqual([]);
    // Move the DB jobs past the press window and it is green.
    expect(
      overlapViolations([
        q318[0],
        suite("db-drift-detect.yml", "17 13 * * *", job("    timeout-minutes: 5\n")),
        suite("db-backup.yml", "17 15 * * *", job("    timeout-minutes: 30\n")),
      ]),
    ).toEqual([]);
    // An expression matrix cannot be sized, so it is reported rather than guessed.
    expect(
      overlapViolations([suite("x.yml", "17 3 * * 1", "jobs:\n  a:\n    timeout-minutes: 5\n    strategy:\n      matrix: ${{ fromJSON(needs.p.outputs.m) }}\n")])
        .some((s) => s.includes("cannot model")),
    ).toBe(true);
  });

  it("can fail: the pre-2026-09-14 shape is red", () => {
    const bad: Wf[] = [
      {
        file: "a.yml",
        src: `on:\n  schedule:\n    - cron: "10 9 * * *"\nconcurrency:\n  group: x\n  cancel-in-progress: true\nenv:\n  PLAYWRIGHT_POSTER_EMAIL: y\n`,
        crons: ["10 9 * * *"],
      },
      {
        file: "b.yml",
        src: `on:\n  schedule:\n    - cron: "40 8 * * *"\nconcurrency:\n  group: prod-load\n  cancel-in-progress: false\n# fncmgoasalhdgfwzhsqa\nx: E2E_SUPABASE_URL\n`,
        crons: ["40 8 * * *"],
      },
      {
        file: "c.yml",
        src: `on:\n  schedule:\n    - cron: "*/15 * * * *"\nconcurrency:\n  group: prod-load\n  cancel-in-progress: false\nx: SUPABASE_PROJECT_REF\n`,
        crons: ["*/15 * * * *"],
      },
    ];
    const v = violations(bad);
    expect(v.some((s) => s.includes("a.yml: workflow-level concurrency group"))).toBe(true);
    expect(v.some((s) => s.includes("cancel-in-progress is \"true\""))).toBe(true);
    expect(v.some((s) => s.includes("30 min apart"))).toBe(true);
    expect(v.some((s) => s.includes("every 15 min"))).toBe(true);
    // Comment-only or build-constant-only references do not make a workflow prod-hitting.
    expect(prodHitting([{ file: "d.yml", src: "# fncmgoasalhdgfwzhsqa\n", crons: ["0 5 * * *"] }])).toEqual([]);
    expect(prodHitting([{ file: "d3.yml", src: "env:\n  PLAYWRIGHT_WEB_SERVER: \"1\"\n", crons: ["0 5 * * *"] }])).toEqual([]);
    expect(
      prodHitting([
        { file: "d2.yml", src: "env:\n  VITE_SUPABASE_URL: https://fncmgoasalhdgfwzhsqa.supabase.co\n", crons: ["0 5 * * *"] },
      ]),
    ).toEqual([]);
    // The exemption lifts frequency/spacing ONLY, and only by name.
    const tenMin = 'on:\n  schedule:\n    - cron: "*/10 * * * *"\nx: /rest/v1/open_jobs_browse\n';
    const wf = (file: string, concurrency: string): Wf => ({
      file,
      src: `${tenMin}concurrency:\n${concurrency}`,
      crons: ["*/10 * * * *"],
    });
    // Same file shape, not named in EXEMPT -> still red on frequency.
    expect(violations([wf("not-exempt.yml", "  group: prod-load\n  cancel-in-progress: false\n")]).some((v) => v.includes("every 10 min"))).toBe(true);
    // Named in EXEMPT with its own group -> green.
    expect(violations([wf("uptime.yml", "  group: uptime\n  cancel-in-progress: false\n")])).toEqual([]);
    // Exempt but parked in prod-load -> red (it would cancel queued suites).
    expect(violations([wf("uptime.yml", "  group: prod-load\n  cancel-in-progress: false\n")]).some((v) => v.includes("must NOT sit in prod-load"))).toBe(true);
    // Exempt but cancelling in progress -> red.
    expect(violations([wf("uptime.yml", "  group: uptime\n  cancel-in-progress: true\n")]).some((v) => v.includes("cancel-in-progress"))).toBe(true);

    // Rule 4, shown RED ON THE ORIGINAL BUG: this is the exact concurrency
    // shape e2e-journeys.yml and nightly-webkit.yml carried on 2026-09-21,
    // when a four-minute burst of dispatches cancelled them both.
    const asDispatched = (file: string, group: string): Wf => ({
      file,
      src:
        `on:\n  schedule:\n    - cron: "17 3 * * 2"\n  workflow_dispatch:\n` +
        `concurrency:\n  group: ${group}\n  cancel-in-progress: false\n` +
        `env:\n  PLAYWRIGHT_POSTER_EMAIL: x\n`,
      crons: ["17 3 * * 2"],
    });
    const rule4 = (v: string[]) => v.filter((s) => s.includes("declares workflow_dispatch"));
    // The rule-4 exemption is BY NAME and lifts nothing else: the same file
    // shape not named in DISPATCH_SHARES_GROUP is still red.
    // The list is empty today, so a stand-in entry proves the mechanism.
    DISPATCH_SHARES_GROUP["exempt-suite.yml"] = "stand-in entry for this test only";
    try {
      expect(rule4(violations([asDispatched("exempt-suite.yml", "prod-load")]))).toEqual([]);
      expect(rule4(violations([asDispatched("not-exempt-suite.yml", "prod-load")]))).toHaveLength(1);
    } finally {
      delete DISPATCH_SHARES_GROUP["exempt-suite.yml"];
    }
    // a11y-webkit-prod left on 2026-09-26 (its `fixtures` job holds the lock).
    expect(rule4(violations([asDispatched("a11y-webkit-prod.yml", "prod-load")]))).toHaveLength(1);
    // press-every-control left the exemption on 2026-09-26 (docs/OPEN.md Q326):
    // its press job now holds the job-level account lock, so its dispatch is
    // split like every other suite's; the old shape is red again.
    expect(rule4(violations([asDispatched("press-every-control.yml", "prod-load")]))).toHaveLength(1);
    // The pre-fix shape: dispatchable, and parked in the shared group.
    expect(rule4(violations([asDispatched("e2e-journeys.yml", "prod-load")]))).toHaveLength(1);
    expect(rule4(violations([asDispatched("nightly-webkit.yml", "prod-load")]))).toHaveLength(1);
    // The fix: prod-load for a schedule, its own group for anything else.
    expect(
      violations([
        asDispatched(
          "e2e-journeys.yml",
          "${{ github.event_name == 'schedule' && 'prod-load' || format('e2e-journeys-{0}', github.run_id) }}",
        ),
      ]),
    ).toEqual([]);
    // Rule 4 is about the SHARED group only. prod-errors sits alone in its own
    // constant group, so a dispatch there can only ever cancel itself.
    expect(
      rule4(
        violations([
          {
            file: "prod-errors.yml",
            src: 'on:\n  schedule:\n    - cron: "47 5 * * *"\n  workflow_dispatch:\nconcurrency:\n  group: prod-errors\n  cancel-in-progress: false\nx: SUPABASE_PROJECT_REF\n',
            crons: ["47 5 * * *"],
          },
        ]),
      ),
    ).toEqual([]);
    // A schedule-only workflow cannot lose a dispatch it cannot receive.
    expect(
      rule4(
        violations([
          {
            file: "cron-only.yml",
            src: 'on:\n  schedule:\n    - cron: "17 3 * * 2"\nconcurrency:\n  group: prod-load\n  cancel-in-progress: false\nenv:\n  PLAYWRIGHT_POSTER_EMAIL: x\n',
            crons: ["17 3 * * 2"],
          },
        ]),
      ),
    ).toEqual([]);
    // A `workflow_dispatch:` that is only mentioned in a comment is not one.
    expect(declaresDispatch("on:\n  # workflow_dispatch:\n  schedule:\n")).toBe(false);
    expect(declaresDispatch("on:\n  workflow_dispatch:\n")).toBe(true);

    // Day-of-week aware: same time on different days is not a collision.
    expect(
      violations([
        { file: "e.yml", src: "concurrency:\n  group: prod-load\n  cancel-in-progress: false\nPLAYWRIGHT_X", crons: ["17 3 * * 1"] },
        { file: "f.yml", src: "concurrency:\n  group: prod-load\n  cancel-in-progress: false\nPLAYWRIGHT_X", crons: ["17 3 * * 2"] },
      ]),
    ).toEqual([]);
  });
});

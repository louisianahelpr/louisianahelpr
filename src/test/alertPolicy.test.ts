/**
 * The #ops-alerts severity policy (supabase/functions/_shared/alertPolicy.ts).
 *
 * 2026-09-14: every admin push fell back to Slack as "Admin alert undeliverable
 * — no push token", once per admin, and every error_logs row posted too. The
 * replacement rule is "critical posts, the rest is the daily digest" — which is
 * only safe if nothing that puts money or security at risk can land in the
 * digest. These tests pin that, from the edge functions' own source.
 *
 * PRESENT vs CORRECT. This does not merely assert a policy module exists: it
 * runs the policy (postsImmediately / normalizeSeverity / effectiveSeverity's
 * kind floor), then re-derives the money and security alert titles from every
 * `postSlackOpsAlert({...})` call site in the tree and requires each to resolve
 * critical, and then compares all THREE copies of the critical-source list (the
 * TS policy, the notify trigger, the BEFORE-INSERT stamp) against each other.
 * A policy that is present but wrong fails on the second and third of those.
 *
 * COVERAGE LIMIT, on the record: the SQL halves read migration TEXT. A trigger
 * function replaced directly in the live database — or dropped there — is
 * invisible; only `pg_get_functiondef` against prod would see it.
 *
 * @mutate supabase/functions/_shared/alertPolicy.ts | includes(kind)) return 'critical' | includes(kind)) return 'warning'
 * @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |       kind: "job_auto_cancelled",\n      severity: "warning", |       kind: "money_at_risk",\n      severity: "warning",
 * @mutate supabase/functions/_shared/alertPolicy.ts |   'money_at_risk',\n |   'money_at_risk',\n  'job_auto_cancelled',\n
 * @mutate supabase/functions/_shared/alertPolicy.ts | 'rls-escalation-refused', | 'rls-escalation-tolerated',
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  CRITICAL_ERROR_LOG_SOURCES,
  CRITICAL_KINDS,
  adminPushEventKey,
  adminPushSeverity,
  effectiveSeverity,
  normalizeSeverity,
  postsImmediately,
  SLACK_THROTTLE_MINUTES,
  utcDayStartIso,
} from "../../supabase/functions/_shared/alertPolicy";

// ALERT_POLICY_FUNCTIONS_DIR lets the red run point at a pre-fix checkout.
const FUNCTIONS = process.env.ALERT_POLICY_FUNCTIONS_DIR ?? join(process.cwd(), "supabase", "functions");

type Call = { file: string; line: number; kind: string | null; severity: string | null; title: string };

/** Every `postSlackOpsAlert({...})` call site, with its literal kind/severity/title. */
export function slackAlertCallSites(read: (file: string) => string, files: string[]): Call[] {
  const out: Call[] = [];
  for (const file of files) {
    const s = read(file);
    for (const m of s.matchAll(/postSlackOpsAlert\(\{/g)) {
      let depth = 1;
      let j = m.index! + m[0].length;
      while (depth && j < s.length) {
        if (s[j] === "{") depth++;
        else if (s[j] === "}") depth--;
        j++;
      }
      const body = s.slice(m.index! + m[0].length, j);
      const lit = (key: string) => new RegExp(`${key}:\\s*["']([\\w_]+)["']`).exec(body)?.[1] ?? null;
      out.push({
        file,
        line: s.slice(0, m.index!).split("\n").length,
        kind: lit("kind"),
        severity: lit("severity"),
        title: (/title:\s*([^\n]+)/.exec(body)?.[1] ?? "").trim(),
      });
    }
  }
  return out;
}

/**
 * ONE function's text out of a migration, bounded at the next
 * `CREATE OR REPLACE FUNCTION` — never `slice(indexOf(...))` to the end of the
 * file. That unbounded shape is how the money lane's `job_tracking` policy test
 * ended up satisfied by a different policy further down, and how this repo's
 * ban-evasion guard ended up satisfied by a repair block (both 2026-09-20).
 * Both functions below live in ONE migration, so it applies directly here.
 */
function functionText(sql: string, marker: string): string {
  const start = sql.indexOf(marker);
  expect(start, `${marker} is not in the migration that was selected for it`).toBeGreaterThan(-1);
  const rest = sql.slice(start);
  const next = rest.indexOf("CREATE OR REPLACE FUNCTION", marker.length);
  return next === -1 ? rest : rest.slice(0, next);
}

function tsFiles(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const full = join(dir, e);
    if (statSync(full).isDirectory()) {
      if (e !== "_shared" && e !== "node_modules") tsFiles(full, acc);
    } else if (e.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

/**
 * Money and security alerts the 2026-09-14 review found would have been demoted
 * to the digest by their call-site `severity: 'warning'`. Matched on title so a
 * renamed kind cannot hide one; each must resolve critical.
 */
const MUST_PAGE = [
  /Helpr payout failed/,
  /Helpr payout canceled/,
  /Helpr payout reversed/,
  /Refund ledger write failed/,
  /payment_refunds ledger write failed/,
  /Partial refund ledger write failed/,
  /Dispute refund aborted/,
  /General refund aborted/,
  /Dispute split aborted/,
  /Dispute split refund ledger write failed/,
  /Dispute settled but its record stayed open/,
  /Admin money action left no audit trail/,
  /escrow remainder unallocated/,
  /Money reconciliation (found|ran degraded)/,
  /Subscription reconciliation (found|ran degraded)/,
  /Banned identity attempted to re-verify/,
  // "Instant-payout fee NOT collected" left with OWN-7 (owner 2026-12-11, bank-only payouts): instant-payout creates no
  // payout and takes no fee, so no call site can raise it.
  /Cancellation-fee payout not sent/,
  /Cancelled bank-payment job — the poster's gift card was NOT returned/,
];

/**
 * Q2075 (lh-money-escrow review of 56346b5eb, #7): DESIGNED outcomes that need
 * no one, so they must not page. Matched on title; each must resolve to the
 * severity its call passes, never critical.
 */
const MUST_NOT_PAGE = [
  /A hired job's bank payment failed — job cancelled/,
];

/** The newest definition of notify_slack_on_error_log — the one prod runs. */
function latestTriggerSql(): string {
  const dir = join(__dirname, "..", "..", "supabase", "migrations");
  const hits = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .filter((b) => b.includes("FUNCTION public.notify_slack_on_error_log()"));
  expect(hits.length, "notify_slack_on_error_log must be defined somewhere").toBeGreaterThan(0);
  return hits[hits.length - 1];
}

describe("alertPolicy", () => {
  it("EVERY severity posts — a dropped severity looks like a healthy system", () => {
    // Reversed on 2026-09-22, deliberately. The old rule ("few and meaningful")
    // sent warning and info to send_ops_daily_digest — which is itself a cron,
    // `ops-daily-digest`. When pg_cron refused to start 457 jobs that day, the
    // digest was one of the nine daily jobs that never ran, so the outage was
    // reported at 'error', routed to the digest, and the digest was part of the
    // outage. Nine hours, nobody told.
    //
    // Owner: "I feel like medium and low alerts should show in slack also so
    // that can be fixed." Volume is now handled by SLACK_THROTTLE_MINUTES, not
    // by dropping tiers on the floor.
    expect(postsImmediately("critical")).toBe(true);
    expect(postsImmediately("warning")).toBe(true);
    expect(postsImmediately("info")).toBe(true);
    expect(postsImmediately("info", "digest")).toBe(true);
  });

  it("the throttle is what keeps the channel readable, and it rises with quietness", () => {
    // Measured over the 7 days to 2026-09-22: 629 error_logs rows (~90/day).
    // Posted raw that drowns #ops-alerts; one-per-source-per-window it is ~12.
    const t = SLACK_THROTTLE_MINUTES;
    expect(t.fatal).toBeLessThan(t.error);
    expect(t.error).toBeLessThan(t.warning);
    expect(t.warning).toBeLessThan(t.info);
    // A throttle of 0 would mean "post every row" — the noise the 2026-09-14
    // policy existed to prevent, reintroduced by the back door.
    for (const [sev, mins] of Object.entries(t)) {
      expect(mins, `${sev} must have a real throttle window`).toBeGreaterThan(0);
    }
  });

  it("the SQL trigger's throttle windows match SLACK_THROTTLE_MINUTES", () => {
    // Same reason CRITICAL_ERROR_LOG_SOURCES is pinned below: two copies of a
    // policy drift, and the SQL one is the half that actually runs in prod.
    const sql = latestTriggerSql();
    for (const [sev, mins] of Object.entries(SLACK_THROTTLE_MINUTES)) {
      const re = new RegExp(`WHEN '${sev}'\\s+THEN interval '${mins} minutes'`);
      expect(
        re.test(sql),
        `notify_slack_on_error_log must throttle '${sev}' at ${mins} minutes to match ` +
          `SLACK_THROTTLE_MINUTES in alertPolicy.ts. Change both or neither.`,
      ).toBe(true);
    }
  });

  it("a client-written row still never pages, at any severity", () => {
    // The guard that matters MORE now that warning and info post: a row a
    // browser can write must not be able to reach an operator.
    const sql = latestTriggerSql();
    expect(sql).toMatch(/NEW\.tags ->> 'origin' = 'client'[\s\S]{0,80}?RETURN NEW;/);
  });

  it("keeps the SQL watchers' 'error' critical, and a missing severity is a warning", () => {
    expect(normalizeSeverity("error")).toBe("critical");
    expect(normalizeSeverity("bogus")).toBe("critical");
    expect(normalizeSeverity(undefined)).toBe("warning");
    expect(normalizeSeverity("info")).toBe("info");
  });

  it("kind floor: every money/security kind is critical whatever severity the call passes", () => {
    for (const kind of CRITICAL_KINDS) {
      for (const sev of ["info", "warning", undefined]) {
        expect(effectiveSeverity(kind, sev), `${kind} + ${String(sev)}`).toBe("critical");
      }
    }
    expect(effectiveSeverity("dispute_won", "info")).toBe("info");
    expect(effectiveSeverity("custom", "warning")).toBe("warning");
  });

  it("every reviewed money/security alert call site pages (static, from source)", () => {
    const calls = slackAlertCallSites((f) => readFileSync(f, "utf8"), tsFiles(FUNCTIONS));
    const demoted: string[] = [];
    for (const re of MUST_PAGE) {
      const hits = calls.filter((c) => re.test(c.title));
      expect(hits.length, `no call site found for ${re}`).toBeGreaterThan(0);
      for (const c of hits) {
        // A dynamic severity (e.g. `severity: worst`) is read as warning: it counts only if the kind floors it.
        const sev = effectiveSeverity(c.kind ?? undefined, c.severity ?? "warning");
        if (sev !== "critical") demoted.push(`${c.file.replace(FUNCTIONS, "")}:${c.line} ${c.title}`);
      }
    }
    expect(demoted).toEqual([]);
  });

  it("a designed outcome (the failed-bank-payment auto-cancel) posts as a warning, not a page (Q2075)", () => {
    const calls = slackAlertCallSites((f) => readFileSync(f, "utf8"), tsFiles(FUNCTIONS));
    for (const re of MUST_NOT_PAGE) {
      const hits = calls.filter((c) => re.test(c.title));
      expect(hits.length, `no call site found for ${re}`).toBeGreaterThan(0);
      for (const c of hits) {
        expect(c.kind, `${c.title}: kind`).toBe("job_auto_cancelled");
        expect(effectiveSeverity(c.kind ?? undefined, c.severity ?? "warning"), c.title).toBe("warning");
      }
    }
    expect((CRITICAL_KINDS as readonly string[]).includes("job_auto_cancelled")).toBe(false);
  });

  it("the SQL trigger's critical sources equal CRITICAL_ERROR_LOG_SOURCES", () => {
    const dir = join(process.cwd(), "supabase", "migrations");
    const latest = readdirSync(dir)
      .filter((f) => readFileSync(join(dir, f), "utf8").includes("FUNCTION public.notify_slack_on_error_log()"))
      .sort()
      .pop()!;
    const sql = readFileSync(join(dir, latest), "utf8");
    const fn = functionText(sql, "FUNCTION public.notify_slack_on_error_log()");
    const arr = fn.slice(fn.indexOf("ARRAY["), fn.indexOf("];"));
    const sqlSources = [...arr.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    expect(sqlSources).toEqual([...CRITICAL_ERROR_LOG_SOURCES].sort());
  });

  it("the BEFORE-INSERT stamp guards the same sources the trigger pages on", () => {
    // Three copies of one list (TS policy, notify trigger, origin stamp). The
    // stamp is what stops a browser writing one of these sources; if it drifts
    // from the trigger's list, a forged row starts paging again.
    const dir = join(process.cwd(), "supabase", "migrations");
    const latest = readdirSync(dir)
      .filter((f) => readFileSync(join(dir, f), "utf8").includes("FUNCTION public.stamp_error_log_origin()"))
      .sort()
      .pop()!;
    const sql = readFileSync(join(dir, latest), "utf8");
    const fn = functionText(sql, "FUNCTION public.stamp_error_log_origin()");
    const arr = fn.slice(fn.indexOf("ARRAY["), fn.indexOf("];"));
    const stampSources = [...arr.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    expect(stampSources).toEqual([...CRITICAL_ERROR_LOG_SOURCES].sort());
    // And it must stay SECURITY INVOKER: a definer function reads its own
    // owner from current_user and would stamp every row 'server'.
    // Any dollar-quote tag: a `$fn$`-only search returned -1 on a `$function$`
    // body and sliced in the NEXT function's header (20260923094457).
    const bodyAt = fn.search(/\bAS\s+\$[A-Za-z_0-9]*\$/);
    expect(bodyAt, `${latest}: stamp_error_log_origin body not found`).toBeGreaterThan(-1);
    const header = fn.slice(0, bodyAt);
    expect(header).not.toMatch(/SECURITY DEFINER/);
  });

  it("admin fallbacks are critical unless known informational", () => {
    expect(adminPushSeverity("Dispute split did not settle")).toBe("critical");
    expect(adminPushSeverity("Payout blocked — charge not captured")).toBe("critical");
    expect(adminPushSeverity("Something nobody classified")).toBe("critical");
    expect(adminPushSeverity("New member joined")).toBe("info");
    expect(adminPushSeverity("Dispute auto-resolved")).toBe("info");
  });

  it("admin fallback dedupe is per EVENT: one fan-out is one key, two jobs are two", () => {
    const toAdminA = { title: "Dispute split did not settle", link: "/admin?view=disputes&job=bb2c3732" };
    const toAdminB = { ...toAdminA };
    const otherJob = { ...toAdminA, link: "/admin?view=disputes&job=84f1c545" };
    expect(adminPushEventKey(toAdminA)).toBe(adminPushEventKey(toAdminB));
    expect(adminPushEventKey(toAdminA)).not.toBe(adminPushEventKey(otherJob));
  });

  it("the once-per-day window starts at UTC midnight", () => {
    expect(utcDayStartIso(new Date("2026-09-14T23:59:00-05:00"))).toBe("2026-09-15T00:00:00.000Z");
  });
});

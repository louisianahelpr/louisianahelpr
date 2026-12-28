/*
 * CLASS GUARD (Q52, 2026-09-23): a live check that cannot read, or reads
 * NOTHING, must not exit 0.
 *
 * ── Why ────────────────────────────────────────────────────────────────────
 * The owner: "nothing is a false positive or going green if it's not truly
 * green". The same night found checks green while checking nothing. Among the
 * scripts that read prod / GitHub / Stripe (measured by this file's own
 * inventory, 2026-09-23):
 *
 *   check-stripe-webhook-events   an EMPTY endpoint list graded "sandbox is
 *                                 off, drift not graded" -> PASS (exit 0).
 *   check-test-account-strikes    1 of 6 accounts returned -> the other 5
 *                                 printed as "not on this project" -> PASS.
 *   audit/write-contract --refresh a catalog of {tables:{}, functions:{}} passed
 *                                 its shape test and would overwrite the
 *                                 committed snapshot.
 *   audit/function-body-drift     a migration parse of zero functions compared
 *                                 nothing -> OK.
 *   audit/cross-account-authz,    printed LEAK / FAILED and exited 0 always.
 *   audit/two-account-journey
 *   audit/prod-seed --verify      a failed anon read counted as zero leaks.
 *   audit/rail-overlap-probe      a signed-out run (rail never open) -> 0.
 *   audit/walk-every-control      an empty or harness-errored walk -> 0.
 *
 * ── How ────────────────────────────────────────────────────────────────────
 * The inventory is DERIVED: every scripts/check-*.mjs and scripts/audit/*.mjs
 * whose CODE (comments stripped) names a live source. Each is then either
 * RUN here against an injected failed read AND an injected empty read — a stub
 * `supabase` / `gh` / `npx` first on PATH, and a local HTTP stub for the REST /
 * Management / Stripe APIs and edge functions (via LH_SUPABASE_API_BASE,
 * LH_STRIPE_API_BASE, LH_SUPABASE_FUNCTIONS_BASE, SUPABASE_URL) — and must exit non-zero FOR THAT REASON (its own message, not
 * any crash), or it is in NOT_HERMETIC with a reason. Both lists are two-way.
 */

// @mutate scripts/check-identity-linking.mjs | if (!usePsql && verdict.identities_table !== true) { | if (false) {
// @mutate scripts/check-identity-linking.mjs | if (!cover) failed = true; | if (false) failed = true;
// @mutate scripts/check-identity-linking.mjs | ["hook_before_user_created_enabled", true, | ["hook_before_user_created_enabled", false,
// @mutate scripts/check-unvalidated-constraints.mjs | if (n === 0) { | if (n === -1) {
// @mutate scripts/check-unvalidated-constraints.mjs | failed = true; // stale entry | // stale entry
// @mutate scripts/check-anon-table-grants.mjs | if (!tablesChecked \|\| !Array.isArray(offenders)) { | if (false) {
// @mutate scripts/check-ban-gate-coverage.mjs | if (!tablesChecked \|\| !Number(row?.has_ban_helper) \|\| !Array.isArray(offenders)) { | if (false) {
// @mutate scripts/check-stripe-webhook-events.mjs |   if (!FUNCTIONS_BASE_OK) { |   if (false) {
// @mutate scripts/lib/stripeWebhookGuard.mjs | fail(\n      `No enabled live-mode endpoint | notes.push(\n      `No enabled live-mode endpoint
// @mutate scripts/check-test-account-strikes.mjs | if (missing.length) { | if (false) {
// @mutate scripts/audit/write-contract.mjs | if (nTables < 20 \|\| nFunctions < 50) { | if (false) {
// @mutate scripts/check-staleness.mjs | if (process.env.CI) throw new Error( | if (false) throw new Error(
// @mutate scripts/audit/function-body-drift.mjs | if (!Array.isArray(rows) \|\| rows.length < 50 \|\| typeof rows[0].prosrc !== "string") throw | if (false) throw
// @mutate scripts/audit/cross-account-authz.mjs | if (leaks) process.exit(1); |
// @mutate scripts/check-migration-provenance.mjs |   if (!state) { |   if (false) {
// @mutate scripts/check-deployed-functions.mjs |   if (!deployed.length) { |   if (false) {
// @mutate scripts/check-migration-provenance.mjs | could not check migration provenance: ${e.message}`);\n  process.exit(2); | could not check migration provenance: ${e.message}`);\n  process.exit(0);
// @mutate scripts/check-storage-refs.mjs | if (refs.length === 0) { | if (false) {
// @mutate scripts/check-stripe-restore-drift.mjs | if (!isStripeList(body)) unmeasured( | if (false) unmeasured(
// @mutate scripts/check-stripe-restore-drift.mjs | if (Object.values(dbCounts).every((n) => n === 0)) { | if (false) {
// @mutate scripts/check-edge-build-stamps.mjs | if (result.mismatched.length) {\n  for | if (false) {\n  for
// @mutate scripts/check-native-sign-in-config.mjs | if (idList(config[key]) === null) couldNot( | if (false) couldNot(
// @mutate scripts/check-shops-ai-live.mjs | if (items.length === 0) couldNot( | if (false) couldNot(
// @mutate scripts/check-shops-ai-live.mjs | if (!r.ok) throw new Error(`GET ${q.split("?")[0]} → ${r.status}`); | if (false) throw new Error("");

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFile } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { deriveSignInIds, readSignInSources } from "../../scripts/lib/nativeSignInIds.mjs";

const ROOT = resolve(__dirname, "..", "..");

/**
 * Code only: drop whole comment LINES (`//`, `/*`, ` *`). Deliberately line-based
 * rather than a character scanner: with src/test/helpers/blankNonCode's
 * blankComments (which does not model regex literals) this file's inventory
 * silently LOST check-stripe-webhook-events.mjs (measured 2026-09-23) — its live
 * fetch came back blanked. Dropping a whole line can never swallow code on
 * another line.
 */
const stripComments = (s: string) =>
  s
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
    .join("\n");

/** A live source: prod DB / REST / auth, the Management or Stripe API, a prod edge function, GitHub, or a minted prod session. */
// A string is a plain substring marker (hostnames are matched as text in source, never as a URL to validate).
const LIVE_MARKERS: (RegExp | string)[] = [
  /\(\s*["'`]supabase["'`]\s*,\s*\[/, // execFileSync("supabase", [...])
  /\bsupabaseDbQuery\s*\(/, // the CLI's `db query`, through scripts/lib/supabaseDbQuery.mjs (Q1176)
  /\[\s*["'`]supabase["'`]\s*,\s*["'`]gen/, // npx supabase gen types
  /\(\s*["'`]gh["'`]\s*,/, // execFileSync("gh", ...)
  /\(\s*["'`]psql["'`]/,
  "api.supabase.com",
  "api.stripe.com",
  // A prod edge-function call (check-stripe-webhook-events reads Stripe through
  // stripe-webhook-config-check; its base is overridable only for this test).
  /LH_SUPABASE_FUNCTIONS_BASE/,
  /\.supabase\.co\b/,
  /\/rest\/v1\//,
  /\/auth\/v1\//,
  /test-signin-link\.mjs/,
];

const candidates = [
  ...readdirSync(join(ROOT, "scripts")).filter((f) => /^check-.*\.mjs$/.test(f)).map((f) => `scripts/${f}`),
  ...readdirSync(join(ROOT, "scripts/audit")).filter((f) => f.endsWith(".mjs")).map((f) => `scripts/audit/${f}`),
];
const code = (f: string) => stripComments(readFileSync(join(ROOT, f), "utf8"));
const inventory = candidates.filter((f) => LIVE_MARKERS.some((m) => (typeof m === "string" ? code(f).includes(m) : m.test(code(f))))).sort();

/**
 * Cannot be run hermetically here, each with the reason. `mustContain` pins the
 * fail-closed exit that was added for Q52, so deleting it is still caught.
 */
const NOT_HERMETIC: Record<string, { why: string; mustContain?: string[] }> = {
  "scripts/check-closing-keywords.mjs": {
    why: "reads the commit messages of a git range and asks gh for each closing reference's labels; it needs a throwaway git repo with chosen messages, which src/test/closingKeywordNightlyRed.test.ts builds, running it with a failing gh, a missing gh and a nightly-red answer, each of which must exit 1 (Q1184)",
    mustContain: ["if (blocked.length || unanswered.length) process.exit(1);"],
  },
  "scripts/check-deploy-budget.mjs": {
    why: "advisory pre-push WARNING by contract ('exit 0 always', never blocks a push); prints 'not checked' on a failed read, and zero deploys in 24h is a true value, so no floor exists",
  },
  "scripts/check-changed.mjs": {
    why: "pre-push wrapper around a Playwright a11y-prod sweep (build + browser + prod sessions); it hard-fails with no session source and exits with Playwright's own status. 'No changed route' is a true zero, not an empty read",
    mustContain: ["process.exit(r.status ?? 1);"],
  },
  "scripts/audit/press-every-control.mjs": {
    why: "drives Playwright Chromium over a prod build with minted test-account sessions and routes its auth and edge-function requests (the Q1374 CAPTCHA backstop made the /auth/v1/ route visible to this inventory); no stub stands in for a browser plus GoTrue. Its verdict is the exit below: an empty inventory (unless earlier waves drained the shared queue, Q1689), any failed press, an undocumented skip, a session death, an uncovered persona or an unreached row exits 1, a crash exits 2",
    mustContain: ["if (gateMisses.length > 0 || failedPresses > 0 || undocumented > 0 || sessionDeaths.length > 0 || (totalFound === 0 && !drained) || uncoveredPersonas.length > 0 || notReached.length > 0) {", "main().catch((e) => { console.error(e); process.exit(2); });"],
  },
  "scripts/audit/pressProdSafety.mjs": {
    why: "a library imported by press-every-control.mjs — no CLI entrypoint and no verdict of its own; its caller's exit code is the check",
  },
  "scripts/audit/pressRouteProbe.mjs": {
    why: "a library imported by press-every-control.mjs (Q94) — no CLI entrypoint; a failed write returns ok:false, which leaves the close rule failing (fail-safe) and is printed by its caller",
    mustContain: ["if (!res.ok) return { ok: false, recorded: 0,"],
  },
  "scripts/audit/cross-account-authz.mjs": {
    why: "mints two real prod sessions through scripts/test-signin-link.mjs (service role) with a hard-coded repo cwd; no stub can stand in for GoTrue",
    mustContain: ["if (leaks) process.exit(1);", "process.exit(2);", "brokenProbes++"],
  },
  "scripts/audit/two-account-journey.mjs": {
    why: "drives two real browser sessions against a local build on the prod backend; not runnable without Playwright + minted sessions",
    mustContain: ["process.exitCode = failed.length ? 1 : steps.length === 0 ? 2 : 0;"],
  },
  "scripts/audit/prod-seed.mjs": {
    why: "reads the repo-root .env for the service-role key (no env override) and --verify needs the seeded prod rows; the failed-anon-read fix is pinned below",
    mustContain: ["if (!r.ok) { leakErr ="],
  },
  "scripts/audit/rail-overlap-probe.mjs": {
    why: "Playwright against a local build with a minted prod session",
    mustContain: ["if (!findings.length || unmeasured.length) {"],
  },
  "scripts/audit/walk-every-control.mjs": {
    why: "Playwright against a local build with a minted prod session",
    mustContain: ["if (!results.length || harnessErrors.length) {"],
  },
  "scripts/audit/a11y-focus-repro.mjs": {
    why: "one-off defect repro that dumps measurements as JSON for a human to read — it states no pass/fail verdict, so it has no green to be false",
  },
  "scripts/audit/complete-profile-icon-clip.mjs": {
    why: "one-off defect repro that dumps measurements and screenshots — no pass/fail verdict",
  },
};

type Case = {
  label: string;
  args?: string[];
  env?: Record<string, string>;
  /** What the stub CLIs (supabase / gh / npx) print, and their exit code. */
  cli?: { out: string; code: number };
  /** Must match stdout+stderr: the script failed for THIS reason, not by crashing. */
  says: RegExp;
};

const CLI_FAIL = { out: "", code: 1 };
const CLI_EMPTY = { out: '{"rows":[]}', code: 0 };
const MGMT = (mode: string) => ({ SUPABASE_ACCESS_TOKEN: "stub", SUPABASE_PROJECT_REF: "stub", LH_SUPABASE_API_BASE: `@HTTP@/${mode}` });

const catalogCheck = (readFail: RegExp): Case[] => [
  { label: "CLI read fails", cli: CLI_FAIL, says: readFail },
  { label: "CLI read is empty", cli: CLI_EMPTY, says: /refusing to report clean/ },
  { label: "Management API 500", env: MGMT("fail"), says: readFail },
  { label: "Management API []", env: MGMT("empty"), says: /refusing to report clean/ },
];

const HERMETIC: Record<string, Case[]> = {
  // Bot-workflow watchdog (2026-10-12): a failed or short workflow listing is exit 2, never "nothing disabled".
  "scripts/check-workflows-active.mjs": [
    { label: "gh read fails", cli: CLI_FAIL, says: /could not read workflow states/ },
    { label: "gh read is empty", cli: { out: "", code: 0 }, says: /the read is incomplete/ },
  ],
  "scripts/check-anon-table-grants.mjs": catalogCheck(/could not read live grant catalog/),
  "scripts/check-job-access-notes-live.mjs": catalogCheck(/could not read the live catalog/),
  "scripts/check-ban-gate-coverage.mjs": catalogCheck(/could not read the live catalog/),
  "scripts/check-jobs-dynamic-writers.mjs": catalogCheck(/could not read live pg_proc/),
  "scripts/check-edge-rpcs-live.mjs": catalogCheck(/could not read the live function catalog/),
  "scripts/check-live-privileges.mjs": catalogCheck(/could not read the live catalog/),
  "scripts/check-unvalidated-constraints.mjs": [
    { label: "CLI read fails", cli: CLI_FAIL, says: /could not read the live catalog/ },
    { label: "CLI read is empty", cli: CLI_EMPTY, says: /refusing to report clean/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not read the live catalog/ },
    { label: "Management API []", env: MGMT("empty"), says: /refusing to report clean/ },
    { label: "known entry now validated", env: MGMT("cleancat"), says: /is listed in KNOWN_UNVALIDATED but is now validated/ },
    { label: "known entry has 0 violators", env: MGMT("knownzero"), says: /has no violating rows left/ },
  ],
  "scripts/check-updatable-views.mjs": catalogCheck(/could not read live view catalog/),
  "scripts/audit/function-body-drift.mjs": [
    { label: "CLI read fails", cli: CLI_FAIL, says: /could not read prod's functions/ },
    { label: "CLI read is empty", cli: CLI_EMPTY, says: /could not read prod's functions: live function list looks wrong \(0 rows\)/ },
  ],
  "scripts/audit/write-contract.mjs": [
    { label: "refresh: CLI read fails", args: ["--refresh"], cli: CLI_FAIL, says: /Command failed: supabase db query/ },
    { label: "refresh: CLI read is empty", args: ["--refresh"], cli: CLI_EMPTY, says: /snapshot query returned no tables\/functions/ },
    {
      label: "refresh: catalog with zero tables",
      args: ["--refresh"],
      cli: { out: '{"rows":[{"snapshot":{"tables":{},"functions":{}}}]}', code: 0 },
      says: /refusing to write a near-empty snapshot/,
    },
  ],
  "scripts/check-types-fresh.mjs": [
    { label: "generated file is empty", args: ["--fresh", "@EMPTYFILE@"], says: /ZERO columns|public.*(schema|block)|no `public/i },
    {
      label: "type generation fails",
      env: { SUPABASE_ACCESS_TOKEN: "stub", SUPABASE_PROJECT_REF: "fncmgoasalhdgfwzhsqa" },
      cli: CLI_FAIL,
      says: /Command failed: npx supabase gen types/,
    },
  ],
  "scripts/check-staleness.mjs": [
    { label: "gh read fails in CI", env: { CI: "1" }, cli: CLI_FAIL, says: /gh run list failed in CI .* refusing to report fresh/ },
    { label: "gh returns no successful run", env: { CI: "1" }, cli: { out: "[]", code: 0 }, says: /last passed never/ },
  ],
  "scripts/check-stripe-webhook-events.mjs": [
    { label: "no service-role key", says: /CRON_SECRET is not set, so the live endpoint check did NOT run/ },
    { label: "config-check function 500", env: { CRON_SECRET: "stub", LH_SUPABASE_FUNCTIONS_BASE: "@HTTP@/fail" }, says: /Could not read Stripe live-mode webhook endpoints and undelivered events: stripe-webhook-config-check answered HTTP 500/ },
    { label: "config-check function 401", env: { CRON_SECRET: "stub", LH_SUPABASE_FUNCTIONS_BASE: "@HTTP@/unauth" }, says: /stripe-webhook-config-check answered HTTP 401/ },
    { label: "live read is empty", env: { CRON_SECRET: "stub", LH_SUPABASE_FUNCTIONS_BASE: "@HTTP@/empty" }, says: /No enabled live-mode endpoint/ },
    { label: "function reports a test key", env: { CRON_SECRET: "stub", LH_SUPABASE_FUNCTIONS_BASE: "@HTTP@/testkey" }, says: /keyIsLive != true/ },
    { label: "functions base is not loopback or supabase.co", env: { CRON_SECRET: "stub", LH_SUPABASE_FUNCTIONS_BASE: "https://evil.example/functions/v1" }, says: /Refusing to send CRON_SECRET to https:\/\/evil\.example/ },
    { label: "fixture with no endpoints", args: ["--fixture", "@EMPTYSTRIPE@"], says: /No enabled live-mode endpoint/ },
    { label: "function returns no undelivered block (Q854)", env: { CRON_SECRET: "stub", LH_SUPABASE_FUNCTIONS_BASE: "@HTTP@/noundelivered" }, says: /returned no `undelivered` object/ },
    { label: "events fixture with no undelivered block", args: ["--events-fixture", "@EMPTYSTRIPE@"], says: /returned no `undelivered` object/ },
  ],
  // Q117/Q129: `check` reads schema_migrations + the receipt ledger through the
  // Management API (LH_SUPABASE_API_BASE); `record` is a write, not a verdict.
  "scripts/check-migration-provenance.mjs": [
    { label: "no credentials", args: ["check"], says: /could not check migration provenance: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", args: ["check"], env: MGMT("fail"), says: /could not check migration provenance: Management API query failed: 500/ },
    { label: "Management API []", args: ["check"], env: MGMT("empty"), says: /schema_migrations read returned no rows — refusing to report clean/ },
  ],
  // Q719 (db-deploy.yml): which edited migrations prod already applied, read
  // from schema_migrations through the Management API (LH_SUPABASE_API_BASE).
  "scripts/check-applied-migration-edits.mjs": [
    { label: "no credentials", args: ["HEAD"], says: /could not read prod schema_migrations: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", args: ["HEAD"], env: MGMT("fail"), says: /could not read prod schema_migrations: Management API query failed: 500/ },
    { label: "Management API []", args: ["HEAD"], env: MGMT("empty"), says: /schema_migrations came back empty; refusing to treat nothing as applied/ },
  ],
  // Q1321 (db-drift-detect.yml): GET /v1/projects/{ref}/advisors/performance (LH_SUPABASE_API_BASE).
  "scripts/check-performance-advisor.mjs": [
    { label: "no credentials", says: /could not read the performance advisor: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not read the performance advisor: Management API GET \/advisors\/performance 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /the advisor returned no result — refusing to report clean/ },
  ],
  // Q164 (db-drift-detect.yml): GET /v1/projects/{ref}/functions (LH_SUPABASE_API_BASE).
  "scripts/check-deployed-functions.mjs": [
    { label: "no credentials", says: /could not list the deployed edge functions: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not list the deployed edge functions: Management API GET \/functions 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /the deployed function list is empty — refusing to report clean/ },
  ],
  // Q63 / Q72 (quota-monitor.yml). Both read prod through the Management API
  // (LH_SUPABASE_API_BASE); their ledger writes land on the same stub.
  "scripts/check-quota-usage.mjs": [
    { label: "Management API 500", env: MGMT("fail"), says: /could not read the usage SQL: Management API SQL 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /the usage SQL returned no row — refusing to report clean/ },
  ],
  // Q3 / Q145 (quota-monitor.yml stripe-balance job): Stripe GET /v1/balance
  // (LH_STRIPE_API_BASE). The upcoming-payout read may fail (floor applies);
  // the balance read may not.
  "scripts/check-stripe-balance.mjs": [
    { label: "no key", says: /could not read the Stripe TEST balance: STRIPE_TEST_SECRET_KEY is not set/ },
    { label: "Stripe 500", env: { STRIPE_TEST_SECRET_KEY: "sk_test_stub", LH_STRIPE_API_BASE: "@HTTP@/fail" }, says: /could not read the Stripe TEST balance: Stripe GET \/v1\/balance 500/ },
    { label: "Stripe []", env: { STRIPE_TEST_SECRET_KEY: "sk_test_stub", LH_STRIPE_API_BASE: "@HTTP@/empty" }, says: /did not return a balance object — refusing to report clean/ },
  ],
  // Q317 (quota-monitor.yml db_pool_budget job): live SQL + /postgrest +
  // /config/database/pooler through the Management API (LH_SUPABASE_API_BASE).
  "scripts/check-db-pool-budget.mjs": [
    { label: "no credentials", says: /could not read the pool config: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not read the pool config: Management API \/database\/query 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /the connection SQL returned no row — refusing to report clean/ },
  ],
  "scripts/check-analytics-freshness.mjs": [
    { label: "no credentials", says: /could not read analytics_events: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not read analytics_events: Management API SQL 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /expected \d+ rows, got 0 — refusing to report clean/ },
  ],
  // OA-018 (db-drift-detect.yml nightly; db-smoke.yml with --psql): reads
  // /config/auth and runs a rolled-back scenario block through the Management
  // API. The block ALWAYS raises, so a 2xx or a reply without its verdict is
  // "could not run", never clean.
  "scripts/check-identity-linking.mjs": [
    { label: "no credentials", says: /could not run the identity-linking scenarios: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not run the identity-linking scenarios: auth config: Management API 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /could not run the identity-linking scenarios: query: Management API 200/ },
    // Every check passes but auth.identities never resolved: the identity
    // writes the live run exists for were all skipped (lh-silent-failure, #1806).
    { label: "identity writes skipped", env: MGMT("noident"), says: /auth\.identities did not resolve for this role, so the identity writes were skipped — refusing to report clean/ },
    // Q445a: every scenario passes, but GoTrue would not return a refused social
    // sign-in to /home (neither site_url's host nor uri_allow_list covers it).
    { label: "redirect not allow-listed", env: MGMT("noallow"), says: /FAIL config redirect allow-list covers https:\/\/www\.louisianahelpr\.com\/home/ },
    // Q446: every scenario passes, but the Before User Created hook is off, so
    // a no-match Apple/Google sign-in silently makes a second account.
    { label: "one-account hook off", env: MGMT("nohook"), says: /FAIL config hook_before_user_created_enabled = false/ },
  ],
  // Q1323 (db-drift-detect.yml nightly): GET /config/auth (LH_SUPABASE_API_BASE),
  // compared with the Apple/Google client ids derived from the source.
  "scripts/check-native-sign-in-config.mjs": [
    { label: "no credentials", says: /could not check the native sign-in client ids: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not check the native sign-in client ids: auth config: Management API 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /auth config: response was not a config object — refusing to report clean/ },
    { label: "config without client-id lists", env: MGMT("nolists"), says: /auth config has no string external_apple_client_id — refusing to report clean/ },
    // Apple/Google sign-in is ON (owner, 2026-10-09): a provider still
    // disabled on prod fails. (The id rules are covered in
    // src/test/nativeSignInConfig.test.ts.)
    { label: "a provider still disabled while the switch is on", env: MGMT("nobundle"), says: /FAIL external_google_enabled is true/ },
  ],
  // OPEN.md item "captcha switch matches what the deployed clients send" (prod-errors.yml hourly, prod-deploy.yml):
  // GET /config/auth, then the web build's chunks (LH_WEB_BASE, same stub).
  // IOS-01 (prod-freshness.yml hourly): the database's Terms version and floor, then the published live update.
  "scripts/check-live-update-current.mjs": [
    { label: "no credentials", says: /could not check the iPhone live update: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: { ...MGMT("fail"), LH_SITE_BASE: "@HTTP@/empty" }, says: /could not check the iPhone live update: database: Management API 500/ },
    { label: "Management API []", env: { ...MGMT("empty"), LH_SITE_BASE: "@HTTP@/empty" }, says: /the database answered no Terms version or no floor/ },
    { label: "website 500", env: { ...MGMT("liveupdate"), LH_SITE_BASE: "@HTTP@/fail" }, says: /could not check the iPhone live update: GET \S+manifest\.json: 500/ },
    { label: "website []", env: { ...MGMT("liveupdate"), LH_SITE_BASE: "@HTTP@/empty" }, says: /the live update manifest lists no files or no bundle number/ },
  ],
  "scripts/check-auth-captcha-matches-client.mjs": [
    { label: "no credentials", says: /could not check auth captcha against the web build: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: { ...MGMT("fail"), LH_WEB_BASE: "@HTTP@/fail" }, says: /could not check auth captcha against the web build: .*\/config\/auth: HTTP 500/ },
    { label: "site and API answer []", env: { ...MGMT("empty"), LH_WEB_BASE: "@HTTP@/empty" }, says: /references no assets\/\*\.js chunk — refusing to report clean/ },
  ],
  // HSU-01 (prod-errors.yml hourly): the auth config's password rule against the sign-up page's.
  "scripts/check-auth-password-policy.mjs": [
    { label: "no credentials", says: /could not check the password rule: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not check the password rule: auth config: Management API 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /auth config has no password_min_length/ },
  ],
  "scripts/check-captcha-refusals.mjs": [
    { label: "no credentials", says: /could not read the captcha refusals: SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required/ },
    { label: "Management API 500", env: MGMT("fail"), says: /could not read the captcha refusals: logs query: Management API 500/ },
    { label: "Management API []", env: MGMT("empty"), says: /logs query: no result list in the answer — refusing to report quiet/ },
  ],
  // BR-024 (functions-deploy.yml): the build-stamp probe of every function.
  // A 500 or a bare 200 carries no x-lh-build header, so every function is a
  // mismatch — never "0 of 0 checked, clean".
  "scripts/check-edge-build-stamps.mjs": [
    { label: "no project", args: ["--wait-seconds", "0"], says: /could not probe the functions: SUPABASE_URL or SUPABASE_PROJECT_REF is required/ },
    { label: "probe 500", args: ["--wait-seconds", "0"], env: { SUPABASE_URL: "@HTTP@/fail" }, says: /function\(s\) are not serving the build HEAD says they should/ },
    { label: "probe answers no stamp", args: ["--wait-seconds", "0"], env: { SUPABASE_URL: "@HTTP@/empty" }, says: /function\(s\) are not serving the build HEAD says they should/ },
  ],
  // DR-004 (docs/runbooks/restore-from-backup.md): rows naming Storage files.
  "scripts/check-storage-refs.mjs": [
    { label: "no credentials", says: /could not read: SUPABASE_SERVICE_ROLE_KEY and SUPABASE_URL\/SUPABASE_PROJECT_REF are required/ },
    { label: "REST 500", args: ["--pace-ms", "0"], env: { SUPABASE_URL: "@HTTP@/fail", SUPABASE_SERVICE_ROLE_KEY: "stub" }, says: /could not read applications\.attachment_urls: GET \/rest\/v1\/applications → 500/ },
    { label: "REST []", args: ["--pace-ms", "0"], env: { SUPABASE_URL: "@HTTP@/empty", SUPABASE_SERVICE_ROLE_KEY: "stub" }, says: /found no storage references at all — refusing to report clean/ },
  ],
  // DR-006 (same runbook): Stripe money objects since the restore point, by id.
  "scripts/check-stripe-restore-drift.mjs": [
    { label: "no restore point", says: /could not reconcile: --since is required/ },
    { label: "no mode", args: ["--since", "2026-09-24T00:00:00Z"], env: { STRIPE_TEST_SECRET_KEY: "sk_test_stub" }, says: /could not reconcile: --mode is required/ },
    { label: "no key", args: ["--since", "2026-09-24T00:00:00Z", "--mode", "test"], says: /could not reconcile: STRIPE_TEST_SECRET_KEY is not set/ },
    {
      label: "Stripe 500",
      args: ["--since", "2026-09-24T00:00:00Z", "--mode", "test"],
      env: { STRIPE_TEST_SECRET_KEY: "sk_test_stub", LH_STRIPE_API_BASE: "@HTTP@/fail", SUPABASE_URL: "@HTTP@/fail", SUPABASE_SERVICE_ROLE_KEY: "stub" },
      says: /could not reconcile: Stripe GET \S*\/v1\/payment_intents → 500/,
    },
    {
      label: "Stripe []",
      args: ["--since", "2026-09-24T00:00:00Z", "--mode", "test"],
      env: { STRIPE_TEST_SECRET_KEY: "sk_test_stub", LH_STRIPE_API_BASE: "@HTTP@/empty", SUPABASE_URL: "@HTTP@/empty", SUPABASE_SERVICE_ROLE_KEY: "stub" },
      says: /did not return a list object — refusing to report clean/,
    },
    {
      label: "database empty",
      args: ["--since", "2026-09-24T00:00:00Z", "--mode", "test"],
      env: { STRIPE_TEST_SECRET_KEY: "sk_test_stub", LH_STRIPE_API_BASE: "@HTTP@/stripelist", SUPABASE_URL: "@HTTP@/empty", SUPABASE_SERVICE_ROLE_KEY: "stub" },
      says: /every one was empty — refusing to report clean/,
    },
  ],
  // SHO-114 / Q1959 (fix queue 12-03, Q2-01): the shop-item AI path run for real. The stub answers before any session is minted.
  "scripts/check-shops-ai-live.mjs": [
    { label: "no banned-item photo given", env: { SUPABASE_URL: "@HTTP@/empty", SUPABASE_SERVICE_ROLE_KEY: "stub" }, says: /could not check: --flag-photo/ },
    { label: "REST read fails", args: ["--flag-photo", "@EMPTYFILE@"], env: { SUPABASE_URL: "@HTTP@/fail", SUPABASE_SERVICE_ROLE_KEY: "stub" }, says: /could not check: GET shop_items → 500/ },
    { label: "REST read is empty", args: ["--flag-photo", "@EMPTYFILE@"], env: { SUPABASE_URL: "@HTTP@/empty", SUPABASE_SERVICE_ROLE_KEY: "stub" }, says: /no seed shop item .* refusing to report clean/ },
  ],
  "scripts/check-test-account-strikes.mjs": [
    { label: "REST read fails", env: { SUPABASE_URL: "@HTTP@/fail", SUPABASE_SERVICE_ROLE_KEY: "stub" }, says: /could not check: GET profiles → 500/ },
    { label: "REST read is empty", env: { SUPABASE_URL: "@HTTP@/empty", SUPABASE_SERVICE_ROLE_KEY: "stub" }, says: /no shared test account profiles found/ },
    { label: "REST returns 1 of 6 accounts", env: { SUPABASE_URL: "@HTTP@/one", SUPABASE_SERVICE_ROLE_KEY: "stub" }, says: /5 of 6 shared test accounts were not returned/ },
  ],
};

// ── stubs ────────────────────────────────────────────────────────────────────
let server: Server;
let httpBase = "";
let stubDir = "";
const WRITE_CONTRACT_SNAPSHOT = join(ROOT, "scripts/audit/write-contract.snapshot.json");
let snapshotBefore = "";

beforeAll(async () => {
  stubDir = mkdtempSync(join(tmpdir(), "lh-livecheck-"));
  for (const tool of ["supabase", "gh", "npx"]) {
    const p = join(stubDir, tool);
    writeFileSync(p, '#!/bin/sh\nprintf "%s" "$STUB_OUT"\nexit "${STUB_CODE:-0}"\n');
    chmodSync(p, 0o755);
  }
  writeFileSync(join(stubDir, "empty.ts"), "");
  writeFileSync(join(stubDir, "empty-stripe.json"), JSON.stringify({ object: "list", data: [] }));
  server = createServer((req, res) => {
    const [, mode] = (req.url ?? "").split("/");
    res.setHeader("Content-Type", "application/json");
    if (mode === "fail") {
      res.statusCode = 500;
      res.end(JSON.stringify({ message: "stub failure", error: { message: "stub failure" } }));
      return;
    }
    // stripe-webhook-config-check (check-stripe-webhook-events' live read).
    if (req.url?.includes("stripe-webhook-config-check")) {
      if (mode === "unauth") {
        res.statusCode = 401;
        return void res.end(JSON.stringify({ error: "Unauthorized" }));
      }
      return void res.end(JSON.stringify({ keyIsLive: mode !== "testkey", endpoints: [] }));
    }
    // An empty but well-formed Stripe list (check-stripe-restore-drift: zero
    // Stripe objects since T is a true answer; the empty DATABASE is not).
    if (mode === "liveupdate") return void res.end(JSON.stringify([{ terms: "Dec 2026", floor: 4 }]));
    if (mode === "stripelist") return void res.end(JSON.stringify({ object: "list", data: [], has_more: false }));
    // check-unvalidated-constraints' KNOWN_UNVALIDATED is two-way: a listed
    // constraint that is validated, or has 0 violators, must fail.
    if (mode === "cleancat" || mode === "knownzero") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (!body.includes("public_constraints")) return void res.end(JSON.stringify([{ n: 0 }]));
        const unvalidated = mode === "knownzero" ? [{ tbl: "helper_availability", conname: "helper_availability_range_forward", kind: "c" }] : [];
        res.end(JSON.stringify([{ public_constraints: 300, unvalidated }]));
      });
      return;
    }
    // check-identity-linking: a clean auth config, and a scenario verdict whose
    // checks all pass with identities_table false.
    if (mode === "noident" || mode === "noallow" || mode === "nohook") {
      if (req.url?.endsWith("/config/auth")) {
        return void res.end(JSON.stringify({
          mailer_autoconfirm: false, external_email_enabled: true, external_apple_enabled: true, external_google_enabled: true,
          external_phone_enabled: false, external_anonymous_users_enabled: false, external_github_enabled: false,
          // noallow (Q445a): /home is on neither site_url's host nor the allow-list.
          site_url: mode === "noallow" ? "https://helpr.example.com" : "https://www.louisianahelpr.com",
          uri_allow_list: "https://louisianahelpr-*-louisianahelprs-projects.vercel.app/**",
          // Apple + Google on, as SOCIAL_SIGN_IN_ENABLED says (owner, 2026-10-09).
          // Q446 one account per person, on as on prod (read 2026-10-05); nohook
          // turns the hook off so it is the ONLY failing line.
          hook_before_user_created_enabled: mode !== "nohook",
          hook_before_user_created_uri: "pg-functions://postgres/public/hook_one_account_per_person",
          security_manual_linking_enabled: true,
        }));
      }
      const checks = ["A", "A", "A", "A", "B", "B", "B", "B", "C", "C", "C", "D"].map((c, i) => ({ case: c, check: `c${i}`, ok: true, got: 1 }));
      res.statusCode = 400;
      return void res.end(JSON.stringify({ message: `Failed to run sql query: ERROR:  P0001: OA018_RESULT:${JSON.stringify({ identities_table: mode !== "noident", checks })}\nCONTEXT:  PL/pgSQL function inline_code_block line 131 at RAISE` }));
    }
    // check-native-sign-in-config: a config that is right except for the one
    // field each mode removes, built from the ids the source derives.
    if ((mode === "nobundle" || mode === "nolists") && req.url?.endsWith("/config/auth")) {
      if (mode === "nolists") return void res.end(JSON.stringify({ external_google_skip_nonce_check: true }));
      const ids = deriveSignInIds(readSignInSources(ROOT));
      return void res.end(JSON.stringify({
        // ONE defect: Google still off while the switch is on (2026-10-09);
        // every id is right, so the script's only FAIL line is the injected one.
        external_apple_enabled: true, external_google_enabled: false, external_google_skip_nonce_check: true,
        external_apple_client_id: [...ids.appleServiceIds, ...ids.bundleIds].map((x) => x.id).join(","),
        external_google_client_id: ["111111111111-fixtureweb.apps.googleusercontent.com", ...ids.googleNative.map((x) => x.id)].join(","),
      }));
    }
    if (mode === "one" && req.url?.includes("/rest/v1/profiles")) {
      return void res.end(JSON.stringify([{ user_id: "00000000-0000-0000-0000-000000000001", email: "helpr-e2e-poster-0902@mailinator.com", ban_status: "active" }]));
    }
    res.end("[]");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  httpBase = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  snapshotBefore = readFileSync(WRITE_CONTRACT_SNAPSHOT, "utf8");
});

afterAll(async () => {
  // A mutated floor would let --refresh write an empty snapshot: put it back.
  if (readFileSync(WRITE_CONTRACT_SNAPSHOT, "utf8") !== snapshotBefore) writeFileSync(WRITE_CONTRACT_SNAPSHOT, snapshotBefore);
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(stubDir, { recursive: true, force: true });
});

const fill = (s: string) =>
  s.replace("@HTTP@", httpBase).replace("@EMPTYFILE@", join(stubDir, "empty.ts")).replace("@EMPTYSTRIPE@", join(stubDir, "empty-stripe.json"));

function run(script: string, c: Case): Promise<{ code: number; out: string }> {
  // A clean env: no real token or project ref may leak in and reach prod.
  const env: Record<string, string> = {
    PATH: `${stubDir}:${process.env.PATH}`,
    HOME: process.env.HOME ?? tmpdir(),
    STUB_OUT: c.cli?.out ?? "",
    STUB_CODE: String(c.cli?.code ?? 0),
    // The child is this test's stub run, not a prod write: under vitest assertFreshCheckout steps aside
    // (a CI checkout has no origin/main ref, and this env drops GITHUB_ACTIONS).
    VITEST: "true",
  };
  for (const [k, v] of Object.entries(c.env ?? {})) env[k] = fill(v);
  return new Promise((done) => {
    execFile(process.execPath, [script, ...(c.args ?? []).map(fill)], { cwd: ROOT, env, timeout: 60_000, maxBuffer: 1 << 26 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as NodeJS.ErrnoException).code === "number" ? Number((err as NodeJS.ErrnoException).code) : 1) : 0;
      done({ code, out: `${stdout}\n${stderr}` });
    });
  });
}

describe("live check scripts fail closed", () => {
  it("found the live-reading scripts (cannot pass vacuously)", () => {
    expect(inventory.length).toBeGreaterThan(15);
    expect(Object.keys(HERMETIC).length).toBeGreaterThan(8);
  });

  it("every live-reading script is run here or listed with a reason — both ways", () => {
    const unaccounted = inventory.filter((f) => !(f in HERMETIC) && !(f in NOT_HERMETIC));
    expect(unaccounted, `live-reading scripts with no fail-closed proof — add cases to HERMETIC or a reason to NOT_HERMETIC:\n  ${unaccounted.join("\n  ")}`).toEqual([]);
    const stale = [...Object.keys(HERMETIC), ...Object.keys(NOT_HERMETIC)].filter((f) => !inventory.includes(f));
    expect(stale, `listed but no longer a live-reading script — remove: ${stale.join(", ")}`).toEqual([]);
    const both = Object.keys(HERMETIC).filter((f) => f in NOT_HERMETIC);
    expect(both).toEqual([]);
    for (const [f, { why }] of Object.entries(NOT_HERMETIC)) expect(why.length, `${f} needs a real reason`).toBeGreaterThan(40);
  });

  it("the non-hermetic ones still carry their fail-closed exit", () => {
    for (const [f, { mustContain = [] }] of Object.entries(NOT_HERMETIC)) {
      const src = code(f);
      for (const s of mustContain) expect(src.includes(s), `${f} lost its fail-closed exit: ${s}`).toBe(true);
    }
  });

  for (const [script, cases] of Object.entries(HERMETIC)) {
    for (const c of cases) {
      it(`${script}: ${c.label} -> non-zero, for that reason`, async () => {
        const { code: exit, out } = await run(script, c);
        expect(exit, `${script} exited 0 on "${c.label}" — a green that checked nothing.\n${out.slice(-1500)}`).not.toBe(0);
        expect(out, `${script} failed on "${c.label}", but not for the injected reason (a crash is not fail-closed).\n${out.slice(-1500)}`).toMatch(c.says);
        // A case that names one FAIL line must fail on THAT line alone. When a
        // later check added its own config keys to the script but not to this
        // stub, the stub's config failed them too, so the script exited 1 with
        // its redirect check disabled and the case stayed green (vacuity run
        // 37519910942: `if (!cover) failed = true;` -> `if (false)` SURVIVED).
        if (c.says.source.startsWith("FAIL")) {
          const fails = out.split("\n").filter((l) => /^FAIL /.test(l));
          expect(fails, `${script} on "${c.label}" printed other FAIL lines besides the injected one, so its exit proves nothing about that check:\n  ${fails.join("\n  ")}`).toHaveLength(1);
        }
      }, 90_000);
    }
  }

  it("left the committed write-contract snapshot untouched", () => {
    expect(readFileSync(WRITE_CONTRACT_SNAPSHOT, "utf8")).toBe(snapshotBefore);
  });
});

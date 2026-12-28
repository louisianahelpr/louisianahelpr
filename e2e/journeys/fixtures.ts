import {
  test as base,
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
  type TestInfo,
} from "../prodTest";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readLiveCache, sessionAlive, writeCache } from "../liveSession";
import {
  blurStripeForm,
  clickStripeSubmit,
  fillStripeCardFields,
  openCardFields,
  stripeLayoutReport,
  stripePaymentMethodControl,
  untickStripeLink,
} from "../stripeCheckoutCard";
import { detectStuckOrBlank, findErrorScreen, readScreenText } from "../errorScreens";
import { deviceProfile, type Rotation } from "./scenarios";
import { payInChromium, payInPageAnsweringReturn } from "./stripeInChromium";
import { countSignIn, mintAdminSession, resolveServiceKey } from "../../scripts/lib/adminSession.mjs";
import { acceptCurrentTerms } from "../../scripts/lib/acceptCurrentTerms.mjs";
import { publicText } from "../../scripts/lib/publicText.mjs";
import { ensureTestAccountsEnrolled, isSharedTestAccount } from "../../scripts/lib/testAccountEnrolment.mjs";

/**
 * Shared plumbing for the USER JOURNEY suite (e2e/journeys/*).
 *
 * The journeys drive this checkout's LOCAL build (playwright.config.ts's
 * baseURL; never the deployed site, which costs Vercel edge requests — see
 * src/test/noTestTrafficOnVercel.test.ts) against the REAL backend with the
 * two shared E2E accounts: the same pair,
 * title marker, sweeper and Stripe tripwire as e2e/prod-lifecycle.spec.ts.
 *
 * SESSIONS. Two sources, both minted with the service role (never an anon
 * password grant: GoTrue refuses those once CAPTCHA is on, docs/OPEN.md Q1314,
 * guard src/test/noAnonPasswordGrants.test.ts), and neither changes a credential:
 *   1. CI: PLAYWRIGHT_<ROLE>_EMAIL + the service-role key (the workflow fetches
 *      it after its build, into the env or .env) -> scripts/lib/adminSession.mjs.
 *   2. Local: scripts/test-signin-link.mjs --session --json mints from .env's
 *      service-role key with the same helper. It is allowlisted to the seeded
 *      test accounts.
 * If neither is available every journey skips with that reason stated.
 */

export const SUPABASE_URL = (process.env.PLAYWRIGHT_SUPABASE_URL || "https://fncmgoasalhdgfwzhsqa.supabase.co").replace(/\/$/, "");
export const ANON = process.env.PLAYWRIGHT_SUPABASE_ANON_KEY || "sb_publishable_iYs06Xj5G6Q_ezqzrSncTw_J1EiENRP";
export const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;

/** Shared with prod-lifecycle and its sweeper, which finds rows by it. */
export const E2E_TITLE_MARKER = "[E2E DO NOT ACCEPT]";

export const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * poster/helper are the two shared journey accounts (required). admin and
 * incomplete are the seed accounts scripts/audit/prod-seed.mjs owns (admin
 * role → /admin; avatar-less profile → /complete-profile renders); optional,
 * see optionalSession.
 */
export type Role = "poster" | "helper" | "admin" | "incomplete";
export type Session = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  token_type?: string;
  user: { id: string; email?: string };
};

const REPO_ROOT = process.cwd();

function envCreds(role: Role) {
  // PLAYWRIGHT_POSTER_EMAIL, PLAYWRIGHT_ADMIN_EMAIL, … — the CI secrets — and
  // the service-role key the session is minted with.
  const email = process.env[`PLAYWRIGHT_${role.toUpperCase()}_EMAIL`];
  const serviceKey = email ? resolveServiceKey() : null;
  return email && serviceKey ? { email, serviceKey } : null;
}

/** Can getSession(role) succeed here? Account email + service key in CI, or a local .env to mint from. */
export function sessionAvailable(role: Role): boolean {
  return Boolean(envCreds(role)) || (!process.env.CI && existsSync(join(REPO_ROOT, ".env")));
}

/** getSession for an optional account: null (never a throw) when it cannot be signed in here. */
export async function optionalSession(api: APIRequestContext, role: Role): Promise<Session | null> {
  return sessionAvailable(role) ? getSession(api, role) : null;
}

export function sessionsAvailable(): { ok: boolean; why: string } {
  if (envCreds("poster") && envCreds("helper")) return { ok: true, why: "service-role mint" };
  if (!process.env.CI && existsSync(join(REPO_ROOT, ".env"))) return { ok: true, why: "local magic-link mint" };
  return {
    ok: false,
    why:
      "No session source: set PLAYWRIGHT_POSTER_EMAIL + PLAYWRIGHT_HELPER_EMAIL and SUPABASE_SERVICE_ROLE_KEY, " +
      "or run locally with .env (service-role) so scripts/test-signin-link.mjs can mint one.",
  };
}

const sessionCache = new Map<Role, Session>();

export async function getSession(api: APIRequestContext, role: Role, fresh = false): Promise<Session> {
  const isAlive = (s: Session) => sessionAlive(SUPABASE_URL, ANON, s.access_token);
  const cached = sessionCache.get(role);
  if (!fresh && cached && (cached.expires_at ?? 0) * 1000 > Date.now() + 10 * 60_000 && (await isAlive(cached))) return cached;
  sessionCache.delete(role);
  const creds = envCreds(role);
  let session: Session;
  if (creds) {
    /**
     * A RESTARTED WORKER REUSES THE SESSION ITS PREDECESSOR MINTED.
     *
     * Playwright replaces the worker process after every failed test, and the
     * in-memory cache above dies with it, so each failure cost one more
     * metered sign-in per role the next spec needed. prod-audit 38689259675
     * (2026-10-15): legs 3 and 4 failed 14 + 4 tests on one worker each and
     * the whole-run budget counted 38 sign-ins against its 0. The session is
     * kept on the runner's disk (node_modules/.cache: never an artifact,
     * mode 0600) and reused while GoTrue still accepts it with 10+ minutes
     * left, exactly as the local path below already does. Only a session for
     * THIS account's address is reused. forgetSession() deletes it.
     */
    const cacheFile = sessionCacheFile(role);
    const disk = fresh ? null : await readLiveCache<Session>(cacheFile, { minFreshMs: 10 * 60_000, isAlive });
    if (disk && disk.user?.email?.toLowerCase() === creds.email.toLowerCase()) {
      sessionCache.set(role, disk);
      return disk;
    }
    /**
     * THE SUITE'S OWN SIGN-IN NEEDS HEADROOM AND A SECOND CHANCE.
     *
     * This POST inherited `actionTimeout` — 20s for the prod-audit project —
     * with no retry, and one slow grant does not fail one test: it fails the
     * spec file's `beforeAll`, and every test in that file is reported "did
     * not run". Measured twice on 2026-09-22: run 35692221560 lost 29 tests
     * that way, and 35695851818 lost 103 — the whole of messy-input.spec.ts —
     * to a single timed-out grant at 06:52.
     *
     * It is not that GoTrue is down. Prod's own `auth_logs` for that minute
     * show the password grants COMPLETING, at p50 1.71s and max 10.18s (11.01s
     * the minute before, against 0.24-0.79s while the same run's earlier specs
     * were passing). A cap two seconds above the service's observed worst case,
     * with nothing behind it, is a coin flip — and losing it costs a hundred
     * tests, not one.
     *
     * So: an explicit timeout that is not the UI action budget, and one retry.
     * A throw and a non-2xx are the same event here, so both retry; the second
     * failure carries the first's reason, because "sign-in failed" without it
     * is what made this look like an outage rather than a tight bound.
     */
    const SIGNIN_TIMEOUT_MS = 45_000;
    const attempt = async () =>
      (await mintAdminSession({
        email: creds.email,
        serviceKey: creds.serviceKey,
        supabaseUrl: SUPABASE_URL,
        anonKey: ANON,
        onVerify: countSignIn(api),
        timeoutMs: SIGNIN_TIMEOUT_MS,
        retries: 0, // the retry is the one below, with its own message
      })) as Session;
    let first: unknown;
    session = await attempt().catch(async (e: unknown) => {
      first = e;
      await new Promise((res) => setTimeout(res, 2_000));
      return attempt();
    }).catch((second: unknown) => {
      const say = (e: unknown) => (e instanceof Error ? e.message : String(e));
      expect(
        false,
        `sign-in failed for the ${role} twice (${SIGNIN_TIMEOUT_MS}ms each, 2s apart)\n` +
          `  first:  ${say(first)}\n  second: ${say(second)}`,
      ).toBe(true);
      throw second;
    });
    // A Terms bump puts every shared account behind the non-dismissible
    // re-consent dialog, and every journey then presses the modal instead of
    // the page: e2e-journeys 37554735234 (2026-10-07, nightly-red #2436) lost
    // 4 of its 5 failures to it ("Please Take a Moment to Re-Agree" over
    // /post-job, /profile and /messages) after LATEST_TERMS_VERSION moved to
    // "Oct 2026". Accept the current Terms as the user, exactly as "I agree"
    // would; the local path (scripts/test-signin-link.mjs) already does.
    await acceptCurrentTerms(SUPABASE_URL, ANON, session.access_token, session.user.id); // TERMS-CONSENT at mint
    // Q552: with the launch switch on, a shared account that is not a row in
    // public.test_accounts sees no is_seed job or profile. The rows cascade
    // away when an account is deleted; after the 2026-10-09 re-creation none
    // of the six were enrolled, and e2e-journeys 38181872855 failed on it
    // twice (no Cleaning fixture on /home?cat=cleaning; "Profile not found"
    // on helper-e2e). Enrol at mint, as the service role, only an address on
    // SHARED_TEST_ACCOUNTS; the helper refuses any profile that is not is_seed.
    if (isSharedTestAccount(creds.email)) {
      await ensureTestAccountsEnrolled({ supabaseUrl: SUPABASE_URL, serviceKey: creds.serviceKey, userIds: [session.user.id], note: `e2e journeys mint (${role})` }); // TEST-ACCOUNT-ENROLMENT at mint
    }
    writeCache(cacheFile, session);
  } else {
    // GoTrue rate-limits magic links (429), so a minted session is reused from
    // disk while its access token has 20+ minutes left AND GoTrue still accepts
    // it (e2e/liveSession.ts: a revoked session keeps a valid-looking JWT, and
    // the specs would silently run signed out). A dead cache is deleted.
    const cacheFile = sessionCacheFile(role);
    const disk = fresh ? null : await readLiveCache<Session>(cacheFile, { minFreshMs: 20 * 60_000, isAlive });
    if (disk) {
      sessionCache.set(role, disk);
      return disk;
    }
    const out = execFileSync(
      "node",
      [join(REPO_ROOT, "scripts/test-signin-link.mjs"), `${role}-e2e`, "--session", "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    session = (JSON.parse(out) as { session: Session }).session;
    writeCache(cacheFile, session);
  }
  expect(session.access_token, `no access token for the ${role}`).toBeTruthy();
  expect(await isAlive(session), `${role}: a freshly obtained session is refused by /auth/v1/user`).toBe(true);
  sessionCache.set(role, session);
  return session;
}

/** Disk cache path for a locally minted session. */
export function sessionCacheFile(role: Role): string {
  return join(REPO_ROOT, "node_modules", ".cache", "lh-journeys", `${role}.json`);
}

/**
 * Drop every cached session for a role (memory and the local disk cache), so
 * the next getSession mints a new one. Call after anything that revokes the
 * account's sessions, e.g. Log Out, which today is global.
 */
export function forgetSession(role: Role) {
  sessionCache.delete(role);
  rmSync(sessionCacheFile(role), { force: true });
}

export function rest(session: Session, extra: Record<string, string> = {}) {
  return {
    apikey: ANON,
    Authorization: `Bearer ${session.access_token}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

/**
 * HOW SLOW PROD WAS WHILE THIS TEST RAN.
 *
 * WHY (issue #1595, run 35691377627, 2026-09-22). Two of that run's three
 * failures were one fact: between 05:42 and 05:45 UTC every prod REST call the
 * app made took tens of seconds. `/rest/v1/messages` (the inbox's base query)
 * took **43.8s**, `/rest/v1/profiles` 44.1s, `user_blocks` 43.5s, `user_roles`
 * 36.1s, the realtime handshake 25s — and `/auth/v1/token?grant_type=password`
 * never completed at all, which is the "Connection trouble. Check your signal
 * and try again." in `03-account`'s failure screenshot. The inbox assertion's
 * 30s budget expired while the data was still on the wire.
 *
 * Both reds READ as product defects — a blank inbox, a sign-in that does not
 * take — and cost a day of diagnosis each, because nothing in the run said
 * how slow the backend was. The numbers were in the trace the whole time. This
 * hoists them into the test's own annotations so the next degraded window
 * explains itself on the run page instead of in a downloaded zip.
 *
 * Diagnostic only: it never fails a test. A journey that passes slowly is
 * still a pass, and a red run is not excused by a slow number beside it.
 */
const SLOW_BACKEND_MS = 10_000;
let backendCalls = 0;
let slowBackendCalls = 0;
let slowestBackend = { ms: 0, url: "" };

function resetBackendLatency() {
  heldWrites = [];
  backendCalls = 0;
  slowBackendCalls = 0;
  slowestBackend = { ms: 0, url: "" };
}

/**
 * WRITES THE HARNESS HELD AND NEVER SENT (Q280).
 *
 * The `slow` row holds every backend call 3-8s in its route handler, then
 * continues it. If the test navigates (page.goto / reload) or closes the page
 * inside that window, the request never leaves the browser. For a READ that is
 * harmless. For a WRITE the test goes on as if the user's action had been
 * saved when the server never saw it: e2e-journeys run 35905284660 (WebKit)
 * clicked "Save Helpr", saw the optimistic "Unsave Helpr", navigated to Saved
 * Helprs, and the favorite_helpers POST died in this handler (trace status -1,
 * no POST in the gateway's edge_logs); the only symptom was a missing name 30s
 * later.
 *
 * route.continue() does NOT throw when that happens (probed 2026-09-23 in
 * WebKit and Chromium: it resolves, the server gets 0 hits; WebKit fires
 * requestfailed "cancelled", Chromium fires nothing and response() never
 * settles). So the only signal that holds in both engines is the one kept
 * here: a held user write that never got a response.
 *
 * A spec must wait for a write's response before it navigates. The journey
 * fixture fails the test on any such write, naming it. Telemetry the app fires
 * and forgets (error reports, analytics, sign-in history) is not the user's
 * action and is exempt; so are RPCs, which are mostly reads by POST.
 */
const WRITE_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);
const FIRE_AND_FORGET_RX = /\/rest\/v1\/(error_logs|analytics_events|login_history)\b/;
let heldWrites: { label: string; answered: Promise<boolean> }[] = [];

export function isUserWrite(method: string, url: string): boolean {
  if (!WRITE_METHODS.has(method.toUpperCase())) return false;
  if (!url.includes("/rest/v1/") || url.includes("/rest/v1/rpc/")) return false;
  return !FIRE_AND_FORGET_RX.test(url);
}

/** Called as a held request is released: remember user writes until their response. */
function trackHeldWrite(req: Request) {
  if (!isUserWrite(req.method(), req.url())) return;
  const label = `${req.method()} ${req.url().slice(SUPABASE_URL.length, SUPABASE_URL.length + 120)}`;
  heldWrites.push({ label, answered: req.response().then((r) => r !== null, () => false) });
}

/** The held user writes with no response, after giving the stragglers `graceMs`. */
async function heldWritesNeverAnswered(graceMs: number): Promise<string[]> {
  const timeout = new Promise<false>((r) => setTimeout(() => r(false), graceMs));
  const results = await Promise.all(heldWrites.map((w) => Promise.race([w.answered, timeout])));
  return heldWrites.filter((_, i) => !results[i]).map((w) => w.label);
}

/** One line for the annotations, or null when nothing was slow. */
function backendLatencyReport(): string | null {
  if (!slowBackendCalls) return null;
  return (
    `${slowBackendCalls} of ${backendCalls} prod calls took over ${SLOW_BACKEND_MS / 1_000}s; ` +
    `slowest ${(slowestBackend.ms / 1_000).toFixed(1)}s on ${slowestBackend.url}`
  );
}

/**
 * A fresh context, signed in by seeding the session before first paint (once
 * per tab, so a later in-app sign-out is not undone by the next navigation),
 * with the onboarding tour dismissed. Phone-sized by default: 375-class is the
 * primary surface (CLAUDE.md).
 */
export async function newUserContext(
  browser: Browser,
  session: Session | null,
  opts: { desktop?: boolean; rotation?: Rotation; timezoneId?: string } = {},
): Promise<BrowserContext> {
  const device = opts.rotation ? deviceProfile(opts.rotation.device) : null;
  const ctx = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    userAgent: test.info().project.use.userAgent,
    viewport: device?.viewport ?? (opts.desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 }),
    hasTouch: device?.hasTouch ?? !opts.desktop,
    colorScheme: device?.colorScheme ?? "light",
    serviceWorkers: "block",
    // Explicit when given: the machine's own zone is otherwise inherited, and a
    // timezone test that silently runs in the runner's zone proves nothing.
    ...(opts.timezoneId ? { timezoneId: opts.timezoneId } : {}),
  });
  await ctx.addInitScript(
    ({ key, val, textScale }) => {
      try {
        if (val && !window.sessionStorage.getItem("__journey_seeded")) {
          window.localStorage.setItem(key, val);
          window.sessionStorage.setItem("__journey_seeded", "1");
        }
        window.localStorage.setItem(
          "helpr_onboarding",
          JSON.stringify({ completed: true, currentStep: 0, completedSteps: [] }),
        );
      } catch {
        /* storage blocked: the journey fails visibly at its first signed-in assertion */
      }
      if (textScale) {
        document.addEventListener("DOMContentLoaded", () => {
          document.documentElement.style.fontSize = `${textScale * 100}%`;
          document.documentElement.style.setProperty("--user-text-scale", String(textScale));
        });
      }
    },
    { key: AUTH_STORAGE_KEY, val: session ? JSON.stringify(session) : "", textScale: device?.textScale ?? 0 },
  );
  // Not on the `slow` row: that rotation INJECTS 3-8s per call below, so its
  // numbers would say nothing about prod.
  if (opts.rotation?.network !== "slow") {
    ctx.on("requestfinished", (req) => {
      if (!req.url().startsWith(SUPABASE_URL)) return;
      const ms = req.timing().responseEnd;
      if (!(ms > 0)) return;
      backendCalls += 1;
      if (ms < SLOW_BACKEND_MS) return;
      slowBackendCalls += 1;
      if (ms > slowestBackend.ms) slowestBackend = { ms, url: req.url().slice(SUPABASE_URL.length, SUPABASE_URL.length + 90) };
    });
  }
  if (opts.rotation?.network === "slow") {
    // The request meter leaves these pages more room in a minute (e2e/requestMeter.mjs HELD CONTEXTS).
    (ctx as unknown as { __requestMeterHeld?: boolean }).__requestMeterHeld = true;
    // 3-8s on every backend call, deterministic per URL so a re-run is the same run.
    await ctx.route(`${SUPABASE_URL}/**`, async (route) => {
      const u = route.request().url();
      let h = 0;
      for (const ch of u) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      await new Promise((r) => setTimeout(r, 3_000 + (h % 5_000)));
      trackHeldWrite(route.request());
      await route.continue().catch(() => {});
    });
  } else if (opts.rotation?.network === "drops") {
    // The FIRST write the user makes drops on the wire; everything after goes through.
    let dropped = false;
    await ctx.route(`${SUPABASE_URL}/rest/v1/**`, async (route) => {
      if (!dropped && route.request().method() !== "GET" && !route.request().url().includes("error_logs")) {
        dropped = true;
        test.info().annotations.push({ type: "network-drop", description: route.request().url().slice(0, 160) });
        await route.abort("internetdisconnected");
        return;
      }
      await route.continue().catch(() => {});
    });
  }
  return ctx;
}

/** Announce an uncovered leg where CI shows it (same channel prod-lifecycle uses). */
export function announceUncovered(title: string, detail: string) {
  console.log(`::warning title=${title}::${detail}`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    try {
      appendFileSync(summary, `- **${title}.** ${publicText(detail)}\n`);
    } catch {
      /* the ::warning:: above still lands */
    }
  }
}

/** Skip the rest of a journey with an explicit, visible annotation, never a silent pass. */
export function skipUncovered(title: string, detail: string): never {
  announceUncovered(title, detail);
  test.info().annotations.push({ type: "uncovered", description: `${title}: ${detail}` });
  test.skip(true, `${title}: ${detail}`);
  throw new Error("unreachable");
}

/** `cs_test_` / `cs_live_`: the tripwire from prod-lifecycle.spec.ts (copied, because importing a spec re-registers its tests). */
export function stripeModeFromCheckoutUrl(url: string): "test" | "live" | "unknown" {
  const m = /\/(cs_(test|live)_[A-Za-z0-9]+)/.exec(url);
  if (!m) return "unknown";
  return m[2] === "live" ? "live" : "test";
}

export const TEST_CARD = {
  number: "4242 4242 4242 4242",
  expiry: "12 / 34",
  cvc: "123",
  zip: "70801",
  name: "Journey Test",
  line1: "100 Audit Way",
  city: "Baton Rouge",
};

/** Fill and submit Stripe's hosted Checkout the way prod-lifecycle learned it behaves. */
export async function payOnStripeCheckout(page: Page) {
  /**
   * Stripe's own page can fail to come up, and it says so in its own words:
   * "Something went wrong — You might be having a network connection problem,
   * the link might be expired, or the payment provider cannot be reached at the
   * moment." e2e-journeys 34927100318 (journeys-webkit) captured exactly that
   * screen and then spent 60s waiting for a card field that was never going to
   * render; the same checkout had worked in WebKit two runs earlier.
   *
   * One reload of the SAME session url is the honest response to a third-party
   * page that did not load — it is not a retry of the payment (nothing was
   * submitted). If Stripe errors again, the failure now names Stripe instead of
   * reading as a missing field in our own form.
   *
   * ASKED AT THE WRONG MOMENT until 2026-09-22. This probe ran ONCE, the
   * instant the page was handed over, and Stripe had not decided yet — so it
   * answered false and the run then sat 60s on `#cardNumber` while
   * "Something went wrong" was painting behind it. That is exactly what
   * e2e-journeys 35691377627 (journeys-webkit, 02-marketplace.spec.ts:278)
   * reported: "Stripe Checkout never rendered a payment field", with Stripe's
   * own error heading in the failure snapshot. Chromium funded the same job
   * from the same `cs_test_` session minutes earlier, and `describe.serial`
   * took J3/J4/J5 down with it, so one third-party hiccup read as our form
   * being broken and left the whole WebKit money chain dark.
   *
   * RACE the two outcomes instead of guessing which one to wait for: whichever
   * Stripe renders first ends the wait. The session was minted seconds ago and
   * verified `cs_test_` by the caller, so an error that SURVIVES a reload is
   * Stripe's, not an expired link of ours — and an uncovered money leg is
   * reported as uncovered rather than as a false red.
   */
  const brokenPanel = page.getByText(/Something went wrong/i).first();
  // Open card fields, the Card method button, or a radio: whichever layout
  // Stripe rendered (e2e/stripeCheckoutCard.ts knows all three).
  const paymentField = stripePaymentMethodControl(page);
  /* WHAT STRIPE'S PAGE TRIED AND FAILED, recorded while it loads, so a "Something
     went wrong" names its cause in the run log instead of only in a screenshot
     (the artifact host is not reachable from every place a red is read). */
  const stripeTrouble: string[] = [];
  const onFailed = (r: Request) => stripeTrouble.push(`requestfailed ${r.url().slice(0, 140)} ${r.failure()?.errorText ?? ""}`);
  const onConsole = (m: { type(): string; text(): string }) => {
    if (m.type() === "error") stripeTrouble.push(`console ${m.text().slice(0, 200)}`);
  };
  page.on("requestfailed", onFailed);
  page.on("console", onConsole);
  for (let attempt = 1; attempt <= 2; attempt++) {
    // .first(): an open card field and Stripe's error panel can both match.
    await paymentField
      .or(brokenPanel)
      .first()
      .waitFor({ state: "visible", timeout: 60_000 })
      .catch(async () => {
        throw new Error(
          `Stripe Checkout rendered neither a payment field nor an error of its own. ${await stripeLayoutReport(page)}`,
        );
      });
    if (!(await brokenPanel.isVisible().catch(() => false))) break;
    test.info().annotations.push({
      type: "stripe-checkout-error",
      description: `attempt ${attempt}: Stripe's own "Something went wrong" page at ${page.url()}`,
    });
    if (stripeTrouble.length) {
      console.log(`Stripe Checkout attempt ${attempt} (${engineOf(page)}) trouble:\n  ${stripeTrouble.slice(-15).join("\n  ")}`);
    }
    if (attempt === 2) {
      page.off("requestfailed", onFailed);
      page.off("console", onConsole);
      skipUncovered(
        "Stripe Checkout did not load",
        `Stripe's hosted page answered with its own "Something went wrong" twice, across a reload, for a ` +
          `Checkout Session minted seconds earlier and verified cs_test_. Nothing was submitted and nothing ` +
          `was charged. The funding leg and everything chained off it did NOT run on this engine.`,
      );
    }
    // One reload of the SAME session url — not a retry of the payment, since
    // nothing was ever submitted.
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => undefined);
    await page.waitForTimeout(2_000);
  }
  page.off("requestfailed", onFailed);
  page.off("console", onConsole);
  await paymentField.waitFor({ state: "visible", timeout: 30_000 }).catch(async () => {
    throw new Error(`Stripe Checkout never rendered a payment field. ${await stripeLayoutReport(page)}`);
  });
  // Card fields and billing, on whichever layout Stripe drew (layout 5 is an iframe).
  await openCardFields(page);
  await fillStripeCardFields(page, TEST_CARD);
  // The billing-address autocomplete can swallow the first Pay tap, so blur,
  // tap, and tap again if still on Stripe, naming any inline error it shows.
  for (let attempt = 1; attempt <= 3; attempt++) {
    await untickStripeLink(page);
    await blurStripeForm(page);
    await clickStripeSubmit(page);
    const left = await page
      .waitForURL((url) => url.hostname.toLowerCase() !== "checkout.stripe.com", { timeout: 40_000 })
      .then(() => true)
      .catch(() => false);
    if (left) return;
    const complaints = await page.locator('[role="alert"], .FieldError').allInnerTexts().catch(() => [] as string[]);
    console.log(`Stripe Pay attempt ${attempt} did not leave checkout: ${complaints.join(" | ") || "no inline error"}`);
  }
  throw new Error("Stripe Checkout never submitted after 3 Pay taps");
}

/** The engine a page runs in: "chromium" | "webkit" | "firefox". */
export function engineOf(page: Page): string {
  return page.context().browser()?.browserType().name() ?? "unknown";
}

/**
 * PAY A CHECKOUT SESSION THE WAY THE PRODUCT SHOWS IT, then bring `page` back.
 *
 * `page` is sitting on Stripe's hosted Checkout (the app sent it there). In
 * Chromium it is paid right there, as before. In any other engine it is paid
 * in a CHROMIUM page instead, and `page` is then taken to the path Stripe
 * returned to, on this run's own build.
 *
 * WHY NOT IN WEBKIT. Stripe Checkout is never rendered inside the app's
 * WKWebView: on native, `openExternalUrl` (src/lib/openExternalUrl.ts) hands
 * it to SFSafariViewController, and on the web an iPhone opens it in Safari.
 * Playwright's WebKit is its own Linux build, which is neither, and Stripe's
 * hosted page answered it with "Something went wrong" twice across a reload
 * on 3 of 3 journeys-webkit runs (e2e-journeys 35796081270, 35905284660,
 * 36164148002) while Chromium paid a session minted the same way in the same
 * run each time. Since 2026-09-23 that skip is a failure (Q52), so the WebKit
 * money chain (post, apply, hire, the whole day-of ladder) never ran at all.
 * What WebKit is here to test is OUR app in Apple's engine, and every screen
 * of ours before and after the payment still runs in it.
 *
 * THE RETURN TRIP never reaches the deployed site: Stripe returns to the
 * configured app URL (create-payment's buildRedirectUrl), so the Chromium
 * page's navigation off Stripe is answered with an empty document and only its
 * PATH is kept; `page` then opens that path on this run's local build
 * (baseURL). Guarded by src/test/journeyStripeEngine.test.ts.
 */
export async function payCheckoutSession(page: Page): Promise<void> {
  if (engineOf(page) === "chromium") {
    // Q1255: paid in place, but the return to APP_URL (the deployed site) is
    // answered in stripeInChromium.ts and opened on this run's local build,
    // as the webkit path already does: no journey request reaches Vercel.
    const back = await payInPageAnsweringReturn(page, payOnStripeCheckout);
    test.info().annotations.push({ type: "stripe-engine", description: `paid in place in chromium; returned to ${back}` });
    await page.goto(back);
    return;
  }
  const returned = await payCheckoutUrlInChromium(page.url());
  test.info().annotations.push({ type: "stripe-engine", description: `paid in chromium for ${engineOf(page)}; returned to ${returned}` });
  await page.goto(returned);
}

/**
 * Pay a `cs_test_` Checkout Session in a throwaway Chromium and return the
 * path + query Stripe sent the payer back to (./stripeInChromium.ts: the
 * return page is never loaded, so nothing reaches the deployed site).
 */
export async function payCheckoutUrlInChromium(checkoutUrl: string): Promise<string> {
  return payInChromium(checkoutUrl, payOnStripeCheckout);
}

/**
 * Owner rule: no screen is ever an error page. Call after every navigation and
 * action. Fails with the pattern name; the journey fixture adds the screenshot.
 * A still-loading screen is given `settleMs` to finish before it counts.
 */
export async function assertHealthy(page: Page, where: string, opts: { allow?: string[]; settleMs?: number } = {}) {
  const deadline = Date.now() + (opts.settleMs ?? 15_000);
  let stuck: string | null;
  for (;;) {
    // readScreenText: quoted log text ([data-quoted-log]) is not this screen (Q101).
    const screen = await page.evaluate(readScreenText).catch(() => ({ text: "", quoted: [] as string[] }));
    const err = findErrorScreen(screen, opts.allow ?? []);
    expect(err, `${where}: error screen "${err?.name}" at ${page.url()} — ${err?.excerpt}`).toBeNull();
    stuck = await page.evaluate(detectStuckOrBlank).catch(() => "evaluate failed");
    if (!stuck || Date.now() > deadline) break;
    await page.waitForTimeout(500);
  }
  expect(stuck, `${where}: stuck or blank at ${page.url()}`).toBeNull();
}

/**
 * Notification settings folds its groups on a phone (V-358, 12-03): the switches inside are in the page but hidden, so
 * a step that reaches for one waits for a control nobody can press. Unfold every group, as a person would, after each
 * load of the tab.
 */
export async function openNotificationGroups(page: Page) {
  const groups = page.locator("[data-notification-group]");
  await expect(groups.first(), "Notification settings drew no groups").toBeVisible({ timeout: 60_000 });
  const n = await groups.count();
  for (let i = 0; i < n; i++) {
    const g = groups.nth(i);
    if ((await g.getAttribute("aria-expanded")) === "true") continue;
    await g.click();
    await expect(g).toHaveAttribute("aria-expanded", "true");
  }
}

/** Service-role (local .env) or admin-account (CI) token that may read error_logs, else null. */
async function errorLogReader(api: APIRequestContext): Promise<{ apikey: string; token: string } | null> {
  const envPath = join(REPO_ROOT, ".env");
  if (!process.env.CI && existsSync(envPath)) {
    const m = /^SUPABASE_SERVICE_ROLE_KEY=(.*)$/m.exec(readFileSync(envPath, "utf8"));
    if (m) {
      const key = m[1].trim().replace(/^["']|["']$/g, "");
      return { apikey: key, token: key };
    }
  }
  // CI: the admin account's session, minted with the service role (Q1314).
  const admin = envCreds("admin");
  if (admin) {
    const s = await mintAdminSession({
      email: admin.email,
      serviceKey: admin.serviceKey,
      supabaseUrl: SUPABASE_URL,
      anonKey: ANON,
      onVerify: countSignIn(api),
    }).catch((e: unknown) => {
      console.warn(`[journeys] admin mint for the error_logs read failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
    if (s) return { apikey: ANON, token: s.access_token };
  }
  return null;
}

/**
 * THE APP CAN NAVIGATE ITSELF OUT FROM UNDER A `page.goto`, AND DOES — in
 * WebKit, under load. Seen twice on #1595:
 *
 *   notifications.spec.ts  goto ".../posts?job=…"  interrupted by ".../profile?tab=warnings&_v=1790058631340"
 *   03-account.spec.ts:66  goto ".../profile"         interrupted by ".../user/437de07d-…?_v=1790094227753"   (run 35751533019)
 *
 * ONE mechanism, not two. `_v=` has exactly one writer in the whole app —
 * `hardReloadBypassCache` (src/lib/chunkReload.ts), the stale-chunk recovery —
 * and it does `location.replace(window.location.href + "&_v=<now>")`, i.e. it
 * reloads the page being LEFT. So the interrupting URL is never a destination
 * the app chose; it is just whatever screen the spec was navigating AWAY from,
 * which is why the two failures above look like different bugs and are not.
 * `/user/<id>?_v=` does NOT mean a user was bounced onto someone's profile: it
 * means the poster was already ON that profile (03-account.spec.ts:294) when
 * the goto to /profile started.
 *
 * REPRODUCED in WebKit, deterministically, 2026-09-22, against the real built
 * `dist` at 127.0.0.1:4173: park a page, delay the next document by 4s, start
 * `goto("/profile")`, then dispatch `vite:preloadError` on the old window
 * (main.tsx:67 hands it to recoverFromChunkError, which reloads). Playwright
 * reports, verbatim:
 *
 *   page.goto: Navigation to "http://127.0.0.1:4173/profile" is interrupted by
 *   another navigation to "http://127.0.0.1:4173/login?redirect=%2Fuser%2F…&_v=1790098803572"
 *
 * In CI the cancelled module preload comes for free: WebKit aborts the old
 * screen's in-flight requests when the new navigation commits, and a cancelled
 * preload raises `vite:preloadError`.
 *
 * So it is tolerated ONCE, per navigation, and ANNOUNCED — never swallowed.
 * The tolerance is gated on `_v=` so it can only ever excuse the app's own
 * recovery reload; any other interrupted navigation is a real bug and still
 * fails. The retry calls the ORIGINAL goto, so a second interruption throws.
 *
 * The underlying product hole (a navigation started while a lazy chunk is in
 * flight can be eaten by the recovery reload, leaving the user where they
 * were) is filed in docs/OPEN.md. This makes every journey page survive it
 * instead of each spec remembering to.
 *
 * Guarded by src/test/journeyGotoToleratesRecoveryReload.test.ts.
 */
const tolerateRecoveryReload = (name: string, page: Page, testInfo: TestInfo): Page => {
  const goto = page.goto.bind(page);
  page.goto = async (...args: Parameters<Page["goto"]>) => {
    try {
      return await goto(...args);
    } catch (err) {
      const to = /interrupted by another navigation to "([^"]*)"/i.exec(String(err))?.[1];
      if (!to || !/[?&]_v=\d+/.test(to)) throw err;
      testInfo.annotations.push({
        type: "app-self-navigation",
        description: `${name}: goto ${String(args[0])} was interrupted by the app's chunk-recovery reload to ${to}; retried once`,
      });
      await page.waitForTimeout(2_000);
      return await goto(...args);
    }
  };
  return page;
};

type Journey = {
  /** Register a page so it is screenshotted if the journey fails. */
  track: (name: string, page: Page) => Page;
  /** A named milestone screenshot, attached to the report and kept under test-results. */
  milestone: (page: Page, name: string) => Promise<void>;
  /** LIFO cleanup, run even when the journey fails. Non-fatal, but announced. */
  cleanup: (label: string, fn: () => Promise<unknown>) => void;
  /**
   * Expect ONE specific report the journey itself provokes on purpose (e.g. a
   * parish-less ZIP). Matched against the message; anything else still fails.
   */
  allowReport: (message: RegExp, why: string) => void;
};

export const test = base.extend<{ journey: Journey }>({
  /**
   * THE HARNESS'S OWN REST CALLS ARE NOT UI ACTIONS, AND MUST NOT SHARE A BUDGET
   * WITH THEM.
   *
   * `APIRequestContext` inherits `use.actionTimeout`, which for these projects
   * is 20s — a deliberately tight bound on a CLICK, where 20s means the control
   * is not there. Applied to a prod round trip it means something else
   * entirely, and run 35696480072 spent all four of its failures saying so:
   *
   *   TimeoutError: apiRequestContext.post: Timeout 20000ms exceeded.
   *     → POST …/auth/v1/token?grant_type=password        (×3)
   *     → POST …/rest/v1/jobs?select=id                   (×1)
   *
   * Not one of them was about the app. The run before it (35691377627) had
   * already measured the same backend from inside the browser at 43.8s for
   * `/rest/v1/messages` and 44.1s for `/rest/v1/profiles`, so a 20s ceiling on
   * a prod write sits WELL BELOW the service's observed worst case — the exact
   * mistake bffd11f5c names for the password grant, which is why that one now
   * carries its own 45s and a retry. This is the same bound for every other
   * call, set once, where every spec picks it up without each having to
   * remember: 60s, comfortably above the 44.1s actually seen.
   *
   * It buys no test any extra leniency about being WRONG — a 404, a 42501 or a
   * bad payload still answers in milliseconds and still fails. It only stops a
   * slow answer being reported as no answer.
   */
  request: async ({ playwright }, provide) => {
    const api = await playwright.request.newContext({ timeout: 60_000 });
    await provide(api);
    await api.dispose();
  },
  journey: async ({ request }, provide, testInfo: TestInfo) => {
    const startedAt = new Date(Date.now() - 5_000).toISOString();
    resetBackendLatency();
    const pages = new Map<string, Page>();
    const clientReports: string[] = [];
    const allowed: RegExp[] = [];
    // Local development only: lets later steps be built while a known, filed
    // defect is waiting to deploy. Refused in CI so it can never hide one there.
    if (process.env.JOURNEY_ALLOW_REPORTS) {
      if (process.env.CI) throw new Error("JOURNEY_ALLOW_REPORTS is local-only and must not be set in CI");
      allowed.push(new RegExp(process.env.JOURNEY_ALLOW_REPORTS));
      testInfo.annotations.push({ type: "allowed-report", description: `local override: ${process.env.JOURNEY_ALLOW_REPORTS}` });
    }
    const cleanups: Array<{ label: string; fn: () => Promise<unknown> }> = [];
    const dir = testInfo.outputPath("milestones");
    mkdirSync(dir, { recursive: true });
    let n = 0;

    await provide({
      track: (name, page) => {
        pages.set(name, page);
        tolerateRecoveryReload(name, page, testInfo);
        // Every report() the client fires lands as a POST to error_logs; catch it at the wire.
        page.on("request", (req) => {
          if (req.method() === "POST" && req.url().includes("/rest/v1/error_logs")) {
            clientReports.push(`${name} @ ${page.url()}: ${(req.postData() ?? "").slice(0, 400)}`);
          }
        });
        return page;
      },
      milestone: async (page, name) => {
        // Let the screen finish loading first, so a milestone shows the screen and not its skeleton.
        await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
        const file = join(dir, `${String(++n).padStart(2, "0")}-${name.replace(/[^a-z0-9-]+/gi, "_")}.png`);
        await page.screenshot({ path: file }).catch(() => {});
        await testInfo.attach(`milestone: ${name}`, { path: file, contentType: "image/png" }).catch(() => {});
      },
      allowReport: (message, why) => {
        allowed.push(message);
        testInfo.annotations.push({ type: "allowed-report", description: `${message}: ${why}` });
      },
      cleanup: (label, fn) => {
        cleanups.push({ label, fn });
      },
    });

    // Always annotated, so a SLOW GREEN run is visible too — that is the
    // warning that the next red is coming. Announced as a CI warning only on a
    // red, where it is the first thing to read before blaming the screen.
    const latency = backendLatencyReport();
    if (latency) {
      testInfo.annotations.push({ type: "prod-latency", description: latency });
    }
    // Read before the cleanups run: they use the API context, not a page.
    const lostWrites = await heldWritesNeverAnswered(5_000);
    if (lostWrites.length) {
      testInfo.annotations.push({ type: "held-write-lost", description: lostWrites.join("; ") });
      announceUncovered(
        "A write never reached the server: the test navigated first",
        `${testInfo.title}: ${lostWrites.join("; ")}. Wait for the write's response before page.goto/reload.`,
      );
    }

    if (testInfo.status !== testInfo.expectedStatus && testInfo.status !== "skipped") {
      if (latency) {
        announceUncovered(
          "Prod was SLOW while this journey failed",
          `${testInfo.title}: ${latency}. Read this before reading the failure as a product defect.`,
        );
      }
      for (const [name, page] of pages) {
        if (page.isClosed()) continue;
        const file = testInfo.outputPath(`failure-${name}.png`);
        await page.screenshot({ path: file }).catch(() => {});
        await testInfo.attach(`failure: ${name}`, { path: file, contentType: "image/png" }).catch(() => {});
        const aria = await page.locator("body").ariaSnapshot({ timeout: 5_000 }).catch(() => "");
        await testInfo.attach(`failure aria: ${name}`, { body: `${page.url()}\n${aria}`, contentType: "text/plain" }).catch(() => {});
      }
    }
    for (const c of cleanups.reverse()) {
      try {
        await c.fn();
      } catch (err) {
        // Not silent: announced as a CI warning. A cleanup failure must not mask the journey's own result.
        announceUncovered("Journey cleanup failed", `${testInfo.title}: ${c.label}: ${String(err).slice(0, 300)}`);
      }
    }

    // A report() fired means the user hit a real error, even if the screen recovered.
    if (testInfo.status === "passed") {
      expect(lostWrites, "the slow row held these writes and the test navigated away before they were sent (wait for each write's response first)").toEqual([]);
      const unexpected = clientReports.filter((r) => !allowed.some((re) => re.test(r)));
      expect(unexpected, `the app reported errors during the journey:\n${unexpected.join("\n")}`).toEqual([]);
      const reader = await errorLogReader(request);
      if (!reader) {
        announceUncovered("error_logs not checked", "no service-role .env and no PLAYWRIGHT_ADMIN_EMAIL + SUPABASE_SERVICE_ROLE_KEY; only client-side report() POSTs were watched.");
      } else if (sessionCache.size) {
        const ids = [...sessionCache.values()].map((s) => s.user.id).join(",");
        const r = await request.get(
          `${SUPABASE_URL}/rest/v1/error_logs?select=created_at,severity,message,url,user_id&created_at=gte.${encodeURIComponent(startedAt)}&user_id=in.(${ids})`,
          { headers: { apikey: reader.apikey, Authorization: `Bearer ${reader.token}` } },
        );
        expect(r.ok(), `reading error_logs failed: ${r.status()} ${await r.text()}`).toBe(true);
        const rows = ((await r.json()) as Array<{ message: string }>).filter((row) => !allowed.some((re) => re.test(row.message)));
        expect(rows, `error_logs rows written by the test accounts during this journey`).toEqual([]);
      }
    }
  },
});

export { expect };

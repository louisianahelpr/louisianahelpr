import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { publicText } from "../lib/publicText.mjs";

/**
 * WHAT A PRESS FAILURE IS NOT — docs/OPEN.md Q128.
 *
 * Triage of press-every-control run 35837735324 (e96adc16d, red, 2026-09-23).
 * Every class below was counted as a CONTROL failure (or, for the last two,
 * hid the run's real result) although the control did nothing wrong. Each
 * rule is narrow on purpose and each has its own test in
 * src/test/pressFailureClass.test.ts; nothing here is silent: the caller lists
 * every reclassified line in coverage.md.
 *
 *   1. TELEMETRY. "429 POST envelope/" on /profile?tab=earnings, /signup,
 *      /profile?tab=schedule, /profile?tab=home_history — Sentry's ingest
 *      rate-limiting OUR OWN reporter (and Chrome's console mirror of it,
 *      "Failed to load resource: ... 429"). Not the control's fault; the 429s
 *      still need their own look, so they are counted and printed apart.
 *   2. VENDOR 5xx. "500 GET apay-us.amazon.com/amazonpayMerchantId" on
 *      /post-job "Finish Paying" — Stripe's payment sheet asking Amazon Pay,
 *      which answered 500. A vendor answering 5xx is not our control. Only a
 *      5xx from a KNOWN vendor host with a real HTTP status: a 4xx, an
 *      unresolvable host (net::ERR_NAME_NOT_RESOLVED on a proof photo) or any
 *      host not on the list stays a failure.
 *   3. ANOTHER SWEEP'S LIVE FIXTURE. /admin?view=jobs "[E2E DO NOT ACCEPT] …
 *      › Refund Poster" — "control not found on a freshly loaded page". The
 *      row is a live fixture of the e2e journeys, which move it on (refund,
 *      release, cleanup) while this sweep runs. Only when the opener chain
 *      names that marker and NOT this harness's own "[PRESS DO NOT ACCEPT]".
 *   4. NOT CLICKABLE, UNREADABLE. /jobs/:id "Done — <date>" x3 — the 600-char
 *      slice was all selector and cut off the part of Playwright's call log
 *      that says WHY. The reason is now lifted to the front.
 *   5. ROUTINE TOKEN EXPIRY counted as a SESSION DEATH. A shard runs ~2.5h;
 *      the access token lives 1h. "GoTrue refuses the helper session" x3 and
 *      the clean-up's "HTTP 401 JWT expired" were expiry, and every "death"
 *      failed the run. A token about to expire is refreshed before the row,
 *      and only a token refused BEFORE its exp is a death.
 *   6. A CANCELLED SHARD IS A HIDDEN RED. Three shards hit timeout-minutes
 *      (150) and were cancelled: no coverage.md, no FAIL line, their failures
 *      only in the raw log. The sweep now stops itself inside its own budget,
 *      lists the rows it did not reach, writes the report, and fails loudly.
 */

/** Our own telemetry: the app's Sentry DSN host and PostHog (src/lib/sentry.ts, src/lib/posthog.ts). */
export const TELEMETRY_HOST_RX = /(^|\.)(sentry\.io|posthog\.com)$/i;

/**
 * Vendor hosts the app's CSP lets the page reach (index.html), plus Amazon Pay,
 * which Stripe's payment sheet calls from its own frame.
 */
export const VENDOR_HOST_RX =
  /(^|\.)(stripe\.com|stripe\.network|amazon\.com|apple-mapkit\.com|openstreetmap\.org|pwnedpasswords\.com|vercel-scripts\.com)$/i;

function hostOf(url) {
  try { return new URL(String(url ?? "")).hostname; } catch { return ""; }
}

/**
 * Who a failed request's host belongs to.
 * @returns {"app" | "telemetry" | "vendor"}
 */
export function requestOwner(url) {
  const host = hostOf(url);
  if (!host) return "app";
  if (TELEMETRY_HOST_RX.test(host)) return "telemetry";
  if (VENDOR_HOST_RX.test(host)) return "vendor";
  return "app";
}

/**
 * Classify one failed HTTP response.
 * @returns {"app" | "telemetry" | "vendor-5xx"}
 *   app        — counts against the control, as before.
 *   telemetry  — our reporter was refused; listed apart, never a control failure.
 *   vendor-5xx — a known vendor host answered 5xx; listed apart.
 */
export function classifyFailedResponse({ url, status }) {
  const owner = requestOwner(url);
  if (owner === "telemetry") return "telemetry";
  if (owner === "vendor" && Number(status) >= 500) return "vendor-5xx";
  return "app";
}

/**
 * Chrome mirrors every failed resource load into the console as
 * "Failed to load resource: the server responded with a status of N ()",
 * with the resource's URL only in the message's location. Classify that
 * mirror exactly like the response it mirrors; every other console error
 * (and a network-level failure with no status) is the app's.
 */
export function classifyConsoleError({ text, locationUrl }) {
  const m = /Failed to load resource: the server responded with a status of (\d{3})/.exec(String(text ?? ""));
  if (!m) return "app";
  return classifyFailedResponse({ url: locationUrl, status: Number(m[1]) });
}

/** This harness's own fixtures (pressProdSafety.PRESS_MARKER) vs the e2e journeys' live fixtures. */
export const OWN_FIXTURE_MARKER = "[PRESS DO NOT ACCEPT]";
export const FOREIGN_FIXTURE_MARKER = "[E2E DO NOT ACCEPT]";
export const FOREIGN_FIXTURE_SKIP =
  "on another sweep's live fixture ([E2E DO NOT ACCEPT]), which that sweep moved on between loads";

/** True when the control was reached through a row that is another sweep's live fixture. */
export function isForeignSweepFixture(chain) {
  const text = (chain ?? []).map(String).join(" › ");
  return text.includes(FOREIGN_FIXTURE_MARKER) && !text.includes(OWN_FIXTURE_MARKER);
}

/** Playwright call-log phrases that say why a click never landed. */
const CLICK_REASONS = [
  // "- <div class=…></div> intercepts pointer events": the covering element is
  // the text between the call log's last "- <" and the phrase. Not the last
  // "- ": an element's own text may hold one, and what stood before it (the
  // opening tag) is what tells publicText that the rest is screen text.
  [/- ([^-][^]*?) intercepts pointer events/gi, (m) => `covered: ${m[1].split(/ - (?=<[a-z])/i).pop().slice(0, 160)} intercepts pointer events`],
  [/element is not visible/gi, () => "not visible"],
  [/element is not enabled|element is disabled/gi, () => "not enabled"],
  [/element is not stable/gi, () => "still moving (not stable)"],
  [/element is outside of the viewport/gi, () => "outside the viewport"],
  [/element was detached from the DOM/gi, () => "detached from the DOM"],
  [/element is not attached to the DOM/gi, () => "not attached to the DOM"],
];

/** The reason a Playwright click timed out, lifted out of its call log (the LAST reason logged wins). */
export function clickFailureReason(message) {
  const msg = String(message ?? "").replace(/\s+/g, " ");
  let best = null, end = -1;
  for (const [rx, fmt] of CLICK_REASONS) {
    for (const m of msg.matchAll(rx)) {
      const e = m.index + m[0].length;
      if (e > end) { end = e; best = fmt(m); }
    }
  }
  return best ?? "reason not in the call log";
}

/** Decode a JWT's exp (ms since epoch), or null. */
export function jwtExpiryMs(token) {
  try {
    const part = String(token ?? "").split(".")[1];
    if (!part) return null;
    const json = JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return typeof json.exp === "number" ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Refresh margin: a row can take many minutes, so refresh well before exp. */
export const TOKEN_REFRESH_MARGIN_MS = 15 * 60 * 1000;

/** The token expires (or has expired) within the margin — refresh it; this is not a death. */
export function tokenNeedsRefresh(token, now = Date.now(), marginMs = TOKEN_REFRESH_MARGIN_MS) {
  const exp = jwtExpiryMs(token);
  return exp !== null && exp - now <= marginMs;
}

/**
 * A refused session is a DEATH only if the token was not already expired when
 * it was refused. An expired token being refused is GoTrue doing its job.
 */
export function refusalIsDeath(token, now = Date.now()) {
  const exp = jwtExpiryMs(token);
  return exp === null || exp > now;
}

export const NOT_REACHED_STATUS = "not-reached";

/**
 * The sweep's own time budget. `budgetMs` must be below the job's
 * timeout-minutes so the run stops itself, reports what it did not reach and
 * fails with that reason, instead of being cancelled with no report.
 * @returns {boolean} true when no new row should be started.
 */
export function overTimeBudget({ startedAt, now = Date.now(), budgetMs }) {
  if (!(budgetMs > 0)) return false;
  return now - startedAt >= budgetMs;
}

/**
 * THE SWEEP PACES ITSELF TO THE PROD LOAD CEILING.
 *
 * e2e/request-budgets.json sets `ceilingPerMinute` (400) for every label, and
 * the budget step fails a run whose busiest wall-clock minute exceeds it. Run
 * 36069319716: shard 1 peaked at 599 and shard 4 at 587 while their averages
 * were ~190/min (25,986 and 18,275 requests over ~135 min). The peaks are
 * bursts: a reload plus an opened feed plus the navigation a press starts.
 *
 * So before each press cycle the harness asks how many metered requests the
 * current minute already holds, and when this minute's count plus the largest
 * burst one cycle has produced so far would pass the ceiling, it waits for the
 * next minute. Same idea as paymentPaceMs: the limit is read, not guessed, so
 * tightening the ceiling slows the sweep instead of turning it red.
 *
 * @returns {number} milliseconds to wait before the next cycle (0 = go now).
 */
export function ceilingWaitMs({ minutes, now = Date.now(), ceiling, burst }) {
  if (!(ceiling > 0)) return 0;
  const minute = Math.floor(now / 60_000);
  const used = minutes?.[minute] ?? 0;
  if (used === 0 || used + Math.min(burst, ceiling) <= ceiling) return 0;
  return (minute + 1) * 60_000 - now + 50;
}

/** The burst estimate before any cycle has been measured, and its floor. */
export const MIN_CYCLE_BURST = 100;

/**
 * THE BURST ESTIMATE FOLLOWS THE RECENT CYCLES, NOT THE WORST ONE EVER.
 *
 * #1582, press run 36208184593 (2026-09-26, this pacing's first run): shard 1 averaged
 * ~125 requests/min against a 400 ceiling and still did not reach 37 rows
 * (14 before pacing). `/home` customer took 44 min for 81 presses and
 * `/home` helper 50 min for 67 (9.5 and 8 min in run 36069319716): the
 * estimate was the run's all-time largest cycle, so after one heavy cycle
 * (a row's cold load, an opened feed) every later cycle waited for the next
 * minute as soon as the current one held any traffic. And pacing to exactly
 * the ceiling still let the busiest minute reach 455.
 *
 * So the estimate is the largest of the last RECENT_CYCLES cycles (floored at
 * MIN_CYCLE_BURST), and the pacer aims PACE_HEADROOM below the ceiling, so a
 * cycle heavier than its estimate lands under the limit rather than over it.
 */
export const RECENT_CYCLES = 6;
export const PACE_HEADROOM = 0.85;
export function cycleBurstEstimate(recent) {
  const window = (recent ?? []).slice(-RECENT_CYCLES);
  return Math.max(MIN_CYCLE_BURST, ...window);
}

/**
 * AN OVERLAY OPENED FROM THE HEADER IS THE SAME OVERLAY ON EVERY ROUTE.
 *
 * Run 36069319716 (2026-09-25) did not reach 32 rows (14 + 7 + 11 + 0) inside its 135-minute
 * budget, and the rows it never reached were the ones after the admin views:
 * /jobs/:id x2, /legal, /terms, /support, /rules, /browse. Each admin view took
 * 12-17 minutes and found 54-85 controls whatever the view: /admin?view=export
 * 63, subscriptions 60, banreview 60, jobs 60, credentials 60. Those ~55 shared
 * controls are the admin menu (AdminTopBar's "Open the admin menu" opens
 * AdminSidebar's sheet: 25 view rows, their pin buttons and the footer) plus
 * the bell's panel. Every one is pressed through an opener chain, so each costs
 * a reload, a replay of the opener and an overlay fill, and the same sheet was
 * walked once per admin view: 25 times a night, per persona.
 *
 * A control inside an overlay whose opener is page chrome (inside <header> or
 * <nav>) renders the same controls with the same destinations on every route.
 * Once such a control has PASSED on one row of this run, the same control (same
 * persona, same opener chain, same signature) on a later row is not pressed
 * again, and the entry names the row where it passed. A control that FAILED is
 * pressed again on every row, so a failure is never hidden behind an earlier
 * one; page-level chrome (the bell, the menu button, the dock) is still pressed
 * on every row.
 */
export const CHROME_SKIP =
  "header chrome overlay: this identical control (same persona, opener and target) already passed on an earlier row of this run";

/** Identity of a chrome-overlay control across rows. */
export function chromeKey({ persona, chain, sig }) {
  return [persona, ...(chain ?? []), sig ?? ""].join("\u0001");
}

/** CHROME_SKIP when this overlay control already passed elsewhere in the run, else null. */
export function chromeDisposition({ fromChrome, depth, key, passedOn }) {
  if (!fromChrome || !(depth > 0)) return null;
  return passedOn.has(key) ? CHROME_SKIP : null;
}

/**
 * A ROUTE THAT REDIRECTS IN STEPS LANDS ON ITS LAST URL.
 *
 * Signed in, /jobs/:id renders <Navigate to="/home?quickApply=<id>">
 * (src/pages/jobs/JobDetail.tsx); for the job's own poster QuickApplyHandler
 * then replaces that with /posts?highlight=<id>, and JobListPage drops
 * `highlight` after its first paint. Run 36069319716,
 * `/jobs/4a980ec0… customer`: the dock's "Posts", "Jobs", "Messages",
 * "Profile" were enumerated with none of them the current tab, then failed
 * NOT CLICKABLE with the resolved element `<button aria-label="Posts"
 * aria-current="page">`: the screen was inventoried mid-redirect and pressed
 * on a different one.
 *
 * The landing is read once the URL has held still for `quietMs`.
 * @param {{ t: number, url: string }[]} samples in time order
 */
export function landingSettled(samples, quietMs) {
  if (!samples.length) return false;
  const last = samples[samples.length - 1];
  let i = samples.length - 1;
  while (i > 0 && samples[i - 1].url === last.url) i--;
  return last.t - samples[i].t >= quietMs;
}
export const LANDING_QUIET_MS = 1500;

/** How a log line names a control: its label, or for a signed-in persona (whose screens show members' names) its place on the page. */
export function logLabel(persona, label, path) {
  return persona !== "anon" ? `control at ${path || "unknown path"}` : `"${label}"`;
}

/**
 * THE LOG IS THE ONLY REPORT A CLOUD TRIAGE CAN READ.
 *
 * Issue #1582 (run 36069319716): the per-row log line listed at most FOUR
 * failures and never said WHY a control was left unpressed, so "90 control(s)
 * unpressed without a documented reason" on shard 2 could not be traced to a
 * single control from the log; coverage.md has it, but the shard artifacts are
 * not downloadable from the agents that triage the red (the blob host is
 * outside their network policy). Q389(b) stayed "not root-caused, needs the
 * artifacts" for the same reason.
 *
 * So every FAILED press and every UNDOCUMENTED skip gets its own log line, in
 * full, under the row's summary line. Documented skips and passes stay in
 * coverage.md only: they are not what a red is made of.
 *
 * A SIGNED-IN ROW NAMES NO LABEL (SEC-01, 2026-12-25). The log of a public repo
 * is public, and a control's label is often a member's name: an admin's rows, a
 * message thread, an applicant. Only the signed-out persona, which sees what any
 * visitor sees, keeps its labels. The other rows print where the control is on the page and a reason with every
 * quoted screen text removed; the label is in the leg's encrypted evidence.
 *
 * @param {{ route: string, persona: string, controls: readonly { chain?: readonly string[], result?: string, why?: string }[], documented: ReadonlySet<string>, max?: number }} a
 * @returns {string[]}
 */
export function rowDetailLines({ route, persona, controls, documented, max = 700 }) {
  const out = [];
  for (const c of controls ?? []) {
    const kind = c.result === "FAIL" ? "FAIL" : c.result === "SKIP" && !documented.has(c.why ?? "") ? "UNDOCUMENTED SKIP" : null;
    if (!kind) continue;
    const said = persona !== "anon" ? publicText(c.why) : String(c.why ?? "");
    const why = said.replace(/\s+/g, " ").slice(0, max);
    out.push(`[${route} ${persona}]   ${kind} ${logLabel(persona, (c.chain ?? []).join(" › "), c.path)} — ${why}`);
  }
  return out;
}

/**
 * SHARDS PULL ROWS FROM ONE QUEUE (nightly-red #1582, run 36230166945, 2026-09-26).
 *
 * The shards used to split the route list round-robin (`k % 4`), blind to
 * cost. That night shard 2 finished in 73 min and sat idle while shard 4
 * stopped at its 135-min budget with 12 rows not reached: /admin?view=jobs
 * alone took 97 min (412 presses). Shard-time summed to ~430 min of the 540
 * available, so the work fit; the split did not.
 *
 * Now every shard walks the whole list and CLAIMS each row (route x persona)
 * before walking it, by an atomic mkdir in the run's PRESS_QUEUE_DIR, so a
 * shard with time left takes the next row instead of idling. A shard of an
 * earlier wave that reaches its budget stops claiming and releases a row it
 * had to cut short, so the next wave walks it whole. Only the LAST wave
 * reports rows as not reached, and it claims each first, so no row is
 * reported twice and none is silently dropped.
 */
export function claimRow({ dir, key }) {
  mkdirSync(dir, { recursive: true });
  try {
    mkdirSync(join(dir, key));
    return true;
  } catch (e) {
    if (e && e.code === "EEXIST") return false; // another shard has it
    throw e;
  }
}

export function releaseRow({ dir, key }) {
  rmSync(join(dir, key), { recursive: true, force: true });
}

/**
 * What a queued shard does with the next unclaimed row.
 *  - "walk": claim it and walk it.
 *  - "stop": over budget in an earlier wave; leave it for the next wave.
 *  - "not-reached": over budget in the last wave; claim it and report it.
 */
/**
 * Q1689: a later wave whose shard found every row already claimed by earlier
 * waves has nothing to press, and that is a drained queue, not an empty
 * inventory. press-every-control 37605969628 (2026-10-07): leg 6's shards 11
 * and 12 printed `found=0` and failed the run on the Q52 empty-inventory rule
 * although legs 1-5 had pressed every row. Drained only when this shard walked
 * no row, did not stop on its budget, and saw at least one row claimed by
 * another shard; an empty inventory (nothing to claim) still fails.
 */
export function drainedQueueShard({ queueDir, rowsWalked, claimedElsewhere, stopped }) {
  return Boolean(queueDir) && rowsWalked === 0 && claimedElsewhere > 0 && !stopped;
}

export function queuedRowAction({ overBudget, lastWave }) {
  if (!overBudget) return "walk";
  return lastWave ? "not-reached" : "stop";
}

/**
 * A PRESS THAT CHANGED THE SCREEN IN PLACE DOES NOT COST A RELOAD.
 *
 * Run 43584967592 (2026-11-14) left 312 of 479 rows unreached: the walk was
 * about 2.5x over its legs. /profile?tab=receipts (customer) spent a whole
 * 46.7-min leg on 277 presses, 275 of them a receipt row opening in place
 * ("changed a toggle/field"), and each one was followed by a full-screen
 * reload: ~190 requests (the routes turn Chromium's HTTP cache off), ~14 of
 * them backend calls, and 33.4 of the 46.7 minutes were the request-ceiling
 * pace wait those reloads ran up.
 *
 * So a page-level press reloads the screen before the next press only when
 * it LEFT the screen (navigated), WROTE (a backend write finished, which can
 * consume or reorder rows), left an overlay open or closed one it did not
 * open, FAILED (an error state is never the next press's baseline), was a
 * gate-approved write, or ran inside an opener chain. A press that only
 * changed the screen in place (a row opened, a toggle flipped, a field
 * appeared) keeps the page, and the next press first checks that its DOM
 * path still holds the same control (pressTargetStillAt); any doubt reloads,
 * exactly as before. Every control is still pressed.
 */
export function pressNeedsReload({ navigated, wrote, overlaysChanged, failed, mutating, inChain }) {
  return !!(navigated || wrote || overlaysChanged || failed || mutating || inChain);
}

/**
 * After an in-place press, may the next control be pressed without a reload?
 * Only when the control now at its queued DOM path has the signature it was
 * enumerated with. Anything else (gone, or another control now sits at that
 * path) answers false and the caller reloads first.
 */
export function pressTargetStillAt({ now, path, sig }) {
  const at = (now ?? []).find((c) => c.path === path);
  return !!at && at.sig === sig;
}

/**
 * THE CLAIM QUEUE STARTS AT A DIFFERENT ROW EACH RUN (backstop).
 *
 * Shards claim rows in route order, so a run that runs out of legs always
 * leaves the SAME tail unwalked: run 43584967592 (2026-11-14) never reached 312 rows, and
 * the next run would have started at row 0 again. The order is rotated by
 * the workflow's run number (PRESS_ROTATE = github.run_number, identical for
 * every leg and shard of one run, so every shard still agrees on the order),
 * stepping by about 0.618 of the list (a Weyl sequence), so consecutive runs
 * start far apart and every row reaches the front within a few runs. The
 * row keys keep their original index, so claims stay unique. Without
 * PRESS_ROTATE (a local run) the order is unchanged.
 * @returns {number[]} every index 0..length-1 exactly once.
 */
export function rotatedRowOrder({ length, rotate }) {
  const n = Math.max(0, Math.floor(Number(length) || 0));
  const r = Number.parseInt(String(rotate ?? ""), 10);
  const start = n && Number.isFinite(r) && r > 0 ? Math.floor(((r * 0.6180339887498949) % 1) * n) % n : 0;
  return Array.from({ length: n }, (_, i) => (start + i) % n);
}

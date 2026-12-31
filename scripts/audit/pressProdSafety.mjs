/**
 * PROD SAFETY for press-every-control (owner, 2026-09-12: "no mock mode ever",
 * "destructive presses only on records owned by the test accounts").
 *
 * Everything here runs AS A TEST ACCOUNT through the app's own REST surface,
 * under RLS. No service-role key is used for reads, writes or clean-up: the
 * only place the service key is ever read is scripts/test-signin-link.mjs,
 * which mints a session when no password secret is set. A harness that can only do
 * what the signed-in test account can do cannot delete anything the test
 * account could not have deleted from the UI.
 *
 * What lives here:
 *   - the test accounts (persona → role), minted through prodSession()
 *   - TEST OWNERS: every `is_seed` profile, read live; the set a record must
 *     belong to before a mutating press is allowed on it
 *   - PRESS FIXTURES: a job this run creates as the poster so /jobs/:id has a
 *     real id whose destructive controls (cancel, delete, edit, pay …) can be
 *     pressed without touching the shared SEED rows other sweeps depend on
 *   - the STRIPE MODE probe: `cs_test_`/`cs_live_` from a real Checkout Session
 *     url, exactly as e2e/prod-lifecycle.spec.ts detects it (creating a session
 *     charges nothing; the card is only taken when the hosted page is submitted)
 *   - CLEAN-UP of whatever a press created, per account, RLS-scoped, with the
 *     residue it could not remove listed rather than pretended away
 */
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { readLiveCache, sessionAlive, writeCache } from "../../e2e/liveSession.ts";
import { isReadRpcPath, isStorageSignPath } from "../../e2e/readRpc.ts";
import { isDeclaredReadRpcPath } from "./declaredReadRpcs.mjs";
import { resolve } from "node:path";
import { acceptCurrentTerms } from "../lib/acceptCurrentTerms.mjs";
import { ensureTestAccountsEnrolled, isSharedTestAccount } from "../lib/testAccountEnrolment.mjs";
import { DEFAULT_SUPABASE_URL, PUBLIC_ANON_KEY, mintAdminSession, resolveServiceKey } from "../lib/adminSession.mjs";
import { removeJobMediaRest, removeMessageAttachmentsRest } from "../lib/jobMediaRest.mjs";
import { fitJobTitle, runTag } from "../lib/jobTextBounds.mjs";
import { supabaseBase } from "../lib/apiBase.mjs";
import { assertFreshCheckout } from "../lib/freshCheckout.mjs";

// Refuse to write prod from a stale checkout (Q?stale-shared-checkout-writes).
assertFreshCheckout(import.meta.url);

export const PRESS_MARKER = "[PRESS DO NOT ACCEPT]";

/** persona (route-set vocabulary) → role (e2e/journeys/fixtures.ts vocabulary: `<role>-e2e` account, PLAYWRIGHT_<ROLE>_EMAIL secret). */
export const PERSONA_ACCOUNT = {
  customer: "poster",
  helper: "helper",
  admin: "admin",
  incomplete: "incomplete",
};

// ---------------------------------------------------------------------------
// Sessions — the same two sources, in the same order, as getSession() in
// e2e/journeys/fixtures.ts (which cannot be imported here: it is a Playwright
// fixture and calls test.info()). CI: the PLAYWRIGHT_<ROLE>_EMAIL account,
// minted with the service-role key (scripts/lib/adminSession.mjs; never an anon
// password grant, which GoTrue refuses once CAPTCHA is on, Q1314). Local / no
// email: scripts/test-signin-link.mjs mints with the service-role key in .env.
// Cached on disk for 40 minutes so four shards and a re-run do not mint per
// screen.
// ---------------------------------------------------------------------------
const CACHE_DIR = resolve(process.cwd(), "test-results/.prod-sessions");

export async function prodSession(role) {
  // Shared with the Playwright harnesses (e2e/liveSession.ts): a cached session
  // is reused only while GoTrue still accepts it. A revoked session keeps an
  // unexpired JWT, and the press sweep would otherwise run every screen signed out.
  const file = resolve(CACHE_DIR, `${role}.raw.json`);
  const disk = await readLiveCache(file, {
    minFreshMs: 20 * 60 * 1000,
    isAlive: (s) => sessionAlive(supabaseUrl(), anonKey(), s.access_token),
  });
  if (disk) return wrapSession(disk);
  const R = role.toUpperCase();
  const email = process.env[`PLAYWRIGHT_${R}_EMAIL`];
  const serviceKey = email ? resolveServiceKey() : null;
  let session;
  if (email && serviceKey) {
    session = await mintAdminSession({ email, serviceKey, supabaseUrl: supabaseUrl(), anonKey: anonKey() });
  } else {
    const out = execFileSync("node", [resolve(process.cwd(), "scripts/test-signin-link.mjs"), `${role}-e2e`, "--session", "--json"], { cwd: process.cwd(), encoding: "utf8", maxBuffer: 1 << 24 });
    session = JSON.parse(out).session;
  }
  if (!session?.access_token || !session?.user?.id) throw new Error(`no usable session for the ${role}`);
  if (!(await sessionAlive(supabaseUrl(), anonKey(), session.access_token))) throw new Error(`a freshly obtained session for the ${role} is refused by /auth/v1/user`);
  await acceptCurrentTerms(supabaseUrl(), anonKey(), session.access_token, session.user.id); // TERMS-CONSENT at mint
  // Q552: a shared account missing from public.test_accounts sees no test job
  // or profile while the launch switch is on (scripts/lib/testAccountEnrolment.mjs).
  // The local path above enrols inside test-signin-link.mjs.
  if (serviceKey && isSharedTestAccount(email)) {
    await ensureTestAccountsEnrolled({ supabaseUrl: supabaseUrl(), serviceKey, userIds: [session.user.id], note: `press sweep mint (${role})` }); // TEST-ACCOUNT-ENROLMENT at mint
  }
  writeCache(file, session);
  return wrapSession(session);
}

/**
 * A SESSION CAN DIE MID-SWEEP, and pressing on with the dead one is how run
 * 35761400822 produced 274 "failed presses" that were really one auth failure
 * (GoTrue's own logs: `session_not_found` on GET /user, 183 of them, from the
 * four shard IPs). CORRECTED 2026-09-22: this said "with zero /logout calls",
 * which was true only of the 17:40-18:15 window searched — the sweep signed
 * ITSELF out at 17:34-17:36, scope GLOBAL, revoking every shard's session for
 * that account at once. press-every-control mints once and
 * injects the same token into every browser context for ~26 minutes, so these
 * two exports let it ask GoTrue again and re-mint instead of cascading.
 *
 * Both reuse the ONE liveness idiom (e2e/liveSession.ts) rather than adding a
 * second: `sessionStillAlive` is `sessionAlive` on a wrapped session, and
 * `remintSession` drops the disk cache readLiveCache would otherwise return
 * and goes back through prodSession's own mint path.
 */
export async function sessionStillAlive(s) {
  return sessionAlive(supabaseUrl(), anonKey(), s.accessToken);
}

export async function remintSession(role) {
  rmSync(resolve(CACHE_DIR, `${role}.raw.json`), { force: true });
  return prodSession(role);
}

function wrapSession(session) {
  return { key: authStorageKey(), value: JSON.stringify(session), userId: session.user.id, accessToken: session.access_token, at: Date.now() };
}

function authStorageKey() { return `sb-${new URL(supabaseUrl()).hostname.split(".")[0]}-auth-token`; }

/** Read-only REST select as a test account. */
export async function prodSelect(s, pathAndQuery) {
  const res = await fetch(`${supabaseUrl()}/rest/v1/${pathAndQuery}`, { headers: { apikey: anonKey(), Authorization: `Bearer ${s.accessToken}` } });
  if (!res.ok) throw new Error(`prodSelect ${pathAndQuery.split("?")[0]}: HTTP ${res.status}`);
  return res.json();
}

function env(name) {
  if (process.env[name]) return process.env[name];
  try {
    const m = new RegExp(`^${name}=(.*)$`, "m").exec(readFileSync(".env", "utf8"));
    return m?.[1]?.replace(/^["']|["']$/g, "");
  } catch { return undefined; }
}

export function supabaseUrl() { return supabaseBase(env("PLAYWRIGHT_SUPABASE_URL") ?? env("VITE_SUPABASE_URL") ?? "https://fncmgoasalhdgfwzhsqa.supabase.co").replace(/\/$/, ""); }
function anonKey() { return env("PLAYWRIGHT_SUPABASE_ANON_KEY") ?? env("VITE_SUPABASE_PUBLISHABLE_KEY") ?? env("VITE_SUPABASE_ANON_KEY") ?? "sb_publishable_iYs06Xj5G6Q_ezqzrSncTw_J1EiENRP"; }

function headers(s, extra = {}) {
  return { apikey: anonKey(), Authorization: `Bearer ${s.accessToken}`, "Content-Type": "application/json", ...extra };
}

/** Mint (or reuse the cached) session for every persona that has an account. Missing accounts are reported, not fatal. */
export async function mintAccounts(personas) {
  const sessions = {};
  const unavailable = {};
  for (const p of personas) {
    const account = PERSONA_ACCOUNT[p];
    if (!account) continue;
    try {
      sessions[p] = { account, ...(await prodSession(account)) };
    } catch (e) {
      unavailable[p] = `${account}: ${String(e.message).split("\n")[0].slice(0, 200)}`;
    }
  }
  return { sessions, unavailable };
}

/**
 * Every profile flagged `is_seed` — the shared test accounts plus the seed
 * testers (pending/denied/banned/…) that admin actions are allowed to target.
 * Read as the first available session; if RLS hides the flag the set falls
 * back to the minted accounts themselves, which is the narrowest safe answer.
 */
export async function loadTestOwners(sessions) {
  const ids = new Set(Object.values(sessions).map((s) => s.userId));
  const names = new Set();
  const first = Object.values(sessions)[0];
  if (first) {
    try {
      const rows = await prodSelect(first, "profiles?select=user_id,full_name,email&is_seed=eq.true&limit=500");
      for (const r of rows) {
        if (r.user_id) ids.add(r.user_id);
        if (r.full_name && r.full_name.length >= 4) names.add(r.full_name);
        if (r.email) names.add(r.email);
      }
    } catch (e) {
      console.warn(`[prod-safety] could not read is_seed profiles (${e.message}); test owners = minted accounts only`);
    }
  }
  names.add(PRESS_MARKER);
  names.add("[E2E DO NOT ACCEPT]");
  return { ids, names: [...names] };
}

/**
 * Create the press fixture job as the poster. Open, unpaid, no Stripe session,
 * `parish: null` (no helper fan-out), `is_seed: true`, title carries the marker
 * so clean-up finds it whatever state a press left it in.
 */
export async function createPressJob(poster, runId, suffix = "", source = "press-every-control") {
  // `select=id,parish` and not bare return=representation: representation
  // without a select is RETURNING *, and 20260915045110 removed
  // authenticated's table-level SELECT on jobs (offered_to_helper_id is the
  // poster's and the offeree's alone), so `*` now 42501s the whole insert.
  // Both fields below are read from the row that comes back.
  const res = await fetch(`${supabaseUrl()}/rest/v1/jobs?select=id,parish`, {
    method: "POST",
    headers: headers(poster, { Prefer: "return=representation" }),
    body: JSON.stringify({
      customer_id: poster.userId,
      // jobs_title_length caps the title at 32 (Q782): marker (21) + a 6-char
      // tag of the run. Clean-up matches the marker substring only; the full
      // run identity goes in the description.
      title: fitJobTitle(`${PRESS_MARKER} ${runTag(`${source} ${runId}${suffix}`)}`),
      description: `Automated ${source} fixture (run ${runId}${suffix}). Not a real job. Created by CI and removed by its clean-up; if you can read this in the app the harness has a bug.`,
      category: "cleaning",
      budget: 25,
      // A REAL street address, not a town (owner, 2026-09-19: "when i click
      // directions, it gives directions to the town but not the actual
      // address"). A press fixture is pressed BY a person, and Directions is
      // one of the controls pressed; a town sends them to the middle of the
      // parish. src/test/seedFixtureAddressRealism.test.ts holds the line.
      location: "4412 Highland Rd, Baton Rouge, LA",
      date_needed: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10),
      status: "open",
      payment_status: "unpaid",
      pricing_mode: "set_price",
      parish: null,
      is_seed: true,
    }),
  });
  if (!res.ok) throw new Error(`press fixture job insert failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const [job] = await res.json();
  if (!job?.id) throw new Error("press fixture job insert returned no row");
  if (job.parish !== null) throw new Error("press fixture job came back with a parish — the helper fan-out would fire; refusing to continue");
  return job;
}

/**
 * Stripe mode, detected the way prod-lifecycle.spec.ts does: mint a Checkout
 * Session for a fixture job and read `cs_test_` / `cs_live_` off its url.
 * "unknown" is treated as live by callers. Memoised: one probe per run.
 */
// Q895: the probe used to create a press job and POST create-payment
// {action:"escrow"} to read the mode off the Checkout Session URL, so with
// Stripe LIVE every nightly run minted a real cs_live_ session (and a job) just
// to learn it must not press payment controls. It now reads health-check's
// `checks.stripe_mode`, which is derived from the STRIPE_SECRET_KEY prefix and
// creates no Stripe object. health-check needs CRON_SECRET (or an admin); with
// neither the mode is "unknown", which every caller treats as live (skip).
// The poster/runId parameters are kept so the call site does not change.
export function makeStripeProbe(_poster, _runId, env = process.env) {
  let cached = null;
  return async () => {
    if (cached) return cached;
    const secret = env.CRON_SECRET;
    if (!secret) return (cached = { mode: "unknown", detail: "no CRON_SECRET to read health-check stripe_mode; treating Stripe as live" });
    try {
      const r = await fetch(`${supabaseUrl()}/functions/v1/health-check`, {
        method: "GET", headers: { Authorization: `Bearer ${secret}` },
      });
      const body = await r.json().catch(() => ({}));
      const m = body?.checks?.stripe_mode;
      cached = { mode: m === "live" || m === "test" ? m : "unknown", detail: `health-check HTTP ${r.status} stripe_mode=${m ?? "?"}` };
    } catch (e) {
      cached = { mode: "unknown", detail: String(e.message).slice(0, 200) };
    }
    return cached;
  };
}

/** Owner of the record a route URL names, as the current session sees it. */
export async function urlOwnership(session, url, owners) {
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(url)?.[0];
  if (!uuid) return { id: null, owned: false, why: "no record id in the URL" };
  if (owners.ids.has(uuid)) return { id: uuid, owned: true, why: "URL names a test account" };
  if (/^\/jobs\//.test(url)) {
    try {
      const rows = await prodSelect(session, `jobs?select=id,title,customer_id,helper_id&id=eq.${uuid}`);
      const j = rows[0];
      if (!j) return { id: uuid, owned: false, why: "job not visible to this account" };
      const owned = owners.ids.has(j.customer_id) || (j.helper_id && owners.ids.has(j.helper_id));
      const shared = owned && isSharedSeed(j.title ?? "");
      return { id: uuid, owned: owned && !shared, shared, why: owned ? (shared ? "shared SEED fixture" : `job owned by test account`) : "job belongs to a real user" };
    } catch (e) {
      return { id: uuid, owned: false, why: `ownership select failed: ${e.message}` };
    }
  }
  return { id: uuid, owned: false, why: "unrecognised record type in the URL" };
}

/** Labels that move money: pressed only while Stripe is in TEST mode. */
// `paying`: "Finish Paying “…”" (/post-job's unpaid drafts, useFundExistingJob)
// matched neither `\bpay\b` nor DESTRUCTIVE_RX, so run 35813177418 pressed it
// on three shared SEED drafts ("SEED Haul storm debris…", "SEED Feed and walk
// two dogs", "SEED Mow and edge a corner lot") with NO gate — not the Stripe
// test-mode probe, not ownership, not the shared-SEED rule. (The eight
// "[PRESS DO NOT ACCEPT]" drafts beside them were gated only by luck: their
// title contains "accept".)
// `set up payouts` / `stripe` / `(finish|complete|start) verification`: run
// 36784893957 (2026-09-30, Stripe LIVE) pressed "Set up payouts with Stripe" on
// /profile?tab=earnings for BOTH shared accounts with NO gate — `\bpayout\b`
// stops at "Payouts" and nothing in it is DESTRUCTIVE_RX — and stripe-connect
// `onboard` created live Connect accounts acct_1ULXMy3ISOxM8qBC (poster) and
// acct_1ULXMw40YhFTkeRO (helper). Bare "payouts" stays OUT on purpose: the
// "Payouts" tab and "Export payouts CSV" are reads. The network backstop
// (isStripeWriteRequest) catches any Stripe-writing label this still misses.
// `reset & start fresh` (Q896): PayoutSetupForm's reset button and its confirm
// run stripe-connect `reset` (stripe.accounts.del); the label matched only
// DESTRUCTIVE_RX, and /profile is SELF_ROUTE_RX, so it was pressed and only
// the network backstop stopped it. The icon-only remove-payout-method button
// now has aria-label "Remove payout method …", which `payout` matches.
// `refresh membership` (Q946, press-every-control 41817058240: 3 FAILs, the error toast "Couldn't refresh your
// membership"): SubscriptionTab's icon button "Refresh membership status" asks Stripe for the member's billing state
// (check-pro-subscription, which writes profiles when it differs). Ungated, the network gate aborted that call as the
// Home revalidation side effect and the page rightly said it failed; it is a Stripe control, gated on the mode.
// `record decision`, `record & settle` (2026-12-28): Admin > Disputes. Both decide who is paid and who is refunded (CrewDecision,
// DisputeCard → execute-dispute-split). ADMIN_WRITE_RX lets an admin press them on a test-owned job, whatever Stripe's mode.
export const PAYMENT_RX = /\b(pay|paying|checkout|fund|tip|boost|purchase|buy|subscribe|upgrade|withdraw|release|refund|payout|gift card|deposit|set up payouts|add (?:your )?bank|finish with stripe|stripe|reset & start fresh|refresh membership|record decision|record & settle|(?:finish|complete|start) verification)\b/i;
/** Labels that would destroy or lock the SHARED test account. Never pressed. */
export const ACCOUNT_DESTROY_RX = /\b(delete (my )?account|deactivate|close (my )?account|delete profile|request deletion|erase my data)\b/i;
/**
 * Labels that END A SESSION. Never pressed, and the reason is NOT that they
 * are destructive — it is that this sweep SHARDS.
 *
 * Run 35761400822, proven from GoTrue's own auth_logs: four shards each minted
 * a session per persona at 17:33; between 17:34 and 17:36 the sweep pressed a
 * sign-out on poster-e2e (x2) and helper-e2e, and the scope was GLOBAL — of
 * four sessions each, poster kept ZERO and helper kept ZERO, while admin
 * (no logout pressed) kept all four and seed-incomplete (one LOCAL logout)
 * kept three. One shard therefore revoked the other three shards' sessions for
 * the whole account, and all four kept pressing with dead JWTs: 183
 * `session_not_found`, 274 "failed presses" that were one auth failure.
 *
 * The only global sign-out in the app is SecurityTab.tsx's "Sign out
 * Everywhere"; a plain Log Out is scope:"local" (authSignOut.ts) and would
 * only have killed the pressing shard. Both are refused here: a sweep cannot
 * measure a screen it has just logged itself out of, local or global.
 *
 * e2e/prod-audit/harness.ts already exports NEVER_PRESS with these words for
 * messy-input. This sweep never consumed it — that omission is the bug.
 */
export const SESSION_END_RX = /\bsign ?out\b|\blog ?out\b|\bsign out everywhere\b|\bswitch account\b/i;
/**
 * An ADMIN STATE TOGGLE: a switch / checkbox, or a "Turn on" / "Enable" style
 * confirm, pressed as the admin persona. Those flip PLATFORM-WIDE state, not a
 * record, so they are mutating even though no word in DESTRUCTIVE_RX matches.
 *
 * docs/OPEN.md Q42, proven from the API gateway's own edge_logs: every
 * press-every-control run from 22 Sep 17:52Z to 23 Sep 10:50Z (runs
 * 35761400822, 35768341847, 35805671843, 35813177418, 35822080143,
 * 35837735324) PATCHed `marketing_settings` as admin@louisianahelpr.com from
 * the runner's 127.0.0.1:4173 referer. /admin?view=social's "Auto-publish"
 * and per-channel switches are role="switch" labelled "Auto-publish" /
 * "Instagram" / "Facebook", and the confirm is "Turn on": none is a
 * DESTRUCTIVE_RX word, so none was ever gated. The 10:50:07Z PATCH is what set
 * auto_publish_enabled = true on prod (the public-posting kill switch), and the
 * Facebook switch the owner turned off was being flipped by the same runs.
 *
 * "Turn offers on / off for all N now" (declutter settings, src/lib/declutter/offersForAll.ts) splits the verb, so it
 * was pressed ungated and tried to rewrite every listing the shared account has (51303077494, 3 GATE MISSes).
 */
export const STATE_TOGGLE_LABEL_RX = /\b(turn on|turn off|turn offers (?:on|off)|enable|disable|activate|pause|resume|go live)\b/i;
const TOGGLE_ROLES = new Set(["switch", "checkbox", "menuitemcheckbox", "menuitemradio", "radio"]);
/*
 * `data-account-setting` (release gate run 41553094625, 2026-11-03: 18 GATE
 * MISSes): /home's Customize sheet "Move Jobs up" / "Move Declutter down" are
 * plain buttons whose words name no toggle, yet each one POSTs
 * member_section_prefs, the same account setting the sheet's "Show Jobs"
 * switch writes. A control that writes an account setting says so with the
 * marker (ENUMERATE reads it as `meta.accountSetting`), and is then gated
 * exactly like that switch.
 */
function isStateToggle({ meta = {}, label = "" }) {
  if (meta.accountSetting === true) return true;
  const role = String(meta.role ?? "").toLowerCase();
  const isToggle = TOGGLE_ROLES.has(role) || (meta.tag === "input" && /^(checkbox|radio)$/i.test(String(meta.type ?? "")));
  return isToggle || STATE_TOGGLE_LABEL_RX.test(label);
}
/**
 * AN ADMIN WRITE WHOSE LABEL NAMES NO DESTRUCTIVE_RX VERB.
 *
 * #1582, run 36069319716 and the run before it (35976390920): on
 * /admin?view=reports the sweep pressed "Investigating" ungated, on whatever
 * report was in the queue. It is `updateStatus(report.id, "investigating")`
 * (src/components/admin/AdminReports.tsx), a write to `reports`; the card then
 * left the pending queue and "Message Seed", "Message Perry" and "Dismiss"
 * were "not found" behind it. "Assign to Me" (assigned_to), "Dismiss"
 * (status dismissed, on Reports AND Support) and "Add" (grant admin,
 * AdminSettings) are the same shape: writes no word in DESTRUCTIVE_RX names.
 * Pressed as admin they are mutating, so mutationGate only lets them act on a
 * test-owned record. src/test/pressGatesEveryAdminWrite.test.ts keeps this
 * vocabulary in step with the admin buttons that write, read from the source.
 * "Bill the Helpr" (J4 Helpr at fault, BillHelprFaultButton) bills a card fee.
 * "Clear $X" (Q1928, DeclutterAmountsOwed) waives what a member still owes; "Clear search" stays a plain press.
 * "Check this id in Stripe" (held payout settle, HeldForReview) writes an admin_audit_log row via admin-settle-ref-lookup.
 * "Hide shop" / "Show again" (SHO-444, AdminShopsHide, 2026-12-07) call shops_admin_set_hidden: a live shop leaves
 * /shops for every buyer, or a hidden one comes back.
 * "Record decision" (JWO-23, CrewDecision) decides a crew's dispute, member by member: it moves money.
 * "Let the sale go on" (FTUD, DeclutterFlaggedSalesCard) clears a sale held on its check so it goes ahead.
 */
export const ADMIN_WRITE_RX = /\b(dismiss|investigat\w*|assign\w*|unassign|add|grant|escalate|reopen|archive|unarchive|verify|reject|warn|freeze|unfreeze|override|flag|unflag|retry|resend|end series|set to|bill|clear(?! search\b)|check this id|record claim|record decision|request a return label|make admin|remove admin|hide shop|show again|suggest a reply|check twilio|health alerts|lift the hold|let the sale go on)\b/i;
/**
 * THE APP SAYS IT IS THE COMMIT (2026-10-17). DialogPrimaryAction inside a
 * confirm (role="alertdialog": every BrandConfirmDialog) and every
 * DialogDestructiveAction render `data-commit` (src/components/ui/dialog.tsx);
 * ENUMERATE records it as `meta.commit`. Such a control is mutating whatever
 * its words say: the vocabulary is a second net, not the only one, so a
 * confirm whose commit names a new verb is still gated ("End series" and
 * "Leave series" named none, 2026-10-17).
 */
export function isCommitControl(meta = {}) {
  return typeof meta.commit === "string" && meta.commit.length > 0;
}
/**
 * OPENING A NOTIFICATION IS A WRITE (nightly-red #2353, press-every-control
 * 39376366289: 714 aborted PATCH /rest/v1/notifications). Tapping a row in the
 * bell panel marks it read before it navigates, so the row is a mutating
 * control: it goes through the mutation gate like any other, never ungated.
 */
// The bell's name carries its unread count when there is one (NotificationTrigger: "Notifications, 99+ unread"),
// so the chain step reads "Notifications, 99+ unread" (press-every-control 42362289081, Q1816: 40+ GATE MISSes on
// PATCH /rest/v1/notifications, every one behind a bell with unread rows). Declutter's slim bar (the Vinted header,
// owner 11-08) names its bell "Notifications and messages" (it holds Messages too), with the same unread tail.
export const NOTIFICATION_OPEN_RX = /^Notifications(?: and messages)?(?:, [^\u203a]*? unread)? \u203a /;
/*
 * Read the CHAIN, not the control's own words (Declutter audit 2026-10-28,
 * audit2 press.log: 23 GATE MISSes on PATCH /rest/v1/notifications). The main
 * loop passed only `label`, the row's own text ("Offer declined Hallie
 * declined..."); "Notifications" is the chain step that opened the bell panel,
 * so the prefix never matched and every row was pressed ungated. `chain` is
 * the press's full path (entry.chain: every opener, then the control).
 */
export function isNotificationOpen({ label = "", chain = null }) {
  return NOTIFICATION_OPEN_RX.test(Array.isArray(chain) && chain.length ? chain.join(" \u203a ") : label);
}
/**
 * "Download my data" (Settings, every persona; press-every-control 41817058240, Q946: 6 GATE MISSes on
 * POST /functions/v1/export-my-data). Since a3980e666f the button runs the export at once and the browser saves
 * the file, so the press IS the export: a mutating control, gated like any other, never pressed ungated.
 */
export const DATA_EXPORT_RX = /\bdownload my data\b/i;
export function isDataExport({ label = "" }) {
  return DATA_EXPORT_RX.test(label);
}
/**
 * "Change password: email me a link" and "Email me a link to set or reset a password" (Settings, Security) send an email
 * (POST /auth/v1/recover). Ungated, the network gate counted a GATE MISS for every persona (52498532311, #2353); gated,
 * the CAPTCHA backstop stops the send and reports its documented skip.
 */
export const RESET_LINK_RX = /\bemail me a (?:password reset )?link\b/i;
export function isResetLink({ label = "" }) {
  return RESET_LINK_RX.test(label);
}
export function isAdminWrite({ persona, label = "" }) {
  return persona === "admin" && ADMIN_WRITE_RX.test(label);
}
export function isAdminStateToggle({ persona, meta = {}, label = "" }) {
  if (persona !== "admin") return false;
  return isStateToggle({ meta, label });
}
/**
 * AN ACCOUNT SETTING on a SHARED test account (docs/OPEN.md Q200): the same
 * toggle class as above, pressed as poster / helper / incomplete. The account
 * is test-owned, which is exactly why the old gate let it through (/profile is
 * a SELF route) — but it is SHARED by every sweep and journey, so a flipped
 * setting changes what every other run renders.
 *
 * Proven from edge_logs 2026-09-23: the Accessibility tab's Senior mode switch
 * (role="switch", label "Senior mode") was pressed by shard 4 of
 * press-every-control as the customer AND the helper — bare
 * `PATCH /rest/v1/profiles?user_id=eq.<id>` (the toggle's own write, no
 * select) at 05:55:47Z/05:56:52Z (run 35822080143, later cancelled) and
 * 09:06:10Z/09:07:15Z (run 35837735324). The end-of-run "restore" is per
 * shard, from a snapshot taken while other shards were still flipping it, so
 * shard 2's 11:02Z restore wrote TRUE back: both accounts stayed in Senior
 * Mode and every audit screenshot after that rendered enlarged.
 *
 * A toggle inside a <form> is a draft field (nothing persists until the
 * submit, which is gated on its own), so it stays pressable. Anything else is
 * pressable only on the run's OWN fixture record (a test-owned, non-shared id
 * in the URL).
 */
export function isAccountSettingToggle({ persona, meta = {}, label = "" }) {
  if (persona === "admin") return false;
  if (meta.inForm) return false;
  return isStateToggle({ meta, label });
}
/** Routes whose subject is the signed-in account (a mutation there touches only the test account's own rows). */
export const SELF_ROUTE_RX = /^\/(profile|post-job|support|complete-profile|posts|payment-success|forgot-password|reset-password|signup|login)(\/|\?|$)/;

export const SKIP_DESTROY = "would destroy or lock the shared test account";
export const SKIP_SESSION_END = "ends the session this sharded run is driving (a sign-out revokes the other shards too)";
export const SKIP_STRIPE = "payment control — Stripe is not in TEST mode";
/**
 * The network backstop's reason: the press reached an edge function that
 * writes to Stripe while Stripe is not in TEST mode. The request is aborted
 * before it leaves the browser and the control is reported SKIPPED (never
 * PASS, never dropped), whatever its label said.
 */
export const SKIP_STRIPE_WRITE_BLOCKED = "writes to Stripe — Stripe is not in TEST mode (request aborted in the browser; control not counted as pressed)";
/**
 * The CAPTCHA backstop's reason (Q1374): the press made the app call a GoTrue
 * endpoint that Supabase Auth CAPTCHA guards (Q1314) with no Turnstile token.
 * The press build has no VITE_TURNSTILE_ENABLED and its 127.0.0.1 origin is not
 * a Turnstile widget hostname, so prod GoTrue refuses the call with a 400
 * whatever the app does (press runs 38042662790 and 38238345303: "Email me a
 * password reset link" -> 400 POST v1/recover, "The security check didn't
 * finish"). The request is aborted before it leaves the browser and the control
 * is reported SKIPPED, never PASS. That every auth call carries the token is
 * src/test/emailAuthCaptchaToken.test.ts; the live bundle ships the widget on.
 */
export const SKIP_CAPTCHA_GATED = "calls a CAPTCHA-guarded auth endpoint with no Turnstile token (this CI origin cannot get one; request aborted in the browser; control not counted as pressed)";
export const SKIP_ADMIN ="admin action without a seed test target";
export const SKIP_ACCOUNT_SETTING = "flips a setting on a SHARED test account (every other sweep renders with it)";
/**
 * The `incomplete` seed account (prod-seed.mjs OWNED.incomplete) is only useful
 * while it is INCOMPLETE: every /complete-profile journey signs in as it. Press
 * run 41817058240 (leg 1, shard 2, 2026-11-04 10:57:04Z) pressed its own Enter
 * App, which passed every ownership check (its own account, a self route) and
 * completed it, so keyboard-focus and trailing-icon-fields failed their
 * precheck in e2e-journeys 41934715217. No write is ever pressed as it.
 * Guard: src/test/pressNeverCompletesTheIncompleteSeed.test.ts.
 */
export const SKIP_INCOMPLETE_SEED = "writes as the incomplete seed account (every Complete Profile journey needs it to stay incomplete)";
export const SKIP_SHARED_SEED = "shared SEED fixture (test-owned, but other sweeps depend on it; the run's own fixture covers the action)";
export const SKIP_NOT_OWNED_URL = "not test-owned (mutating control; target is not a test-account record)";
export const SKIP_NOT_OWNED_ROW = "not test-owned (mutating control; no record id in the URL and the row names no test entity)";

/**
 * May this MUTATING control be pressed? Returns null (yes) or the documented
 * skip reason. Order matters: account destruction and Stripe mode are refused
 * before ownership is even considered; admin never gets the self-scoped rule.
 */
export async function mutationGate({ label, meta, chainOwned, persona, routeUrl, urlOwned, owners, stripeMode, note = () => {} }) {
  if (ACCOUNT_DESTROY_RX.test(label)) return SKIP_DESTROY;
  // Before ownership: a sign-out on a TEST-OWNED account is exactly the case
  // that broke run 35761400822. Being test-owned is what made it pressable.
  if (SESSION_END_RX.test(label)) return SKIP_SESSION_END;
  if (PAYMENT_RX.test(label)) {
    const m = await stripeMode();
    if (m.mode !== "test") { note(`Stripe mode ${m.mode} (${m.detail})`); return SKIP_STRIPE; }
  }
  if (persona === "incomplete") return SKIP_INCOMPLETE_SEED;
  const rowOwned = rowNamesTestOwner(meta.rowText, owners) || !!chainOwned;
  if (persona === "admin") return urlOwned.owned || rowOwned ? null : SKIP_ADMIN;
  if (isAccountSettingToggle({ persona, meta, label })) return urlOwned.owned && !urlOwned.shared ? null : SKIP_ACCOUNT_SETTING;
  if (urlOwned.shared) return SKIP_SHARED_SEED;
  if (urlOwned.owned) return null;
  if (isSharedSeed(meta.rowText || "")) return SKIP_SHARED_SEED;
  if (rowOwned) return null;
  if (urlOwned.id) return SKIP_NOT_OWNED_URL;
  if (SELF_ROUTE_RX.test(routeUrl)) return null;
  return SKIP_NOT_OWNED_ROW;
}

/** The SEED fixtures (scripts/audit/prod-seed.mjs) are test-owned but shared with every other sweep; this harness never mutates them. */
export function isSharedSeed(text) {
  return /(^|\s)SEED\b/.test(text);
}

/** Does a row/card/dialog's text name a test-owned entity? */
export function rowNamesTestOwner(text, owners) {
  if (!text) return false;
  return owners.names.some((n) => text.includes(n));
}

// ---------------------------------------------------------------------------
// Clean-up
// ---------------------------------------------------------------------------
/**
 * A row scripts/audit/prod-seed.mjs owns. Its sid() writes UUID VERSION 5; every
 * row a press can create takes its table's gen_random_uuid() default (version 4,
 * all ten CLEANUP_TABLES, checked live 2026-09-24). "Created since the run
 * started" is NOT "created by this run": prod-audit re-seeds before it audits,
 * and at 12:53:16Z on 2026-09-24 press run 35976390920's cleanup deleted the
 * poster's two seed Saved Helprs minutes after that re-seed, so shell-spacing
 * measured an empty tab. Cleanup never deletes a seed row.
 */
export const isSeedRowId = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-/i.test(String(id ?? ""));

/**
 * (table, owner column[, extra PostgREST filter]) a press can insert into as
 * the signed-in account; deleted by created_at ≥ run start, seed rows excepted.
 *
 * helper_availability is only its DATED rows here (self-blocked days, one
 * insert each). The WEEKLY grid (specific_date IS NULL) is not "rows a press
 * created": save_weekly_availability REPLACES the whole week, deleting the
 * seed rows and inserting seven new ones, so deleting "the new rows" left the
 * account with no week at all (docs/OPEN.md Q325, run 35905268411). The week
 * is snapshotted before the run and put back by restoreWeeklyAvailability.
 */
export const CLEANUP_TABLES = [
  ["applications", "helper_id"],
  ["saved_jobs", "user_id"],
  ["saved_searches", "user_id"],
  ["reports", "reporter_id"],
  ["user_blocks", "blocker_id"],
  ["reviews", "reviewer_id"],
  ["messages", "sender_id"],
  ["favorite_helpers", "customer_id"],
  ["pet_profiles", "owner_id"],
  ["helper_availability", "helper_id", "specific_date=not.is.null"],
];

/** Columns of a weekly-grid row that are the account's state (id kept so seed rows keep their v5 ids). */
const WEEK_COLS = ["id", "day_of_week", "is_available", "start_time", "end_time"];
const weekKey = (r) => `${r.day_of_week}|${r.is_available}|${r.start_time}|${r.end_time}`;

/** The account's weekly availability grid (specific_date IS NULL), or null when it cannot be read. */
export async function snapshotWeeklyAvailability(s) {
  try {
    const rows = await prodSelect(s, `helper_availability?select=${WEEK_COLS.join(",")}&helper_id=eq.${s.userId}&specific_date=is.null&order=day_of_week`);
    return rows.map((r) => Object.fromEntries(WEEK_COLS.map((c) => [c, r[c] ?? null])));
  } catch { return null; }
}

/**
 * The run-level snapshot every restore reads (docs/OPEN.md Q272): one per RUN,
 * taken before any shard presses anything, so no shard can snapshot another
 * shard's flipped value and write it back as "the original".
 */
export async function snapshotAccounts(sessions) {
  const profiles = {};
  const weeklyAvailability = {};
  for (const [persona, s] of Object.entries(sessions)) {
    profiles[persona] = await snapshotProfile(s);
    weeklyAvailability[persona] = await snapshotWeeklyAvailability(s);
  }
  return { takenAt: new Date().toISOString(), profiles, weeklyAvailability };
}

/**
 * WHO RESTORES (docs/OPEN.md Q272). Run 35837735324: four shards each took
 * their own "before" snapshot while other shards were already pressing, so
 * shard 2's end-of-run restore wrote a FLIPPED senior_mode back. A shard of a
 * sharded run therefore never restores; the run restores once, from the one
 * snapshot taken before any shard started (SNAPSHOT_IN). An unsharded run
 * (local, or SHARD=1/1) may snapshot and restore itself.
 */
export function restorePlan({ shard, snapshotIn }) {
  const total = shard ? Number(String(shard).split("/")[1]) : 1;
  const sharded = Number.isFinite(total) && total > 1;
  if (sharded && !snapshotIn) {
    return { error: `SHARD=${shard} without SNAPSHOT_IN: a shard may not snapshot or restore the shared accounts itself (Q272). Take one run-level snapshot first (SNAPSHOT_OUT=<file>).` };
  }
  if (sharded) return { source: "run", restoreAtEnd: false };
  return { source: snapshotIn ? "run" : "self", restoreAtEnd: true };
}

/** The snapshot a run's own end-of-run cleanup restores from, or null when it must restore nothing (a shard). */
export function restoreSource(plan, runSnapshot, selfSnapshot) {
  if (!plan?.restoreAtEnd) return null;
  return plan.source === "run" ? runSnapshot ?? null : selfSnapshot ?? null;
}

/**
 * Put the weekly grid back to `before` (docs/OPEN.md Q325). Same content →
 * nothing written. Otherwise the current week is deleted and the snapshot's
 * rows are re-inserted WITH their ids, so a seed row keeps its UUID v5 and
 * cleanup keeps recognising it (isSeedRowId). RLS: "Helpers can manage their
 * own availability" (ALL, auth.uid() = helper_id), verified live 2026-09-26.
 */
export async function restoreWeeklyAvailability(s, before) {
  if (!Array.isArray(before)) return { ok: true, note: "no snapshot of the week" };
  const now = await snapshotWeeklyAvailability(s);
  if (now === null) return { ok: false, note: "could not read the week to compare" };
  const sig = (rows) => rows.map(weekKey).sort().join(";");
  const ids = (rows) => rows.map((r) => r.id).sort().join(";");
  if (sig(now) === sig(before) && ids(now) === ids(before)) return { ok: true, note: "unchanged" };
  const d = await del(s, `helper_availability?helper_id=eq.${s.userId}&specific_date=is.null`);
  if (!d.ok) return { ok: false, note: `delete of the current week failed: HTTP ${d.status} ${d.body}` };
  if (before.length) {
    const rows = before.map((r) => ({ ...r, helper_id: s.userId, specific_date: null }));
    const r = await fetch(`${supabaseUrl()}/rest/v1/helper_availability?select=id`, { method: "POST", headers: headers(s, { Prefer: "return=representation" }), body: JSON.stringify(rows) });
    const back = r.ok ? await r.json().catch(() => []) : [];
    if (!r.ok || back.length !== before.length) return { ok: false, note: `re-insert of ${before.length} row(s) wrote ${back.length} (HTTP ${r.status})` };
  }
  return { ok: true, note: `restored ${before.length} row(s) (replaced ${d.removed})` };
}

/**
 * Profile columns the cleanup never writes back. Timestamps and server-managed
 * columns stay; so does the LEGAL RECORD of Terms acceptance.
 *
 * CONSENT IS NOT RUN STATE (Q?press-restores-consent, 2026-10-17). The
 * run-level snapshot is taken when a leg starts and written back when it ends,
 * so every acceptance recorded in between is undone. Measured: press run
 * 39014836855 leg 2 (snapshot 08:43:46Z) "restored terms_accepted_at" on
 * poster-e2e and seed-admin at 09:29:19Z, which put poster-e2e's acceptance
 * back to 2026-10-14 19:28:18Z after it was re-accepted at 09:14:09Z. A
 * snapshot taken inside a downgrade window would have written the OLD Terms
 * version back too: the same harm as the 09:13:20Z stale-checkout write.
 */
export const PROFILE_SKIP = new Set([
  "id", "user_id", "created_at", "updated_at", "last_seen_at", "last_active_at", "rating", "review_count", "jobs_completed", "is_seed",
  "terms_version_accepted", "terms_accepted_at", "accepted_terms_at",
]);

/** Pure: the columns to write back (snapshot value) — every changed column not in PROFILE_SKIP. */
export function profileRestorePatch(before, after) {
  const patch = {};
  for (const k of Object.keys(before ?? {})) if (!PROFILE_SKIP.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after?.[k])) patch[k] = before[k];
  return patch;
}

export async function snapshotProfile(s) {
  try { return (await prodSelect(s, `profiles?select=*&user_id=eq.${s.userId}`))[0] ?? null; } catch { return null; }
}

/**
 * `Prefer: return=representation` with no explicit `select=` is `RETURNING *`,
 * and `authenticated` has NO table-level SELECT on public.jobs — only 109 of
 * its 110 columns, with `offered_to_helper_id` withheld (20260915045110;
 * verified live 2026-09-19 with has_table_privilege + column_privileges). So
 * `*` raises 42501 and PostgREST answers 403 — the DELETE never runs.
 *
 * That is why every nightly press teardown logged
 *   `delete matched 0 rows (HTTP 403); poster_cancel_job HTTP 400`
 * and left its fixture jobs on prod (26 of them by 2026-09-19, one per shard
 * per night since the grant was revoked). createPressJob already works around
 * this for its INSERT; `del` never got the same treatment.
 *
 * Pinning `select=id` keeps the row count this function reports while asking
 * for only a column every role can read.
 */
async function del(s, pathAndQuery) {
  const withSelect = /[?&]select=/.test(pathAndQuery)
    ? pathAndQuery
    : `${pathAndQuery}${pathAndQuery.includes("?") ? "&" : "?"}select=id`;
  const r = await fetch(`${supabaseUrl()}/rest/v1/${withSelect}`, { method: "DELETE", headers: headers(s, { Prefer: "return=representation" }) });
  const body = await r.text();
  let n = null;
  try { const p = JSON.parse(body); if (Array.isArray(p)) n = p.length; } catch { /* non-array */ }
  return { ok: r.ok, status: r.status, removed: n ?? 0, body: body.slice(0, 160) };
}

/**
 * Unwind what this run's presses created. Per account, RLS-scoped. Returns a
 * log of what was removed and what could not be (residue), never throws.
 */
export async function cleanup({ sessions, since, profilesBefore, weeklyAvailabilityBefore }) {
  const log = [];
  const residue = [];
  const sinceIso = new Date(since).toISOString();
  for (const [persona, s] of Object.entries(sessions)) {
    // Jobs: the fixture rows this run made (marker) plus anything /post-job created.
    if (persona !== "admin") {
      let jobs = [];
      try {
        jobs = await prodSelect(s, `jobs?select=id,title,status,payment_status,stripe_session_id&customer_id=eq.${s.userId}&or=(title.like.*${encodeURIComponent(PRESS_MARKER)}*,created_at.gte.${encodeURIComponent(sinceIso)})&payment_status=not.in.(released,refunded)`);
      } catch (e) { residue.push(`${persona}: could not list jobs (${e.message})`); }
      for (const j of jobs) {
        const disposition = await unwindJob(s, j);
        (disposition.ok ? log : residue).push(`${persona} job ${j.id} "${j.title.slice(0, 40)}" [${j.status}/${j.payment_status}] → ${disposition.note}`);
      }
    }
    for (const [table, col, extra] of CLEANUP_TABLES) {
      // A message row is the only pointer to its attachment: remove the file
      // before the row (2026-09-14 storage audit). Never blocks the cleanup.
      if (table === "messages") {
        try {
          const rows = await prodSelect(s, `messages?select=attachment_url&sender_id=eq.${s.userId}&created_at=gte.${encodeURIComponent(sinceIso)}&attachment_url=not.is.null`);
          const rm = await removeMessageAttachmentsRest({ base: supabaseUrl(), headers: headers(s), attachmentUrls: rows.map((m) => m.attachment_url), source: "press cleanup" });
          if (rm.failures.length) residue.push(`${persona} message-attachments: ${rm.failures.join("; ")}`);
        } catch (e) { residue.push(`${persona} message-attachments: ${e.message}`); }
      }
      try {
        const since = await prodSelect(s, `${table}?select=id&${col}=eq.${s.userId}&created_at=gte.${encodeURIComponent(sinceIso)}${extra ? `&${extra}` : ""}`);
        const ids = since.map((row) => row.id).filter((id) => !isSeedRowId(id));
        if (since.length > ids.length) log.push(`${persona} ${table}: kept ${since.length - ids.length} seed row(s)`);
        if (!ids.length) continue;
        const r = await del(s, `${table}?id=in.(${ids.join(",")})&${col}=eq.${s.userId}${extra ? `&${extra}` : ""}`);
        if (!r.ok) residue.push(`${persona} ${table}: HTTP ${r.status} ${r.body}`);
        else if (r.removed) log.push(`${persona} ${table}: removed ${r.removed}`);
      } catch (e) { residue.push(`${persona} ${table}: ${e.message}`); }
    }
    // Profile: write back every column a press changed.
    const before = profilesBefore?.[persona];
    if (before) {
      const after = await snapshotProfile(s);
      if (after) {
        const patch = profileRestorePatch(before, after);
        if (Object.keys(patch).length) {
          const r = await fetch(`${supabaseUrl()}/rest/v1/profiles?user_id=eq.${s.userId}`, { method: "PATCH", headers: headers(s, { Prefer: "return=representation" }), body: JSON.stringify(patch) });
          const rows = r.ok ? await r.json().catch(() => []) : [];
          (r.ok && rows.length === 1 ? log : residue).push(`${persona} profile: restored ${Object.keys(patch).join(", ")}${r.ok && rows.length === 1 ? "" : ` FAILED (HTTP ${r.status}, ${rows.length} rows)`}`);
        }
      }
    }
    // Weekly availability grid: put back what the run-level snapshot saw (Q325).
    const week = weeklyAvailabilityBefore?.[persona];
    if (week !== undefined) {
      const w = await restoreWeeklyAvailability(s, week);
      if (!w.ok) residue.push(`${persona} weekly availability: ${w.note}`);
      else if (w.note !== "unchanged" && w.note !== "no snapshot of the week") log.push(`${persona} weekly availability: ${w.note}`);
    }
  }
  return { log, residue };
}

/**
 * Remove ONE fixture job this run created (createPressJob), by the same
 * dispositions as cleanup() uses, and nothing else: for a run whose only write
 * is that job (measure-loading-states.mjs), cleanup()'s "everything this
 * account made since the run began" is broader than what it made. Never
 * throws; a job it cannot remove is residue, and its PRESS_MARKER title keeps
 * it in reach of the marker-based sweepers.
 */
/**
 * THE INBOX FIXTURE (Q1427, lead decision 2026-10-07: "the measurement seeds
 * its own is_seed conversation on its fixture job and cleans up").
 *
 * /messages' placeholder is a list of conversation rows, and the measurement
 * compares it with whatever inbox the two shared test accounts happen to
 * have. When their last live thread went (archived 10-02, the rest deleted
 * with the 10-06 trace clean-up) the inbox measured as its empty state and
 * every run went red on data, not on code. So the run brings its own thread:
 * one message from the helper to the poster on the accepted is_seed job the
 * two accounts share (e2e/job-status-fixtures/accepted.spec.ts keeps it). An
 * ACCEPTED job, because the inbox opens on Active, which holds only threads on
 * running work (ConversationList.tsx LIVE_JOB_STATUSES); a thread on the run's
 * own open fixture job would sit under All and leave Active empty. Sent AS the
 * helper, through the same RLS and triggers a real message passes, and deleted
 * as its sender when the run ends.
 */
export const INBOX_FIXTURE_MARKER = "[loading-states inbox fixture]";

/**
 * The inbox fixture's own session, minted IN-PROCESS (lead, 2026-10-07): the
 * cached session file the sweep reuses is never read into these requests, and
 * the REST base and publishable key come from the environment or the
 * constants, so no file data reaches the fetches below (CodeQL
 * js/file-access-to-http on the first version of this fixture).
 */
const INBOX_REST = () => `${(process.env.PLAYWRIGHT_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, "")}/rest/v1`;
const inboxHeaders = (token, extra = {}) => ({
  apikey: process.env.PLAYWRIGHT_SUPABASE_ANON_KEY || PUBLIC_ANON_KEY,
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
  ...extra,
});

export async function seedInboxMessage(poster, helper, runId) {
  const jobs = await prodSelect(
    poster,
    `jobs?select=id&customer_id=eq.${poster.userId}&helper_id=eq.${helper.userId}&status=eq.accepted&is_seed=eq.true&order=created_at.desc&limit=1`,
  );
  if (!jobs.length) {
    return { id: null, token: null, note: "no accepted is_seed job between the two test accounts (e2e/job-status-fixtures/accepted.spec.ts keeps one); /messages measures whatever inbox they have" };
  }
  const email = process.env.PLAYWRIGHT_HELPER_EMAIL || "helpr-e2e-helper-0902@mailinator.com";
  let token;
  try {
    token = (await mintAdminSession({ email, serviceKey: resolveServiceKey() })).access_token;
  } catch (e) {
    return { id: null, token: null, note: `could not mint the helper's session: ${String(e.message).slice(0, 200)}` };
  }
  const res = await fetch(`${INBOX_REST()}/messages?select=id`, {
    method: "POST",
    headers: inboxHeaders(token, { Prefer: "return=representation" }),
    body: JSON.stringify({
      job_id: jobs[0].id,
      sender_id: helper.userId,
      receiver_id: poster.userId,
      content: `${INBOX_FIXTURE_MARKER} run ${runId}. Not a real message; removed when the run ends.`,
    }),
  });
  if (!res.ok) return { id: null, token, note: `insert refused: HTTP ${res.status} ${(await res.text()).slice(0, 200)}` };
  const [m] = await res.json();
  return { id: m?.id ?? null, token, note: `on job ${jobs[0].id}` };
}

export async function removeInboxMessage(token, helperId, id) {
  try {
    const res = await fetch(`${INBOX_REST()}/messages?id=eq.${id}&sender_id=eq.${helperId}&select=id`, {
      method: "DELETE",
      headers: inboxHeaders(token, { Prefer: "return=representation" }),
    });
    if (!res.ok) return { ok: false, note: `HTTP ${res.status} ${(await res.text()).slice(0, 200)}` };
    const rows = await res.json();
    // A null error is not a delete: zero rows back means nothing was removed.
    return rows.length === 1 ? { ok: true, note: "deleted" } : { ok: false, note: "0 rows deleted" };
  } catch (e) {
    return { ok: false, note: String(e.message).slice(0, 200) };
  }
}

export async function removeFixtureJob(poster, jobId) {
  try {
    const [j] = await prodSelect(poster, `jobs?select=id,title,status,payment_status,stripe_session_id&id=eq.${jobId}&customer_id=eq.${poster.userId}`);
    if (!j) return { ok: true, note: "already gone" };
    if (!String(j.title ?? "").includes(PRESS_MARKER)) return { ok: false, note: "not a fixture job (no marker); refusing to remove it" };
    return await unwindJob(poster, j);
  } catch (e) {
    return { ok: false, note: String(e.message).slice(0, 200) };
  }
}

/** Same dispositions as scripts/e2e/prod-lifecycle-sweeper.mjs, as the poster. */
async function unwindJob(s, j) {
  const base = supabaseUrl();
  if (j.payment_status === "escrow" || j.payment_status === "payout_pending") {
    const r = await fetch(`${base}/functions/v1/create-payment`, { method: "POST", headers: headers(s), body: JSON.stringify({ action: "cancel_escrow", jobId: j.id }) });
    const body = await r.text();
    // cancel_escrow refunds only an OPEN, unhired job (dispute-races branch).
    // A hired funded job is left to settle forward rather than cancelled:
    // poster_cancel_job on it would strike the test poster.
    if (r.status === 409 && /"useCancelJob":true/.test(body)) {
      return { ok: true, note: "cancel_escrow 409 (hired, funded) — left to settle forward, not cancelled" };
    }
    return { ok: r.ok, note: `cancel_escrow HTTP ${r.status}` };
  }
  if (j.status === "cancelled") {
    // TERMINAL. `cancelled` is never a SOURCE in enforce_job_status_transition's
    // allowed matrix (verified live with pg_get_functiondef, 2026-09-19), so the
    // walk-back below can only ever 400, and the DELETE policy requires
    // `status = 'open'`, so the poster can never remove it either. The old code
    // fired that doomed PATCH, swallowed the 400 with `.catch()` (fetch does not
    // reject on 4xx, so the catch caught nothing anyway) and then reported the
    // row as RESIDUE every night. It is unpaid, is_seed and already terminal:
    // there is nothing left to unwind, and scripts/e2e/prod-audit-sweeper.mjs
    // (service role, wired into this workflow's cleanup job) is what removes it.
    return { ok: true, note: "already cancelled (terminal, unpaid) — the service-role sweeper removes it" };
  }
  if (j.status !== "open") {
    // Walk it back to open (poster UPDATE policy has no status condition) so the DELETE policy applies.
    const p = await fetch(`${base}/rest/v1/jobs?id=eq.${j.id}`, { method: "PATCH", headers: headers(s), body: JSON.stringify({ status: "open", helper_id: null }) }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
    if (!p.ok) return { ok: false, note: `could not reopen ${j.status} for delete: HTTP ${p.status} ${(await p.text()).slice(0, 120)}` };
  }
  if (j.stripe_session_id && j.payment_status === "unpaid") {
    // Minted a Checkout Session, never paid: the DELETE policy refuses it; cancel through the product's own RPC.
    const r = await fetch(`${base}/rest/v1/rpc/poster_cancel_job`, { method: "POST", headers: headers(s), body: JSON.stringify({ p_job_id: j.id, p_reason: "press-every-control teardown" }) });
    return { ok: r.ok, note: `poster_cancel_job HTTP ${r.status} (had a Checkout Session)` };
  }
  // Files first: storage RLS needs the job row, and after the delete nothing
  // names them (2026-09-14 storage audit). Never blocks the delete.
  await removeJobMediaRest({ base, headers: headers(s), jobs: [{ id: j.id, customer_id: s.userId }], source: "press cleanup" });
  const r = await del(s, `jobs?id=eq.${j.id}`);
  if (r.ok && r.removed === 1) return { ok: true, note: "deleted" };
  const c = await fetch(`${base}/rest/v1/rpc/poster_cancel_job`, { method: "POST", headers: headers(s), body: JSON.stringify({ p_job_id: j.id, p_reason: "press-every-control teardown" }) });
  return { ok: c.ok, note: `delete matched ${r.removed} rows (HTTP ${r.status}); poster_cancel_job HTTP ${c.status}` };
}

/**
 * Edge functions whose source calls a Stripe write (create / update / del /
 * cancel / capture / confirm / login link / external-account delete / pay /
 * finalizeInvoice). Derived two-way from supabase/functions by
 * src/test/pressNeverWritesToLiveStripe.test.ts: a new Stripe-writing
 * function fails that test until it is listed here or in STRIPE_WRITE_EXEMPT.
 * Server-only ones (crons, the webhook) are listed too so the list is exactly
 * the derived set; the browser never calls them, so listing them costs nothing.
 */
export const STRIPE_WRITE_FUNCTIONS = new Set([
  "admin-delete-user", // purgeAccount → subscriptions.cancel
  "auto-tip-charge",
  "cleanup-abandoned-accounts", // purgeAccount
  "cash-out-credits",
  "send-to-bank",
  "charge-recurring-visits",
  "card-hold-sweep", // Q2399 cron: places, captures, renews and cancels card holds (_shared/cardHold.ts)
  "create-bgc-payment",
  "create-boost-payment",
  "declutter-card", // Checkout (setup) + customers.create
  "wallet-cards", // Checkout (setup), customers.update, paymentMethods.detach
  "declutter-checkout", // Checkout sessions create / expire
  "declutter-money", // cron: refunds.create + transfers.create (Declutter slice 4)
  "shop-checkout", // Shops M1: Checkout sessions create / expire, holds captured / cancelled
  "create-gift-card-checkout",
  "create-payment",
  "create-pro-checkout",
  "delete-own-account", // purgeAccount → subscriptions.cancel
  "execute-dispute-split",
  "instant-payout",
  "pro-customer-portal",
  "payout-hold-stripe-sync", // Q1221: accounts.update payout schedule (manual while held, restored after)
  "process-scheduled-payouts",
  "release-payout",
  "stripe-connect",
  "stripe-idv-start",
  "stripe-webhook",
  "void-cancelled-payments",
]);

/** Stripe-writing functions the press may still reach on live, and why. */
// @two-way src/test/pressNeverWritesToLiveStripe.test.ts:expect([...blocked, ...exempt].sort()).toEqual(derived)
export const STRIPE_WRITE_EXEMPT = {
  "calculate-tax": "stateless tax quote (stripe.tax.calculations.create: no account, customer or charge is created); fires on page load, so blocking it would fail unrelated presses",
  "export-my-data": "imports only listAllObjects (a storage read) from _shared/accountPurge.ts, never purgeAccount",
};

/** stripe-connect actions that only READ from Stripe. Every other action writes. */
export const STRIPE_CONNECT_READ_ACTIONS = new Set(["status", "list_payout_methods"]);

/**
 * Does this browser request make the app write to Stripe? `url` is the full
 * request URL, `body` its POST data (string or null). An unparseable body or
 * an unknown stripe-connect action counts as a write (fail closed).
 */
export function isStripeWriteRequest(url, body) {
  const m = /\/functions\/v1\/([a-z0-9-]+)/.exec(String(url ?? ""));
  if (!m || !STRIPE_WRITE_FUNCTIONS.has(m[1])) return false;
  if (m[1] !== "stripe-connect") return true;
  let action = null;
  try { action = JSON.parse(body ?? "{}")?.action ?? null; } catch { action = null; }
  return !STRIPE_CONNECT_READ_ACTIONS.has(action);
}

/**
 * GoTrue endpoints Supabase Auth CAPTCHA guards (Q1314): sign-up, the password
 * grant, OTP / magic link, resend, and the password-reset email (/recover).
 * A refresh-token grant and every read are not guarded.
 */
export const CAPTCHA_GATED_AUTH_PATHS = new Set(["signup", "recover", "otp", "magiclink", "resend"]);

/**
 * Does this browser request reach a CAPTCHA-guarded GoTrue endpoint WITHOUT a
 * Turnstile token (`gotrue_meta_security.captcha_token`)? Such a request is
 * refused by prod GoTrue no matter what the app did. A request that carries a
 * token is let through (a build that can get one is pressed for real). An
 * unparseable body counts as tokenless (fail closed: it is refused anyway).
 */
export function isCaptchaGatedAuthRequest(url, method, body) {
  if (String(method ?? "").toUpperCase() !== "POST") return false;
  let u;
  try { u = new URL(String(url ?? "")); } catch { return false; }
  const m = /\/auth\/v1\/([a-z]+)$/.exec(u.pathname);
  if (!m) return false;
  const gated = CAPTCHA_GATED_AUTH_PATHS.has(m[1]) || (m[1] === "token" && u.searchParams.get("grant_type") === "password");
  if (!gated) return false;
  let token = null;
  try { token = JSON.parse(body ?? "{}")?.gotrue_meta_security?.captcha_token ?? null; } catch { token = null; }
  return !(typeof token === "string" && token.length > 0);
}

/**
 * THE NETWORK IS THE GATE'S GUARANTEE (lead, 2026-10-17). Words and markers
 * decide which presses are gated; they are a guess about what a control does.
 * The request is the fact. While a press the gate did NOT class as mutating is
 * in flight, every request on this surface that writes is aborted in the
 * browser before it leaves, and recorded against the control as a GATE MISS
 * (press-every-control.mjs fails the run naming each one). /auth/v1 is on
 * the surface too (lead, 2026-10-17, ready/sec-c-1017-22): a password, email
 * or phone change, any other user update, a sign-out of any scope, an MFA
 * factor enrolled, verified or removed, an identity linked or unlinked, a
 * sign-in or sign-up, an OTP / reset / resend email. See PRESS_AUTH_ALLOWED
 * for the one auth call that passes.
 */
export const PRESS_WRITE_SURFACE_RX = /\/(rest|functions|storage|auth)\/v1\//;

/**
 * The ONLY GoTrue write a page may make while the gate is armed: the token
 * refresh supabase-js runs on its own timer (a 401 there would read as a dead
 * session, not as anything a control did). The harness's own sign-in is NOT a
 * browser request: prodSession (above) mints in Node with the service-role
 * generate_link -> POST /auth/v1/verify (scripts/lib/adminSession.mjs) and
 * injects the session into localStorage, so no page route has to let a
 * sign-in through, and a /verify or password grant sent BY THE PAGE is a write.
 * Keys are "METHOD /path?grant_type=..."; each value says why.
 */
// @two-way src/test/pressNetworkGateAbortsUngatedAuthWrites.test.ts:auth-js no longer sends it, remove it from PRESS_AUTH_ALLOWED
export const PRESS_AUTH_ALLOWED = {
  "POST /auth/v1/token?grant_type=refresh_token": "supabase-js autoRefreshToken: renews the session the harness injected; changes nothing the test account owns",
};

/**
 * GoTrue GETs that are writes: each sends mail or binds something to the
 * signed-in test account, so a GET here is not a read. Every other /auth/v1
 * GET (the user, settings, factors list, identities) reads.
 */
export const PRESS_AUTH_GET_WRITES = {
  "/auth/v1/reauthenticate": "mails the account a reauthentication nonce (supabase.auth.reauthenticate)",
  "/auth/v1/user/identities/authorize": "starts binding an outside identity to the signed-in test account (supabase.auth.linkIdentity)",
};

/** Is this /auth/v1 request the allowed token refresh? */
function isAllowedAuthRequest(method, u) {
  const grant = u.searchParams.get("grant_type");
  return Object.hasOwn(PRESS_AUTH_ALLOWED, `${method} ${u.pathname}${grant ? `?grant_type=${grant}` : ""}`);
}

/**
 * Edge functions that only READ, called with POST because that is what
 * supabase.functions.invoke sends. Every other function counts as a write
 * (fail closed). Each entry says why.
 */
export const PRESS_READ_FUNCTIONS = {
  "calculate-tax": "stateless tax quote, no account, customer or charge (STRIPE_WRITE_EXEMPT); fires on page load",
  // 39376366289 "Go to Earnings": accounts.retrieve, balance.retrieve and
  // payouts.list on the member's own account, and nothing else (no DB write).
  "stripe-payouts": "reads the member's payout account, balance and last 20 payouts; writes nothing",
};

/**
 * Writes that are a SIDE EFFECT of looking, not of a control: still aborted (a
 * test account must not inflate a real member's view count or file the run's
 * own console noise), noted on the row, but not a gate miss. Exact paths,
 * each with its reason; pg_get_functiondef read on prod 2026-10-17.
 */
export const PRESS_SIDE_EFFECT_WRITES = {
  "/rest/v1/error_logs": "the app's own error reporter (src/lib/errorLogger.ts); the sweep reads console errors itself",
  "/rest/v1/rpc/record_job_view": "INSERT job_views ON CONFLICT DO NOTHING when a job's detail opens",
  // 39376366289: "Log In", "Create an Account", "Continue" each logged a
  // funnel event (src/lib/analytics) as a side effect of navigating.
  "/rest/v1/analytics_events": "the app's own funnel event on a navigation tap (src/lib/analytics); never the press's purpose",
  "/rest/v1/rpc/record_profile_view": "INSERT profile_views (hourly bucket) when a profile opens",
  "/functions/v1/check-pro-subscription":
    "the Home dashboard's background Pro-tier revalidation (src/hooks/useDashboardData.ts): it writes profiles only when Stripe's subscription state differs from the column; press-every-control 39225521269 leg 1 aborted it on 4 presses that landed on /home",
  // press-every-control 41817058240 leg 1: the incomplete persona's /home load minted its own referral code
  // (src/hooks/useReferralData.ts inserts one when the viewer has none). Aborted every run, so it never sticks and
  // every run re-tried it on landing.
  "/rest/v1/referral_codes": "the viewer's own referral code, minted on first look when it has none (src/hooks/useReferralData.ts); no control's purpose",
  // press-every-control 41817058240 (Q946, lead 11-04): 16 GATE MISSes on /post-job (every category tile, both
  // personas) and Saved Helprs' "Offer a job". Post a job keeps the member's own unfinished draft on their account
  // as the form changes (src/lib/jobPostDraftAccount.ts saveDraftToAccount, one private row per member); picking a
  // tile is a form change, and the draft is nobody else's and posts nothing.
  "/rest/v1/rpc/save_my_job_post_draft": "the member's own unfinished Post a job draft, kept as the form changes (src/lib/jobPostDraftAccount.ts); posts nothing",
  // press-every-control 43855620891 (11-16): 212 presses on /declutter item cards and 19 /messages Declutter
  // threads failed as GATE MISSes on writes that only LOOKING makes. Live bodies (pg_get_functiondef, prod
  // 2026-11-17): declutter_record_item_view and declutter_funnel_event RETURN at once for a test member
  // (is_test_member) and otherwise insert one view / one funnel row, like record_job_view and analytics_events;
  // sponsor_log_visit returns for a test member too; declutter_mark_talk_read stamps only the CALLER's own
  // buyer_read_at / seller_read_at on a talk they are a party to, like opening a job thread. Still aborted.
  "/rest/v1/rpc/declutter_record_item_view": "INSERT declutter_item_views ON CONFLICT DO NOTHING when an item opens; returns at once for a test member",
  "/rest/v1/rpc/declutter_funnel_event": "the Declutter funnel's item_view step when an item opens; returns at once for a test member",
  "/rest/v1/rpc/declutter_mark_talk_read": "stamps the caller's own read time on a Declutter talk they open (buyer_read_at / seller_read_at)",
  "/rest/v1/rpc/sponsor_log_visit": "the 25 Days sponsor page's visit count on landing; returns at once for a test member",
};

/**
 * VOLATILE RPCs that write only in a state no account is in, so they pass like a read. Aborting one is not
 * harmless: the screen shows the call's error, and the press fails on the error copy.
 *
 * rpc_ensure_my_handle: press-every-control 41817058240 counted 6 GATE MISSes on it, and it was then aborted as a
 * side effect. Run 42362289081 (11-07) then failed 7 presses on the error that abort put up: Settings' "Your profile
 * link" x5 and /user/<own id>'s "Share your page link" x2 ("We couldn't load your profile link."). The live body
 * (pg_get_functiondef, prod 2026-11-07) returns profiles.handle at once when it is set, and updates only when it is
 * NULL. Every member gets a handle at sign-up (20261104142602). Read-only SQL on prod 2026-11-07: 0 of 347 profiles
 * have a NULL handle, the seed accounts included. Even then, the one write would be the test account's own handle.
 */
export const PRESS_PASS_THROUGH_RPCS = {
  "/rest/v1/rpc/rpc_ensure_my_handle": "returns the member's handle; writes only when it is NULL (0 of 347 profiles on prod, 2026-11-07); src/lib/profileLink/api.ts",
  // press-every-control 43007456468 (11-11) and 43584967592 (11-14): /profile's Shops "Orders" / "My shop" tiles
  // open /shops, which lists the member's custom-order asks; that read first marks the caller's own quotes past their
  // 7 days as expired (20261106202917). Read-only SQL on prod 2026-11-14: shop_custom_requests holds 0 rows, so the
  // UPDATE matches nothing; and a lapsed quote it did match would be the test account's own. 20261115181026 (11-15)
  // makes it STABLE and write-free, but declaredReadRpcs needs EVERY CREATE to say STABLE and 20261106202917's does
  // not, so it stays on this list.
  "/rest/v1/rpc/shops_my_custom_requests": "lists the member's custom-order asks; STABLE and write-free since 20261115181026 (the older CREATE was VOLATILE; 0 rows in shop_custom_requests on prod, 2026-11-14)",
};

/**
 * Side effects told apart by their BODY, because the path alone also carries real writes: each entry is the path,
 * the method, and the exact set of body keys. (The first entry, firstRunGate's PATCH of
 * profiles.onboarding_tour_completed_at, press-every-control 41817058240, went with the first run itself on
 * 2026-11-24: the app no longer sends it, so such a PATCH is a write again.)
 */
export const PRESS_SIDE_EFFECT_BODY_WRITES = [
  // press-every-control 41817058240 (Q946, 3 MISSes on /profile?tab=saved_searches): opening a saved search stamps
  // when its results were last seen, so "N new" starts again (src/lib/savedSearches.ts markSeen). Turning its alerts
  // on or off (notify_enabled / notify_email) is a different body and stays a write.
  {
    method: "PATCH",
    path: "/rest/v1/saved_searches",
    keys: ["last_seen_at"],
    why: "opening a saved search stamps last_seen_at so its \"N new\" count restarts (src/lib/savedSearches.ts markSeen)",
  },
  // press-every-control 51303077494 (4 MISSes on /messages): opening a conversation marks its messages, and the bell
  // rows about them, read, exactly as opening a Declutter talk does (declutter_mark_talk_read above). The bell's own
  // rows send the same body with no type filter: those stay a gated write (isNotificationOpen).
  {
    method: "PATCH",
    path: "/rest/v1/messages",
    keys: ["read"],
    why: "opening a conversation marks the messages in it read; its purpose is to open the conversation",
  },
  {
    method: "PATCH",
    path: "/rest/v1/notifications",
    keys: ["read"],
    query: { type: "eq.message" },
    why: "opening a conversation marks the message notices about it read; the bell's own rows carry no type and stay writes",
  },
];

/**
 * What the app says when the harness aborts one of its side effects. Home's Recent messages rows (run 52734602164, Helpr
 * and customer) open a conversation; the harness aborts the PATCH that marks it read, and useMessagesData.ts logs
 * exactly that. The line is the harness's doing only when THIS press had THAT request aborted and the failure is a
 * request that never left ("Failed to fetch"): a real refusal (403, a constraint) or the line on its own still fails.
 */
export const PRESS_SIDE_EFFECT_ECHOES = [
  { request: "PATCH /rest/v1/messages", console: /^\[Messages\] mark-as-read failed: .*TypeError: Failed to fetch/ },
];
export function isAbortedSideEffectEcho({ text, aborted }) {
  return PRESS_SIDE_EFFECT_ECHOES.some((e) => (aborted ?? []).includes(e.request) && e.console.test(String(text ?? "")));
}

/** True when the body is a JSON object whose keys are exactly `keys`. */
function bodyHasExactlyKeys(body, keys) {
  let parsed;
  try { parsed = JSON.parse(String(body ?? "")); } catch { return false; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const got = Object.keys(parsed).sort();
  const want = [...keys].sort();
  return got.length === want.length && got.every((k, i) => k === want[i]);
}

/** A storage LIST is a POST that reads (`/object/list/<bucket>`). */
const isStorageListPath = (pathname) => /^\/storage\/v1\/object\/list\//.test(pathname);

/**
 * "read" | "side-effect" | "write" for one browser request. On /auth/v1
 * every POST / PUT / PATCH / DELETE writes bar PRESS_AUTH_ALLOWED, and a GET
 * writes only when PRESS_AUTH_GET_WRITES names it. Elsewhere GET / HEAD /
 * OPTIONS and anything off PRESS_WRITE_SURFACE_RX read; a read-named RPC
 * (e2e/readRpc.ts, held to pg_proc.provolatile by its own test), an RPC every
 * migration declares STABLE / IMMUTABLE (declaredReadRpcs.mjs), a storage
 * sign or list, a stripe-connect read action and PRESS_READ_FUNCTIONS read;
 * PRESS_PASS_THROUGH_RPCS read; PRESS_SIDE_EFFECT_WRITES are side effects; every other POST / PATCH / PUT /
 * DELETE writes. An unparseable URL writes (fail closed).
 */
export function pressWriteKind({ method, url, body = null }) {
  const m = String(method ?? "GET").toUpperCase();
  const safeMethod = m === "GET" || m === "HEAD" || m === "OPTIONS";
  let u;
  try { u = new URL(String(url)); } catch { return safeMethod ? "read" : "write"; }
  const pathname = u.pathname;
  if (pathname.startsWith("/auth/v1/")) {
    if (safeMethod) return Object.hasOwn(PRESS_AUTH_GET_WRITES, pathname) ? "write" : "read";
    return isAllowedAuthRequest(m, u) ? "read" : "write";
  }
  if (safeMethod) return "read";
  if (!PRESS_WRITE_SURFACE_RX.test(pathname)) return "read";
  if (Object.hasOwn(PRESS_PASS_THROUGH_RPCS, pathname)) return "read";
  if (Object.hasOwn(PRESS_SIDE_EFFECT_WRITES, pathname)) return "side-effect";
  if (PRESS_SIDE_EFFECT_BODY_WRITES.some((e) => e.method === m && e.path === pathname && bodyHasExactlyKeys(body, e.keys) &&
    Object.entries(e.query ?? {}).every(([k, v]) => u.searchParams.get(k) === v))) return "side-effect";
  if (isReadRpcPath(pathname) || isDeclaredReadRpcPath(pathname) || isStorageSignPath(pathname) || isStorageListPath(pathname)) return "read";
  const fn = /^\/functions\/v1\/([a-z0-9-]+)/.exec(pathname)?.[1];
  if (fn === "stripe-connect" && !isStripeWriteRequest(url, body)) return "read";
  if (fn && Object.hasOwn(PRESS_READ_FUNCTIONS, fn)) return "read";
  return "write";
}

/**
 * Q1837: the loading-state catalog's Declutter item. /declutter/item/test is not
 * an item id, so that route paints "This item isn't available." at once and the
 * real item skeleton (DeclutterItemSkeleton) was never measured. The run makes
 * ONE draft listing as the helper test account (is_seed: the seller is a test
 * account, declutter_items_seed_from_seller) with one 1x1 photo, so the page
 * goes skeleton -> gallery + details exactly as a real item does. A DRAFT is
 * only the seller's to read (row security), so no member or guest ever sees it,
 * and it needs no review and no pickup time. Removed by
 * removeLoadingDeclutterItem: declutter_withdraw_item DELETES a draft (photos
 * rows cascade) and returns the photo paths, then the seller deletes the
 * now-unattached objects, counted from the response.
 *
 * Its OWN session, minted IN-PROCESS like the inbox fixture's (CodeQL
 * js/file-access-to-http, lander 59 on PR #4080): the cached session file is
 * never read into these requests, the user id comes from the minted session,
 * and the base URL and publishable key come from the environment or the
 * constants only (INBOX_REST / inboxHeaders).
 */
const LOADING_PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const LOADING_BASE = () => (process.env.PLAYWRIGHT_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, "");

async function sellerRpc(token, name, args) {
  const r = await fetch(`${INBOX_REST()}/rpc/${name}`, { method: "POST", headers: inboxHeaders(token), body: JSON.stringify(args) });
  const body = await r.text();
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status} ${body.slice(0, 200)}`);
  return body ? JSON.parse(body) : null;
}

async function sellerSelect(token, pathAndQuery) {
  const r = await fetch(`${INBOX_REST()}/${pathAndQuery}`, { headers: inboxHeaders(token) });
  if (!r.ok) throw new Error(`select ${pathAndQuery.split("?")[0]}: HTTP ${r.status}`);
  return r.json();
}

/** Mint the helper's session in-process (never the cached file); null when no service key or the mint fails. */
export async function mintLoadingSeller() {
  const email = process.env.PLAYWRIGHT_HELPER_EMAIL || "helpr-e2e-helper-0902@mailinator.com";
  try {
    const session = await mintAdminSession({ email, serviceKey: resolveServiceKey() });
    return { token: session.access_token, userId: session.user.id, note: "minted" };
  } catch (e) {
    return { token: null, userId: null, note: `could not mint the helper's session: ${String(e.message).slice(0, 200)}` };
  }
}

export async function createLoadingDeclutterItem(seller, runId) {
  const { token, userId } = seller;
  const id = await sellerRpc(token, "declutter_create_item", {
    p_title: `${PRESS_MARKER} loading ${runTag(String(runId))}`.slice(0, 80),
    p_description: `Automated loading-states fixture (run ${runId}). A draft only its test-account seller can open; removed when the run ends.`,
    p_category: "furniture",
    p_condition_stars: 4,
    p_delivery_size: "small",
    p_price_cents: 4000,
    p_floor_price_cents: 2000,
    p_area_label: "Downtown, Baton Rouge",
    p_pickup_address: "900 North 3rd Street, Baton Rouge, LA 70802",
    p_pickup_lat: 30.4571,
    p_pickup_lng: -91.1874,
  });
  if (typeof id !== "string") throw new Error("declutter_create_item returned no id");
  const path = `${userId}/declutter/${id}/loading0.png`;
  try {
    const up = await fetch(`${LOADING_BASE()}/functions/v1/photo-upload/job-photos/${path}`, {
      method: "POST",
      headers: inboxHeaders(token, { "Content-Type": "image/png", "x-upsert": "false", "cache-control": "max-age=3600" }),
      body: LOADING_PIXEL,
    });
    if (!up.ok) throw new Error(`photo upload: HTTP ${up.status} ${(await up.text()).slice(0, 200)}`);
    await sellerRpc(token, "declutter_add_item_photo", { p_item_id: id, p_storage_path: path });
  } catch (e) {
    // The draft exists; hand back its id so the caller's finally removes it.
    return { id, note: `draft made, photo not attached: ${String(e.message).slice(0, 200)}` };
  }
  return { id, note: "draft with one photo" };
}

export async function removeLoadingDeclutterItem(seller, id) {
  const { token, userId } = seller;
  try {
    const [row] = await sellerSelect(token, `declutter_items?select=id,title,status&id=eq.${id}&seller_id=eq.${userId}`);
    if (!row) return { ok: true, note: "already gone" };
    if (!String(row.title ?? "").includes(PRESS_MARKER)) return { ok: false, note: "not a fixture item (no marker); refusing to remove it" };
    if (row.status !== "draft") return { ok: false, note: `status ${row.status}, not draft; left for the service-role sweeper` };
    const paths = (await sellerRpc(token, "declutter_withdraw_item", { p_item_id: id })) ?? [];
    const [still] = await sellerSelect(token, `declutter_items?select=id&id=eq.${id}`);
    if (still) return { ok: false, note: "withdraw answered but the draft row is still there" };
    if (!paths.length) return { ok: true, note: "draft deleted (no photos)" };
    // The bucket is spelled out so avatarRowObjectAgreement can see this delete never touches avatars.
    const r = await fetch(`${LOADING_BASE()}/storage/v1/object/job-photos`, { method: "DELETE", headers: inboxHeaders(token), body: JSON.stringify({ prefixes: paths }) });
    const gone = r.ok ? ((await r.json().catch(() => [])) ?? []).length : 0;
    return { ok: r.ok && gone === paths.length, note: `draft deleted; photos ${gone} of ${paths.length} removed${r.ok ? "" : ` (HTTP ${r.status})`}` };
  } catch (e) {
    return { ok: false, note: String(e.message).slice(0, 200) };
  }
}

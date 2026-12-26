/**
 * THE ONE WAY a test harness signs a test account in: a session minted with
 * the service role, never an anon password grant (docs/OPEN.md Q1314).
 *
 * WHY. Supabase Auth CAPTCHA (Cloudflare Turnstile) is about to be switched
 * on. From then on GoTrue refuses every anon `POST /auth/v1/token?grant_type=
 * password` that carries no captcha token, and a harness has no widget to get
 * one from. Every CI journey, sweeper and probe signed in exactly that way
 * (e2e/journeys/fixtures.ts, prod-lifecycle, gift-card, privacy, throwaway,
 * pressProdSafety, mint-poster-token.sh): the switch would have turned all of
 * them red at once. src/test/noAnonPasswordGrants.test.ts keeps it that way.
 *
 * HOW (read from supabase/auth's source, internal/api/api.go + mail.go +
 * verify.go, 2026-10-06; it cannot be watched live until CAPTCHA is on):
 *   1. `POST /auth/v1/admin/generate_link` with the service-role key. An admin
 *      route: requireAdminCredentials, no verifyCaptcha middleware, and no
 *      email is sent.
 *   2. `POST /auth/v1/verify {type, token_hash}`. The verify route carries the
 *      Verify rate limiter and NO verifyCaptcha middleware (only /signup,
 *      /recover, /resend, /magiclink, /otp, /token and SSO do). It answers with
 *      the same token JSON a password grant does: access_token, refresh_token,
 *      expires_at, user.
 * The link type is `recovery`, not `magiclink`, on purpose: for an address
 * with no account, generate_link `magiclink` SIGNS ONE UP (mail.go turns it
 * into a signup), so a mistyped secret would create a stray prod user;
 * `recovery` answers 404 instead. For an existing user the two are the same
 * code path (both write recovery_token; verify handles both in recoverVerify).
 *
 * ONE MINT PER ACCOUNT AT A TIME (2026-10-11). GoTrue keeps ONE recovery token
 * per user: a second generate_link for the same address replaces the first
 * one's token, and the first /verify then answers 403 otp_expired "Email link
 * is invalid or has expired". Playwright runs two workers (playwright.config.ts,
 * CI), and e2e/auth.spec.ts's two sign-in tests mint the same account at the
 * same moment: one lost its token in every nightly e2e-real-backend run from
 * 10-09 to 10-11 (runs 37918720667, 38066858570, 38157783259 x2), its retry
 * signed in again, and the job failed "signIns 5 is over its budget 4". So the
 * generate_link -> verify pair runs under a per-account lock FILE (workers are
 * separate processes; an in-memory mutex would not reach them).
 * Guard: src/test/adminSessionMintLock.test.ts.
 *
 * TRANSPORT. Both requests always leave through node's fetch, never through a
 * Playwright APIRequestContext. Until 2026-12-25 the /verify went through the
 * spec's context so the request meter could count it, and Playwright's trace
 * kept its answer: an admin's access and refresh token, in an artifact of this
 * PUBLIC repo (SEC-02). Playwright callers pass `onVerify: countSignIn(api)`
 * instead, which tells the meter a sign-in was sent and nothing else.
 * Guard: src/test/testSessionsAreSignedOut.test.ts.
 *
 * SIGNED OUT AFTER THE RUN. Every session minted here is recorded and ended
 * when the run ends: scripts/lib/mintedSessions.mjs.
 *
 * Plain JS on purpose: node scripts, a bash script (via the CLI below) and the
 * Playwright TS pipeline all import it. Types: ./adminSession.d.mts.
 */
import { closeSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { supabaseBase } from "./apiBase.mjs";
import { endSession, mintedSessionsDir, recordMintedSession } from "./mintedSessions.mjs";

/** The project's public (publishable) key: what a real client presents to /verify. */
export const PUBLIC_ANON_KEY = "sb_publishable_iYs06Xj5G6Q_ezqzrSncTw_J1EiENRP";
export const DEFAULT_SUPABASE_URL = "https://fncmgoasalhdgfwzhsqa.supabase.co";

/**
 * The service-role key: SUPABASE_SERVICE_ROLE_KEY from the environment (most
 * CI jobs export it after their build), else from the gitignored `.env` in
 * `cwd` (local runs, and the CI jobs that write one: privacy-journey,
 * prod-audit, press-every-control). null when neither has it.
 */
export function resolveServiceKey({ env = process.env, cwd = process.cwd() } = {}) {
  if (env.SUPABASE_SERVICE_ROLE_KEY) return env.SUPABASE_SERVICE_ROLE_KEY;
  let text;
  try {
    text = readFileSync(join(cwd, ".env"), "utf8");
  } catch {
    // No .env here (the normal CI case when the key is not exported): no key.
    return null;
  }
  const m = /^SUPABASE_SERVICE_ROLE_KEY=(.*)$/m.exec(text);
  const key = m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
  return key || null;
}

/**
 * WHO MAY BE MINTED (Q1422, lh-authz-rls review 2026-10-06, finding
 * lh-authz-rls@6f19180fc#2). This mint needs no password, only the
 * service-role key, so it must not sign in whatever address a caller names: had
 * a CI secret (PLAYWRIGHT_ADMIN_EMAIL) ever named the owner's real account,
 * automation would have signed in as the owner. Allowed: the six shared test
 * accounts (scripts/test-signin-link.mjs ACCOUNTS; src/test/mintOnlyTestAccounts
 * .test.ts keeps the two lists equal) and any @mailinator.com fixture inbox
 * (the throwaway journey and the privacy specs create them and mark them
 * is_seed themselves; until 20261025161836 a trigger also did, for any
 * sign-up). Measured before enforcing (2026-10-12, prod
 * auth.sessions over 5 days): every automated session was on one of these.
 *
 * A MAILINATOR ADDRESS IS NOT ENOUGH (Q2398, finding lh-authz-rls@2f4bc154e0#3).
 * Since 20261025161836 dropped the trigger that marked every mailinator
 * sign-up is_seed, a real stranger can sign up with a Mailinator inbox. So a
 * mailinator address that is not one of the shared accounts is minted only when
 * its profile is is_seed or it has a public.test_accounts row (mintEligibility,
 * read with the service role BEFORE generate_link), and the minted session
 * must be for that same user. Measured 2026-10-30 (prod, read-only): 63
 * mailinator auth users, every one with a profile whose email matches.
 */
export const SHARED_TEST_EMAILS = Object.freeze([
  "helpr-audit-web-0824@mailinator.com",
  "eli.test.helper@louisianahelpr.com",
  "helpr-e2e-poster-0902@mailinator.com",
  "helpr-e2e-helper-0902@mailinator.com",
  "helpr-seed-incomplete-0912@mailinator.com",
  "helpr-seed-admin-0912@louisianahelpr.com",
]);
const FIXTURE_INBOX = /^[a-z0-9._+-]+@mailinator\.com$/;

/** null when `email` may be minted, else the refusal sentence. */
export function mintRefusal(email) {
  const e = String(email ?? "").trim().toLowerCase();
  if (SHARED_TEST_EMAILS.includes(e) || FIXTURE_INBOX.test(e)) return null;
  return (
    `mintAdminSession: refusing to mint a session for "${email}": only the shared test accounts ` +
    `(scripts/test-signin-link.mjs ACCOUNTS) and @mailinator.com fixture inboxes may be signed in this way (Q1422).`
  );
}

/**
 * Throws unless `email` names a test account (Q2398). The shared accounts are
 * fixed; any other (mailinator) address must have exactly one profile with that
 * email that is is_seed or enrolled in public.test_accounts. Fails closed on
 * any lookup error. Returns the user id the minted session must belong to
 * (null for a shared account, whose address alone is the allow-list).
 */
export async function mintEligibility({ email, serviceKey, base, timeoutMs = 45_000 }) {
  const e = String(email ?? "").trim().toLowerCase();
  if (SHARED_TEST_EMAILS.includes(e)) return null;
  const refuse = (why) =>
    new Error(
      `mintAdminSession: refusing to mint a session for "${email}": ${why}; a fixture inbox must be is_seed or in public.test_accounts (Q2398).`,
    );
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const get = async (path) => {
    let r;
    try {
      r = await fetchTransport(`${base}${path}`, { method: "GET", headers, timeoutMs });
    } catch (err) {
      throw refuse(`the test-account lookup failed (${err instanceof Error ? err.message : String(err)})`);
    }
    if (r.status < 200 || r.status >= 300) throw refuse(`the test-account lookup answered HTTP ${r.status}`);
    const rows = parse(r.text, "test-account lookup");
    if (!Array.isArray(rows)) throw refuse("the test-account lookup did not answer a list");
    return rows;
  };
  const profiles = await get(`/rest/v1/profiles?email=eq.${encodeURIComponent(e)}&select=user_id,is_seed`);
  if (profiles.length !== 1 || !profiles[0]?.user_id) throw refuse(`${profiles.length} profiles have this address`);
  const userId = String(profiles[0].user_id);
  if (profiles[0].is_seed === true) return userId;
  const enrolled = await get(`/rest/v1/test_accounts?user_id=eq.${encodeURIComponent(userId)}&select=user_id`);
  if (enrolled.length === 1) return userId;
  throw refuse("it is neither is_seed nor in public.test_accounts");
}

/** Node's fetch as a transport: `(url, {method, headers, body, timeoutMs}) -> {status, text}`. */
export async function fetchTransport(url, { method, headers, body, timeoutMs }) {
  const r = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: r.status, text: await r.text() };
}

/**
 * `onVerify` for a Playwright caller: counts the sign-in on the request meter
 * its APIRequestContext carries (e2e/requestMeter.mjs attachApi), without
 * sending anything through that traced context.
 */
export function countSignIn(api) {
  return (url) => {
    api?.__requestMeter?.record(url, "POST");
  };
}

function parse(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${what}: the answer was not JSON (${text.slice(0, 160)})`);
  }
}

/**
 * Where the per-account mint locks live: under $HOME, never the OS temp dir
 * (src/test/noFixedTmpPathsInTooling.test.ts: a predictable /tmp path can be
 * pre-created by another local user).
 */
export function defaultMintLockDir() {
  return resolve(homedir(), ".lh-locks", "admin-session");
}

/**
 * Run `fn` holding the cross-process lock for `email` (an O_EXCL lock file named
 * by a hash of the lower-cased address). Waits up to `waitMs`; a lock file older
 * than `staleMs` was left by a process that died mid-mint and is taken over.
 */
export async function withMintLock(email, fn, { dir = defaultMintLockDir(), staleMs = 120_000, waitMs = 180_000, pollMs = 50 } = {}) {
  mkdirSync(dir, { recursive: true });
  const key = createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex").slice(0, 24);
  const path = join(dir, `${key}.lock`);
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, `${process.pid} ${new Date().toISOString()}\n`);
      closeSync(fd);
      break;
    } catch (e) {
      if (e?.code !== "EEXIST") throw e;
    }
    let age = 0;
    try {
      age = Date.now() - statSync(path).mtimeMs;
    } catch (e) {
      // Released between our open and our stat: try to take it again at once.
      if (e?.code === "ENOENT") continue;
      throw e;
    }
    if (age > staleMs) {
      try {
        unlinkSync(path);
      } catch (e) {
        // Another waiter removed the stale lock first: it is free either way.
        if (e?.code !== "ENOENT") throw e;
      }
      continue;
    }
    if (Date.now() > deadline) throw new Error(`mintAdminSession: waited ${waitMs}ms for another mint of ${email} to finish (lock ${path})`);
    await new Promise((r) => setTimeout(r, pollMs));
  }
  try {
    return await fn();
  } finally {
    try {
      unlinkSync(path);
    } catch (e) {
      // Taken over as stale by another process (only after staleMs): nothing to release.
      if (e?.code !== "ENOENT") throw e;
    }
  }
}

/** 429, 5xx and a dropped connection are worth one more try; a 4xx about the request is not. */
const RETRYABLE = (status) => status === 0 || status === 429 || status >= 500;
/**
 * Our recovery token was voided by another mint of the same address on ANOTHER
 * machine (the lock file only orders mints on one machine): GoTrue keeps one
 * recovery token per user, so the loser's /verify answers 403 otp_expired.
 * A fresh generate_link -> /verify is the remedy, so it counts as retryable;
 * it costs one more metered /verify, only when the race happened (Q1651).
 */
const VOIDED_BY_ANOTHER_MINT = (r) => r.status === 403 && /otp_expired/.test(String(r.error ?? ""));

/**
 * Mint a session for `email` with the service role. Returns the GoTrue token
 * JSON (access_token, refresh_token, expires_at, expires_in, token_type, user).
 * Throws with GoTrue's own status and body on any refusal, after `retries`
 * further tries of a transient failure (429, 5xx, no answer).
 */
export async function mintAdminSession({
  email,
  serviceKey,
  supabaseUrl = DEFAULT_SUPABASE_URL,
  anonKey = PUBLIC_ANON_KEY,
  onVerify = null,
  timeoutMs = 45_000,
  retries = 1,
  retryDelayMs = 2_000,
  lockDir = defaultMintLockDir(),
  // Where the session is recorded for the end-of-run sign-out; null = the caller
  // ends it itself. A unit test mints fake sessions, which are never recorded.
  sessionsDir = process.env.VITEST ? null : mintedSessionsDir(),
}) {
  if (!email) throw new Error("mintAdminSession: no email given");
  const refused = mintRefusal(email);
  if (refused) throw new Error(refused);
  if (!serviceKey) throw new Error(`mintAdminSession: no service-role key to mint ${email}'s session with (SUPABASE_SERVICE_ROLE_KEY)`);
  const base = supabaseBase(String(supabaseUrl).replace(/\/+$/, ""));
  const mustBeUserId = await mintEligibility({ email, serviceKey, base, timeoutMs });

  const once = async () => {
    const send = async (path, headers, body) => {
      let res;
      try {
        res = await fetchTransport(`${base}${path}`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body, timeoutMs });
      } catch (e) {
        res = { status: 0, text: e instanceof Error ? e.message : String(e) };
      }
      return res;
    };
    // Both calls go through node fetch, never a Playwright context: a trace
    // copies headers and answers verbatim (see TRANSPORT above).
    const link = await send("/auth/v1/admin/generate_link", { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, { type: "recovery", email });
    if (link.status < 200 || link.status >= 300) return { status: link.status, error: `generate_link for ${email}: HTTP ${link.status} ${link.text.slice(0, 300)}` };
    const linkJson = parse(link.text, "generate_link");
    const tokenHash = linkJson.hashed_token ?? linkJson.properties?.hashed_token;
    if (!tokenHash) return { status: 500, error: `generate_link for ${email} answered without a hashed_token` };
    onVerify?.(`${base}/auth/v1/verify`);
    const verify = await send("/auth/v1/verify", { apikey: anonKey }, { type: "recovery", token_hash: tokenHash });
    if (verify.status < 200 || verify.status >= 300) return { status: verify.status, error: `verify for ${email}: HTTP ${verify.status} ${verify.text.slice(0, 300)}` };
    const session = parse(verify.text, "verify");
    if (!session?.access_token || !session?.refresh_token || !session?.user?.id) {
      return { status: 500, error: `verify for ${email} answered without a full session` };
    }
    if (String(session.user.email ?? "").toLowerCase() !== String(email).trim().toLowerCase()) {
      throw new Error(`minted a session for ${session.user.email}, not ${email}`);
    }
    if (mustBeUserId !== null && String(session.user.id) !== mustBeUserId) {
      throw new Error(`minted a session for user ${session.user.id}, not the checked test account ${mustBeUserId} (Q2398)`);
    }
    return { session };
  };

  const errors = [];
  for (let attempt = 0; ; attempt++) {
    // generate_link and its /verify never interleave with another mint of this
    // account (see ONE MINT PER ACCOUNT AT A TIME above). The retry wait is outside the lock.
    const r = await withMintLock(email, once, { dir: lockDir, staleMs: 2 * timeoutMs + 10_000, waitMs: 4 * timeoutMs + 30_000 });
    if (r.session) {
      if (sessionsDir) {
        const rec = { email, supabaseUrl: base, anonKey, session: r.session };
        try {
          recordMintedSession(rec, sessionsDir);
        } catch (e) {
          // A session nobody can end later is ended now, and the mint fails.
          await endSession({ ...rec, ...r.session, email });
          throw e;
        }
      }
      return r.session;
    }
    errors.push(r.error);
    if (attempt >= retries || !(RETRYABLE(r.status) || VOIDED_BY_ANOTHER_MINT(r))) throw new Error(errors.join(" | after: "));
    await new Promise((res) => setTimeout(res, retryDelayMs));
  }
}

/**
 * CLI, for shell callers (scripts/e2e/mint-poster-token.sh):
 *   node scripts/lib/adminSession.mjs <email>     (key: resolveServiceKey())
 * prints the access token on stdout and nothing else; errors go to stderr.
 */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const email = process.argv[2];
  mintAdminSession({
    email,
    serviceKey: resolveServiceKey(),
    supabaseUrl: process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY || PUBLIC_ANON_KEY,
  }).then(
    (s) => process.stdout.write(s.access_token),
    (e) => {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      process.exit(1);
    },
  );
}

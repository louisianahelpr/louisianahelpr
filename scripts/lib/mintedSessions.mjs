/**
 * Every session a test run mints is written down here and signed out when the
 * run ends (SEC-02, 2026-12-25).
 *
 * WHY. One journeys artifact on this PUBLIC repo held a refresh token of the
 * admin test account. Nothing had ever signed a test session out, so that
 * account had 98 live sessions from one day and the leaked token still worked
 * 11 hours after the run. A token that outlives its run turns any leak into a
 * working login.
 *
 * HOW. scripts/lib/adminSession.mjs (the one mint) records each session as a
 * 0600 file under the home directory, one directory per checkout, never under
 * a path a workflow uploads. The run's end signs out every recorded session:
 *   - CI: the last step of every job that can mint
 *     (.github/actions/sign-out-test-sessions, `if: always()`, so it also runs
 *     after a failure or a cancel). Guard: src/test/testSessionsAreSignedOut.test.ts.
 *   - locally: Playwright's globalTeardown (e2e/globalTeardown.ts), and
 *     `node scripts/e2e/sign-out-test-sessions.mjs` after any other script.
 *
 * Only the recorded session is ended (`scope=local`), never the account's
 * others: parallel suites share these accounts.
 *
 * Plain JS like adminSession.mjs, which imports it. Types: ./mintedSessions.d.mts.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { supabaseBase } from "./apiBase.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** This checkout's record of minted sessions (parallel worktrees never sign each other out). */
export function mintedSessionsDir() {
  const key = createHash("sha256").update(REPO_ROOT).digest("hex").slice(0, 16);
  return join(homedir(), ".lh-locks", "minted-sessions", key);
}

/** The characters a bearer token or a key can hold (RFC 6750). Nothing here can end a header or a JSON string. */
const TOKEN = /^[A-Za-z0-9._~+/=-]{1,8192}$/;
const EMAIL = /^[^\s@"\\]{1,128}@[A-Za-z0-9.-]{1,128}$/;

/**
 * One session record, rebuilt field by field, or a throw. A record is a file: before its tokens are sent anywhere, the
 * host must be our Supabase project (or a loopback stub) and every field must look like what the mint wrote. The error
 * names the field and never its value: the end of a run prints it in a public log.
 */
function checkedRecord(raw) {
  const field = (name, shape) => {
    const v = raw?.[name];
    if (typeof v !== "string" || !shape.test(v)) throw new Error(`session record: unusable ${name}`);
    return v;
  };
  let origin;
  try {
    origin = new URL(supabaseBase(raw?.supabaseUrl)).origin;
  } catch {
    throw new Error("session record: supabaseUrl is not a Supabase project");
  }
  return {
    email: field("email", EMAIL),
    supabaseUrl: origin,
    anonKey: field("anonKey", TOKEN),
    access_token: field("access_token", TOKEN),
    refresh_token: field("refresh_token", TOKEN),
  };
}

function readRecord(path) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // Said without the parser's own message, which quotes the file.
    throw new Error("session record: not readable as JSON");
  }
  return checkedRecord(raw);
}

/** Write one minted session down. Throws when it cannot: an unrecorded session is one nobody will end. */
export function recordMintedSession({ email, supabaseUrl, anonKey, session }, dir = mintedSessionsDir()) {
  const rec = checkedRecord({ email, supabaseUrl, anonKey, access_token: session.access_token, refresh_token: session.refresh_token });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${createHash("sha256").update(rec.access_token).digest("hex").slice(0, 32)}.json`);
  writeFileSync(
    file,
    JSON.stringify({ ...rec, mintedAt: new Date().toISOString() }),
    { mode: 0o600 },
  );
  return file;
}

async function post(url, anonKey, { bearer, body } = {}) {
  let last = { status: 0, code: "no answer" };
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1_000 * attempt));
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { apikey: anonKey, "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      const text = await r.text();
      let json = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        // Not JSON (a gateway page): the status alone is judged below.
        json = {};
      }
      last = { status: r.status, code: String(json.error_code ?? json.code ?? ""), json };
    } catch (e) {
      last = { status: 0, code: e instanceof Error ? e.name : "network error" };
    }
    if (last.status !== 0 && last.status !== 429 && last.status < 500) return last;
  }
  return last;
}

/** GoTrue's answers that mean the session is already over (supabase/auth internal/api/auth.go, internal/tokens/service.go). */
const ALREADY_OVER = new Set(["session_not_found", "session_expired", "user_not_found", "refresh_token_not_found"]);

/**
 * End ONE recorded session. Returns "signed out", "already over", or a reason
 * it may still be alive.
 *
 * An access token past its hour cannot call /logout (403 bad_jwt), so the
 * refresh token is traded for a new one first. When the page already used that
 * refresh token, GoTrue answers refresh_token_already_used and may or may not
 * have ended the session; `endAllFor` (only from a job that holds the shared
 * accounts' lock and says so) then signs the account out everywhere, which certainly does.
 */
export async function endSession(rec, { endAllFor = null } = {}) {
  const logout = (token, scope) => post(`${rec.supabaseUrl}/auth/v1/logout?scope=${scope}`, rec.anonKey, { bearer: token });
  const ended = (r) => (r.status >= 200 && r.status < 300 ? "signed out" : ALREADY_OVER.has(r.code) ? "already over" : null);

  const first = await logout(rec.access_token, "local");
  if (ended(first)) return ended(first);

  const fresh = await post(`${rec.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, rec.anonKey, { body: { refresh_token: rec.refresh_token } });
  if (ALREADY_OVER.has(fresh.code)) return "already over";
  if (fresh.json?.access_token) {
    const second = await logout(fresh.json.access_token, "local");
    if (ended(second)) return ended(second);
  }
  if (endAllFor) {
    return endEverySession(rec, endAllFor);
  }
  return `logout answered HTTP ${first.status} ${first.code}, refresh HTTP ${fresh.status} ${fresh.code}`;
}

/**
 * Sign one test account out everywhere, whoever started the session: `mint`
 * signs it in once more and that session ends them all, itself included.
 * Returns "signed out" or a reason. Never while a suite is using the account.
 */
export async function endEverySession({ email, supabaseUrl, anonKey }, mint) {
  const session = await mint({ email, supabaseUrl, anonKey });
  const all = await post(`${supabaseUrl}/auth/v1/logout?scope=global`, anonKey, { bearer: session.access_token });
  // "Already over" for a session this new: another global sign-out just ended them all.
  return (all.status >= 200 && all.status < 300) || ALREADY_OVER.has(all.code) ? "signed out" : `global sign-out answered HTTP ${all.status} ${all.code}`;
}

/**
 * End every recorded session. A record is deleted only once its session is
 * over, so a failed attempt is retried by the next run. Never prints a token.
 */
export async function endMintedSessions({ dir = mintedSessionsDir(), endAllFor = null, log = console.log } = {}) {
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch (e) {
    if (e?.code !== "ENOENT") throw e;
    files = []; // nothing was ever minted from this checkout
  }
  const result = { ended: 0, failed: [] };
  for (const f of files) {
    const path = join(dir, f);
    let email = "unreadable record";
    let outcome;
    try {
      const rec = readRecord(path);
      email = rec.email;
      outcome = await endSession(rec, { endAllFor });
    } catch (e) {
      outcome = e instanceof Error ? e.message : String(e);
    }
    if (outcome === "signed out" || outcome === "already over") {
      rmSync(path, { force: true });
      result.ended++;
    } else {
      result.failed.push(`${email}: ${outcome}`);
    }
  }
  log(`test sessions: ${result.ended} signed out, ${result.failed.length} not`);
  return result;
}

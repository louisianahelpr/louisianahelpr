/**
 * CLASS GUARD (SEC-02, 2026-12-25): a test login ends with the run that made it.
 *
 * A refresh token of the admin test account sat in a public artifact and still
 * worked 11 hours after its run: nothing had ever signed a test session out,
 * and that account had 98 live sessions from one day. The token got into the
 * trace because scripts/lib/adminSession.mjs sent its /verify through the
 * spec's own (traced) Playwright context.
 *
 *  1. The mint sends nothing through a caller's context, and still counts the
 *     sign-in on the request meter.
 *  2. Every minted session is recorded, and ending it works for a live token,
 *     an expired one, and one the page already refreshed. One that could not be
 *     ended stays recorded and is reported.
 *  3. Every job that holds the service-role key ends its sessions as its last
 *     act, also after a failure or a cancel, or is listed as minting none.
 *     Two-way. A local Playwright run does it in its globalTeardown.
 *     Signing an account out EVERYWHERE, the last resort for a session that will
 *     not end, would stop other runs, so only a job holding the shared
 *     accounts' lock asks for it. Two-way.
 *  4. The mint is the ONLY way in: no other file under e2e/, scripts/ or
 *     .github/ makes a sign-in link or trades one for a session. One that did
 *     would put the login in its own trace and never be recorded or ended.
 *     The few local-only scripts that do are listed, two-way.
 */
// @mutate scripts/lib/adminSession.mjs |           recordMintedSession(rec, sessionsDir); |           void rec;
// @mutate scripts/lib/adminSession.mjs |     onVerify?.(`${base}/auth/v1/verify`);\n |
// @mutate scripts/lib/mintedSessions.mjs | origin = new URL(supabaseBase(raw?.supabaseUrl)).origin; | origin = new URL(raw?.supabaseUrl).origin;
// @mutate scripts/lib/mintedSessions.mjs |   return checkedRecord(raw); |   return raw;
// @mutate scripts/lib/mintedSessions.mjs |     throw new Error("session record: not readable as JSON"); |     throw new Error(readFileSync(path, "utf8"));
// @mutate scripts/lib/mintedSessions.mjs |   if (endAllFor) { |   if (false) {
// @mutate scripts/lib/mintedSessions.mjs |     const second = await logout(fresh.json.access_token, "local"); |     const second = { status: 204, code: "" };
// @mutate scripts/lib/mintedSessions.mjs |       result.failed.push(`${email}: ${outcome}`); |       rmSync(path, { force: true });
// @mutate scripts/lib/mintedSessions.mjs | /auth/v1/logout?scope=global` | /auth/v1/logout?scope=local`
// @mutate e2e/journeys/throwaway.ts |   const session = (await mintAdminSession({ |   await fetch(`${SUPABASE_URL}/auth/v1/verify`, { method: "POST", body: "{}" });\n  const session = (await mintAdminSession({
// @mutate scripts/e2e/sign-out-test-sessions.mjs | process.env.SIGN_OUT_EVERYWHERE === "true" && serviceKey | process.env.CI && serviceKey
// @mutate .github/actions/sign-out-test-sessions/action.yml |     default: "false" |     default: "true"
// @mutate .github/workflows/load-test.yml |         uses: ./.github/actions/sign-out-test-sessions\n |         uses: ./.github/actions/sign-out-test-sessions\n        with:\n          holds-shared-accounts: "true"\n
// @mutate e2e/globalTeardown.ts | const { failed } = await endMintedSessions(); | const { failed } = { failed: [] as string[] };
// @mutate .github/workflows/core-loop-canary.yml |       - name: Sign out every test session this job minted\n        if: always()\n |       - name: Sign out every test session this job minted\n
// @mutate .github/workflows/slow-network.yml |         uses: ./.github/actions/sign-out-test-sessions\n |         run: "true"\n
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments, blankHashComments } from "./helpers/blankNonCode";
import { countSignIn, mintAdminSession } from "../../scripts/lib/adminSession.mjs";
import { endEverySession, endMintedSessions, recordMintedSession, type EndAllFor } from "../../scripts/lib/mintedSessions.mjs";
import { RequestMeter } from "../../e2e/requestMeter.mjs";

const ROOT = resolve(__dirname, "../..");
const EMAIL = "helpr-e2e-poster-0902@mailinator.com"; // a shared test account
const BASE = "https://x.supabase.co";

/**
 * A stand-in for GoTrue: sessions by id, access tokens that can be expired,
 * single-use refresh tokens. Answers as supabase/auth does (logout.go, auth.go,
 * tokens/service.go).
 */
function fakeGoTrue() {
  const live = new Set<string>();
  const access = new Map<string, { id: string; expired: boolean }>();
  const refresh = new Map<string, { id: string; used: boolean }>();
  let n = 0;
  let down = false;
  const issue = (id: string) => {
    const k = ++n;
    access.set(`a${k}`, { id, expired: false });
    refresh.set(`r${k}`, { id, used: false });
    return { access_token: `a${k}`, refresh_token: `r${k}`, user: { id: "u1", email: EMAIL } };
  };
  const signIn = () => {
    const id = `s${++n}`;
    live.add(id);
    return issue(id);
  };
  const sent: string[] = [];
  const answer = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status });
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string>; body?: string }) => {
    sent.push(url.replace(BASE, ""));
    if (down) return answer(422, { error_code: "unexpected" });
    if (url.endsWith("/admin/generate_link")) return answer(200, { hashed_token: "h" });
    if (url.endsWith("/auth/v1/verify")) return answer(200, signIn());
    if (url.includes("/logout?scope=")) {
      const t = access.get((init.headers.Authorization ?? "").replace("Bearer ", ""));
      if (!t || t.expired) return answer(403, { error_code: "bad_jwt" });
      if (!live.has(t.id)) return answer(403, { error_code: "session_not_found" });
      if (url.endsWith("global")) live.clear();
      else live.delete(t.id);
      return answer(204, null);
    }
    if (url.includes("grant_type=refresh_token")) {
      const r = refresh.get(JSON.parse(init.body ?? "{}").refresh_token);
      if (!r || !live.has(r.id)) return answer(400, { error_code: "session_not_found" });
      if (r.used) return answer(400, { error_code: "refresh_token_already_used" });
      r.used = true;
      return answer(200, issue(r.id));
    }
    return answer(404, {});
  });
  return {
    live,
    sent,
    signIn,
    expire: (token: string) => void (access.get(token)!.expired = true),
    use: (token: string) => void (refresh.get(token)!.used = true),
    goDown: () => void (down = true),
  };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "minted-"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});
const sessionsDir = () => join(dir, "sessions");
const lockDir = () => join(dir, "locks");
const mint = (extra: object = {}) =>
  mintAdminSession({ email: EMAIL, serviceKey: "service", supabaseUrl: BASE, retries: 0, lockDir: lockDir(), sessionsDir: sessionsDir(), ...extra });
const record = (session: { access_token: string; refresh_token: string }) =>
  recordMintedSession({ email: EMAIL, supabaseUrl: BASE, anonKey: "anon", session }, sessionsDir());
const end = (endAllFor: EndAllFor | null = null) => endMintedSessions({ dir: sessionsDir(), endAllFor, log: () => {} });

describe("SEC-02: the mint never signs in through a traced browser context", () => {
  it("sends both requests through node fetch and only counts the sign-in on the meter", async () => {
    const g = fakeGoTrue();
    let throughContext = 0;
    const api = { fetch: async () => (throughContext++, { status: () => 500, text: async () => "{}" }) };
    const meter = new RequestMeter("t");
    meter.attachApi(api as never);
    // `transport` is what a caller used to pass; it must have no effect.
    await mint({ onVerify: countSignIn(api), transport: api.fetch });
    expect(g.sent).toEqual(["/auth/v1/admin/generate_link", "/auth/v1/verify"]);
    expect(throughContext).toBe(0);
    expect(meter.signIns).toBe(1);
  });
});

describe("SEC-02: a minted session is ended when the run ends", () => {
  it("records every mint privately and ends it, leaving the account's other sessions alone", async () => {
    const g = fakeGoTrue();
    const other = g.signIn();
    await mint();
    await mint();
    const files = readdirSync(sessionsDir());
    expect(files).toHaveLength(2);
    expect(statSync(join(sessionsDir(), files[0])).mode & 0o077).toBe(0);
    expect(g.live.size).toBe(3);
    expect(await end()).toEqual({ ended: 2, failed: [] });
    expect(g.live.size).toBe(1);
    expect(readdirSync(sessionsDir())).toEqual([]);
    record(other);
    expect((await end()).ended).toBe(1);
    expect(g.live.size).toBe(0);
  });

  it("ends a session whose hour is up, by refreshing it first", async () => {
    const g = fakeGoTrue();
    const s = g.signIn();
    record(s);
    g.expire(s.access_token);
    expect(await end()).toEqual({ ended: 1, failed: [] });
    expect(g.live.size).toBe(0);
  });

  it("when the page already refreshed an expired session, signs the account out everywhere, or says it could not", async () => {
    const g = fakeGoTrue();
    const s = g.signIn();
    record(s);
    g.expire(s.access_token);
    g.use(s.refresh_token);
    const without = await end();
    expect(without.failed).toHaveLength(1);
    expect(without.failed[0]).toContain("refresh_token_already_used");
    expect(readdirSync(sessionsDir())).toHaveLength(1); // kept for the next run
    expect(await end(async () => mint({ sessionsDir: null }))).toEqual({ ended: 1, failed: [] });
    expect(g.live.size).toBe(0);
  });

  it("--everywhere ends every session of an account, recorded or not, or says it could not", async () => {
    const g = fakeGoTrue();
    for (let i = 0; i < 5; i++) g.signIn();
    const account = { email: EMAIL, supabaseUrl: BASE, anonKey: "anon" };
    const again = () => mint({ sessionsDir: null });
    expect(await endEverySession(account, again)).toBe("signed out");
    expect(g.live.size).toBe(0);
    const s = g.signIn();
    g.goDown();
    expect(await endEverySession(account, async () => s)).toMatch(/^global sign-out answered HTTP 422/);
  });

  it("a record that names another host, or is not what the mint wrote, is never sent and never quoted", async () => {
    const g = fakeGoTrue();
    const good = { email: EMAIL, supabaseUrl: BASE, anonKey: "anon", access_token: "SECRET-a", refresh_token: "SECRET-r" };
    const bad: Array<[string, string]> = [
      ["supabaseUrl", JSON.stringify({ ...good, supabaseUrl: "https://SECRET.example" })],
      ["supabaseUrl", JSON.stringify({ ...good, supabaseUrl: "" })],
      ["access_token", JSON.stringify({ ...good, access_token: "SECRET-a\r\nX-Extra: 1" })],
      ["refresh_token", JSON.stringify({ ...good, refresh_token: { SECRET: 1 } })],
      ["anonKey", JSON.stringify({ ...good, anonKey: undefined })],
      ["email", JSON.stringify({ ...good, email: "SECRET" })],
      ["JSON", JSON.stringify(good).slice(0, 150)],
      ["supabaseUrl", "null"],
    ];
    mkdirSync(sessionsDir());
    for (const [what, text] of bad) {
      writeFileSync(join(sessionsDir(), "bad.json"), text);
      const { ended, failed } = await end();
      expect(ended, what).toBe(0);
      expect(failed, what).toEqual([expect.stringMatching(new RegExp(`^unreadable record: session record: .*${what}`))]);
      expect(failed.join(), what).not.toContain("SECRET");
    }
    expect(g.sent).toEqual([]);
    expect(() => recordMintedSession({ ...good, supabaseUrl: "https://other.example", session: g.signIn() }, sessionsDir())).toThrow(/supabaseUrl/);
  });

  it("a session signed out during the run counts as over; a refused sign-out is reported without its token", async () => {
    const g = fakeGoTrue();
    record(g.signIn());
    g.live.clear();
    expect(await end()).toEqual({ ended: 1, failed: [] });
    const s = g.signIn();
    record(s);
    g.goDown();
    const r = await end();
    expect(r.ended).toBe(0);
    expect(r.failed[0]).toContain(EMAIL);
    expect(r.failed[0]).not.toContain(s.refresh_token);
  });

  it("nothing minted: nothing to do", async () => {
    expect(await end()).toEqual({ ended: 0, failed: [] });
  });

  it("a local Playwright run ends its sessions in globalTeardown", () => {
    const src = blankComments(readFileSync(join(ROOT, "e2e/globalTeardown.ts"), "utf8"));
    expect(src).toMatch(/if \(!process\.env\.CI\) \{\s*const \{ failed \} = await endMintedSessions\(\);/);
    expect(readFileSync(join(ROOT, "playwright.config.ts"), "utf8")).toMatch(/globalTeardown: "\.\/e2e\/globalTeardown\.ts"/);
  });
});

/** Making a sign-in link, or trading a link or code for a session, by REST or supabase-js. */
const SIGNS_IN_ITSELF = /auth\/v1\/(?:admin\/generate_link|verify)\b|\/verify["'`?]|\bgenerate_link\b|\bgenerateLink\s*\(|\bverifyOtp\b|\bexchangeCodeForSession\b|\bsignInAnonymously\b|\bsignUp\s*\(|auth\/v1\/signup\b/;
/**
 * Files that do it themselves. Exact, two-way. None runs in a traced browser or
 * from a workflow; a new one belongs in mintAdminSession instead.
 */
const LOCAL_ONLY: Record<string, string> = {
  "scripts/audit-capture.mjs": "local screenshot tool, plain fetch, own headless browser without tracing",
  "scripts/probe-state-matrix.mjs": "local read-only probe, plain fetch, no tracing",
  "scripts/test-signin-link.mjs": "without --session it prints a link for a person to open; every --session login goes through the mint",
  "scripts/e2e/mint-helper-login.sh": "run by the owner by hand: writes one link to a local file",
};
const MINT = "scripts/lib/adminSession.mjs";

describe("SEC-02: nothing signs a test account in except the one mint", () => {
  const code = (f: string) => {
    const src = readFileSync(join(ROOT, f), "utf8");
    if (/\.(?:[cm]?[jt]s|tsx)$/.test(f)) return blankComments(src);
    return /\.(?:sh|bash|ya?ml|py)$/.test(f) ? blankHashComments(src) : null;
  };
  const files = execFileSync("git", ["ls-files", "-z", "--", "e2e", "scripts", ".github", "*.config.ts"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\0")
    .filter((f) => f && existsSync(join(ROOT, f)) && code(f) !== null);
  const signsIn = files.filter((f) => SIGNS_IN_ITSELF.test(code(f)!));

  it("reads the specs, scripts and workflows (floor) and knows the mint when it sees it", () => {
    expect(files.length).toBeGreaterThan(400);
    for (const f of ["e2e/journeys/throwaway.ts", "e2e/prod-lifecycle.spec.ts", ".github/workflows/e2e-journeys.yml", "scripts/e2e/mint-poster-token.sh"]) expect(files).toContain(f);
    expect(signsIn).toContain(MINT);
    for (const call of ["api.post(`${SUPABASE_URL}/auth/v1/verify`, {})", "client.auth.verifyOtp({ token_hash })", "admin.auth.admin.generateLink({ email })", 'request.post(AUTH + "/verify")']) {
      expect(call).toMatch(SIGNS_IN_ITSELF);
    }
  });

  it("only the mint and the listed local-only scripts do it", () => {
    expect(signsIn.filter((f) => f !== MINT).sort(), `sign in through mintAdminSession (${MINT}): it stays out of the trace and is signed out at the end`).toEqual(Object.keys(LOCAL_ONLY).sort());
  });

  it("no workflow runs a listed script, except the link tool with --session (the mint)", () => {
    const runs = files.filter((f) => f.startsWith(".github/")).flatMap((f) => code(f)!.split("\n").map((l) => `${f}: ${l.trim()}`));
    expect(runs.length).toBeGreaterThan(1000);
    const bad = runs.filter((l) => Object.keys(LOCAL_ONLY).some((s) => new RegExp(`(?:node|bash|sh|npx tsx)\\s+(?:\\./)?${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(l)) && !/test-signin-link\.mjs\b.*--session/.test(l));
    expect(bad).toEqual([]);
  });
});

/** Jobs that hold the service-role key and sign no test account in. Exact, two-way. */
const MINTS_NOTHING: Record<string, string> = {
  "db-backup.yml:backup": "reads the database and storage",
  "db-smoke.yml:smoke": "SQL checks on a throwaway database",
  "expiry-monitor.yml:expiry": "reads expiry dates",
  "restore-reconcile.yml:reconcile": "compares storage and Stripe with the database",
  "seed-payout-fire-drill.yml:drill": "service-role calls only",
  "storage-image-cache-backfill.yml:backfill": "storage calls with the service role",
  "storage-object-cache-control.yml:rewrite": "storage calls with the service role",
  "supabase-usage.yml:usage": "usage and storage reads with the service role",
};
const SIGN_OUT = "./.github/actions/sign-out-test-sessions";
type Step = { name?: string; uses?: string; run?: string; if?: unknown; with?: Record<string, unknown> };
type Workflow = { env?: unknown; jobs?: Record<string, { concurrency?: string | { group?: string }; steps?: Step[] }> };

describe("SEC-02: every job that can sign a test account in signs it out", () => {
  const dirWf = join(ROOT, ".github/workflows");
  const keyed = readdirSync(dirWf)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .flatMap((file) => {
      const wf = parse(readFileSync(join(dirWf, file), "utf8")) as Workflow;
      return Object.entries(wf.jobs ?? {})
        .filter(([, job]) => /SERVICE_ROLE|service_role|service-role-key/.test(JSON.stringify(wf.env ?? {}) + JSON.stringify(job)))
        .map(([key, job]) => ({ id: `${file}:${key}`, group: typeof job.concurrency === "string" ? job.concurrency : job.concurrency?.group, steps: job.steps ?? [] }));
    });
  const minting = keyed.filter((j) => !MINTS_NOTHING[j.id]);

  it("finds them (floor)", () => {
    expect(minting.length).toBeGreaterThan(30);
    for (const id of ["e2e-journeys.yml:journeys", "prod-audit.yml:prod-audit-3", "press-every-control.yml:press-1", "vacuity.yml:vacuity-e2e-9"]) {
      expect(minting.map((j) => j.id)).toContain(id);
    }
  });

  it("each ends its sessions after the last step that could start one, whatever happened before", () => {
    const wrong: string[] = [];
    for (const { id, steps } of minting) {
      const at = steps.findIndex((s) => s.uses === SIGN_OUT);
      if (at < 0) {
        wrong.push(`${id}: no ${SIGN_OUT} step (or, if it signs nobody in, list it in MINTS_NOTHING)`);
        continue;
      }
      if (steps[at].if !== "always()") wrong.push(`${id}: the sign-out step needs if: always()`);
      const later = steps.slice(at + 1).filter((s) => !(s.run ?? "").match(/^(rm -f \.env|mkdir -p test-results\/press-queue\ntar -C test-results [^\n]*)\n?$/) && !/^(actions\/upload-artifact@|\.\/\.github\/actions\/safe-evidence$)/.test(s.uses ?? ""));
      if (later.length) wrong.push(`${id}: runs after the sign-out: ${later.map((s) => s.name ?? s.uses).join(", ")}`);
    }
    expect(wrong).toEqual([]);
  });

  it("only a job that holds the shared accounts' lock may sign an account out everywhere, and each one does", () => {
    const users = keyed.flatMap((j) => j.steps.filter((s) => s.uses === SIGN_OUT).map((s) => ({ ...j, asks: s.with?.["holds-shared-accounts"] })));
    const holds = (j: { group?: string }) => j.group === "prod-lifecycle-shared-accounts";
    expect(users.filter(holds).length).toBeGreaterThan(25);
    expect(users.filter((j) => !holds(j)).length).toBeGreaterThan(3);
    expect(users.filter((j) => (j.asks === "true") !== holds(j) || (j.asks !== undefined && j.asks !== "true")).map((j) => j.id)).toEqual([]);
    const action = parse(readFileSync(join(ROOT, ".github/actions/sign-out-test-sessions/action.yml"), "utf8")) as { inputs: Record<string, { default?: string }>; runs: { steps: { env?: Record<string, string> }[] } };
    expect(action.inputs["holds-shared-accounts"].default).toBe("false");
    expect(action.runs.steps[0].env).toEqual({ SIGN_OUT_EVERYWHERE: "${{ inputs.holds-shared-accounts }}" });
    const script = blankComments(readFileSync(join(ROOT, "scripts/e2e/sign-out-test-sessions.mjs"), "utf8"));
    expect(script).toContain('const endAllFor = process.env.SIGN_OUT_EVERYWHERE === "true" && serviceKey ? mint : null;');
    expect(script.match(/process\.env\.\w+/g)).toEqual(["process.env.SIGN_OUT_EVERYWHERE"]);
  });

  it("MINTS_NOTHING is exact: each entry holds the key and has no sign-out step", () => {
    const byId = new Map(keyed.map((j) => [j.id, j]));
    expect(Object.keys(MINTS_NOTHING).filter((id) => !byId.has(id) || byId.get(id)!.steps.some((s) => s.uses === SIGN_OUT))).toEqual([]);
  });

  it("the action runs the sign-out script, which fails the job when a session is left open", () => {
    const action = readFileSync(join(ROOT, ".github/actions/sign-out-test-sessions/action.yml"), "utf8");
    expect(action).toMatch(/run: node scripts\/e2e\/sign-out-test-sessions\.mjs/);
    const script = blankComments(readFileSync(join(ROOT, "scripts/e2e/sign-out-test-sessions.mjs"), "utf8"));
    expect(script).toMatch(/process\.exit\(failed\.length \? 1 : 0\)/);
  });
});

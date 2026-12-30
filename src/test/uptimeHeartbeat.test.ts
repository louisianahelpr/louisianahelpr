// @mutate vercel.json | "schedule": "*/10 * * * *" | "schedule": "0 9 * * *"
// @mutate vercel.json | "maxDuration": 90 | "maxDuration": 15
// @mutate api/uptime-heartbeat.ts |     const alerted = verdict.status === "down" ? await alertDown(verdict.summary) : "no"; |     const alerted = "no";
// @mutate api/uptime-heartbeat.ts |       if (res.status !== 401) break; |       break;
// @mutate api/uptime-heartbeat.ts |     if (secret ? auth !== `Bearer ${secret}` : !vercelCron) { |     if (false) {
// @mutate api/uptime-heartbeat.ts |     if (secret ? auth !== `Bearer ${secret}` : !vercelCron) { |     if (!secret \|\| auth !== `Bearer ${secret}`) {
// @mutate api/uptime-heartbeat.ts |       if (last && Date.now() - last.at < SAME_ANSWER_MS) { |       if (false) {
// @mutate api/uptime-heartbeat.ts |       emptyIsWarning: EMPTY_IS_WARNING_BEFORE_LAUNCH, |       emptyIsWarning: false,
// @mutate api/uptime-heartbeat.ts |   if (viaSupabase.startsWith("sent")) return viaSupabase; |   return viaSupabase;
// @mutate api/uptime-heartbeat.ts |   if (viaSupabase.startsWith("sent")) return viaSupabase; |
import { describe, expect, it, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Q936 (owner, 2026-10-07): uptime.yml's every-10-minute cron is throttled by
 * GitHub to runs 164-558 minutes apart (its last 40 scheduled runs, 2026-09-28
 * .. 2026-10-06), so an outage could go unseen for hours. The fix is a watcher
 * OFF GitHub: a Vercel Cron calls api/uptime-heartbeat.ts every 10 minutes,
 * which runs the same check (scripts/lib/uptimeProbe.mjs) and posts a critical
 * #ops-alerts alert through slack-ops-alert when prod is down.
 *
 * Pinned here: the cron is declared at 10 minutes and points at a function
 * that exists; every verdict is driven through the real handler with fetch
 * stubbed (no network): up and empty never alert, down alerts exactly when
 * Vercel Cron called, a refused key is retried with the other key, and a
 * CRON_SECRET, when set, is required.
 */

const ROOT = join(__dirname, "..", "..");
type Handler = { fetch: (req: Request) => Promise<Response> };
let handler: Handler;

type Reply = { status: number; body: string };
let site: Reply;
let db: Reply;
let alertReplies: number[];
let direct: string[] = [];
let alerts: { auth: string; body: Record<string, unknown> }[];

const ENV = {
  SUPABASE_URL: "https://stub.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "pub",
  SUPABASE_SECRET_KEY: "secret-a",
  SUPABASE_SERVICE_ROLE_KEY: "secret-b",
  UPTIME_ROUND_GAP_MS: "0",
};
const HOOK = "https://hooks.stub/lh";
const saved: Record<string, string | undefined> = {};

beforeAll(async () => {
  for (const [k, v] of Object.entries(ENV)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/functions/v1/slack-ops-alert")) {
      const status = alertReplies.shift() ?? 200;
      alerts.push({ auth: String((init?.headers as Record<string, string>)?.Authorization ?? ""), body: JSON.parse(String(init?.body)) });
      return new Response("{}", { status });
    }
    if (url === HOOK) {
      direct.push(String(JSON.parse(String(init?.body)).text));
      return new Response("ok", { status: 200 });
    }
    if (url.includes("/rest/v1/declutter_items")) return new Response('[{"id":"i"}]', { status: 200 });
    if (url.includes("/auth/v1/health")) return new Response("{}", { status: 200 });
    const r = url.includes("/rest/v1/") ? db : site;
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
  });
});

/** A fresh function instance for each test: one remembers its last answer while CRON_SECRET is missing (SEQ-14). */
beforeEach(async () => {
  vi.resetModules();
  // Runtime-built path: tsc (tsconfig.app.json covers src/) never pulls api/ in.
  const p = ["..", "..", "api", "uptime-heartbeat"].join("/");
  handler = (await import(/* @vite-ignore */ p)).default;
});

afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.SLACK_WEBHOOK_URL;
});

afterAll(() => {
  vi.unstubAllGlobals();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

async function call(headers: Record<string, string> = { "user-agent": "vercel-cron/1.0" }) {
  alerts = [];
  alertReplies = [];
  const res = await handler.fetch(new Request("https://www.louisianahelpr.com/api/uptime-heartbeat", { headers }));
  return { http: res.status, json: (await res.json()) as { status: string; summary: string; alerted: string } };
}

describe("Q936: the off-GitHub uptime heartbeat", () => {
  it("vercel.json schedules it every 10 minutes, and the function exists", () => {
    const cfg = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));
    expect(cfg.crons).toEqual([{ path: "/api/uptime-heartbeat", schedule: "*/10 * * * *" }]);
    // Two failed rounds 20 s apart with 10 s probe timeouts take ~40 s; the
    // default function limit would kill a DOWN run before it alerts.
    expect(cfg.functions?.["api/uptime-heartbeat.ts"]?.maxDuration).toBeGreaterThanOrEqual(60);
    expect(readFileSync(join(ROOT, "api", "uptime-heartbeat.ts"), "utf8")).toMatch(/export default \{\n\s+async fetch\(/);
  });

  it("up: 200 and no alert", async () => {
    site = { status: 200, body: "<html></html>" };
    db = { status: 200, body: '[{"id":"x"}]' };
    const r = await call();
    expect(r.http).toBe(200);
    expect(r.json.status).toBe("up");
    expect(alerts).toEqual([]);
  });

  it("empty before launch: a warning uptime.yml already files, never a page from here", async () => {
    site = { status: 200, body: "<html></html>" };
    db = { status: 200, body: "[]" };
    const r = await call();
    expect(r.json.status).toBe("empty");
    expect(alerts).toEqual([]);
  });

  it("down, called by Vercel Cron: 503 and ONE critical alert to slack-ops-alert", async () => {
    site = { status: 200, body: "<html></html>" };
    db = { status: 503, body: '{"message":"database unavailable"}' };
    const r = await call();
    expect(r.http).toBe(503);
    expect(r.json.status).toBe("down");
    expect(r.json.summary).toMatch(/database: HTTP 503: .*database unavailable/);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].auth).toBe("Bearer secret-a");
    expect(alerts[0].body).toMatchObject({ severity: "critical", title: expect.stringMatching(/DOWN/) });
    expect(r.json.alerted).toMatch(/^sent/);
  });

  it("a refused key is retried once with the other key", async () => {
    site = { status: 500, body: "boom" };
    db = { status: 200, body: '[{"id":"x"}]' };
    alerts = [];
    const res = await (async () => {
      alertReplies = [401, 200];
      const out = await handler.fetch(new Request("https://www.louisianahelpr.com/api/uptime-heartbeat", { headers: { "user-agent": "vercel-cron/1.0" } }));
      return out.json() as Promise<{ alerted: string }>;
    })();
    expect(alerts.map((a) => a.auth)).toEqual(["Bearer secret-a", "Bearer secret-b"]);
    expect(res.alerted).toMatch(/^sent/);
  });

  it("BDQ-08: when slack-ops-alert is down too, the alert goes straight to Slack; when it works, only once", async () => {
    site = { status: 500, body: "boom" };
    db = { status: 200, body: '[{"id":"x"}]' };
    process.env.SLACK_WEBHOOK_URL = HOOK;
    const run = async (replies: number[]) => {
      vi.resetModules();
      handler = (await import(/* @vite-ignore */ ["..", "..", "api", "uptime-heartbeat"].join("/"))).default;
      [alerts, alertReplies, direct] = [[], replies, []];
      const res = await handler.fetch(new Request("https://www.louisianahelpr.com/api/uptime-heartbeat", { headers: { "user-agent": "vercel-cron/1.0" } }));
      return ((await res.json()) as { alerted: string }).alerted;
    };
    expect(await run([503])).toMatch(/^sent straight to Slack/);
    expect(direct).toHaveLength(1);
    expect(direct[0]).toMatch(/Prod is DOWN[\s\S]*site: HTTP 500/);
    expect(await run([200])).toMatch(/^sent \(HTTP 200\)/);
    expect(direct).toEqual([]);
    delete process.env.SLACK_WEBHOOK_URL;
    expect(await run([503])).toMatch(/^not delivered .*no SLACK_WEBHOOK_URL/);
  });

  it("SEQ-14: called by anyone else, refused before any probe runs, with or without the secret set", async () => {
    site = { status: 500, body: "boom" };
    db = { status: 200, body: '[{"id":"x"}]' };
    const probes = vi.spyOn(globalThis, "fetch");
    try {
      expect((await call({ "user-agent": "curl/8" })).http).toBe(401);
      expect((await call({ "user-agent": "curl/8", authorization: "Bearer " })).http).toBe(401);
      process.env.CRON_SECRET = "cs";
      expect((await call({ "user-agent": "vercel-cron/1.0" })).http).toBe(401);
      expect(probes).not.toHaveBeenCalled();
      expect(alerts).toEqual([]);
    } finally {
      probes.mockRestore();
    }
  });

  it("SEQ-14: before the secret exists the watch still runs, and a copied user agent cannot start run after run", async () => {
    site = { status: 200, body: "<html></html>" };
    db = { status: 200, body: '[{"id":"x"}]' };
    const probes = vi.spyOn(globalThis, "fetch");
    const now = vi.spyOn(Date, "now");
    try {
      expect((await call()).json.status).toBe("up");
      const first = probes.mock.calls.length;
      expect(first).toBeGreaterThan(0);
      const again = await call();
      expect(again.json).toMatchObject({ status: "up", alerted: expect.stringMatching(/^no: repeated/) });
      expect(probes.mock.calls.length).toBe(first);
      // Vercel's next call, 10 minutes later, is a real run.
      const later = performance.timeOrigin + performance.now() + 10 * 60_000;
      now.mockReturnValue(later);
      await call();
      expect(probes.mock.calls.length).toBeGreaterThan(first);
    } finally {
      probes.mockRestore();
      now.mockRestore();
    }
  });

  it("with CRON_SECRET set, a call without it is refused", async () => {
    process.env.CRON_SECRET = "cs";
    site = { status: 200, body: "<html></html>" };
    db = { status: 200, body: '[{"id":"x"}]' };
    expect((await call({ "user-agent": "vercel-cron/1.0" })).http).toBe(401);
    expect((await call({ authorization: "Bearer cs" })).http).toBe(200);
  });
});

/**
 * OFF-GITHUB UPTIME HEARTBEAT (docs/OPEN.md Q936, owner 2026-10-07).
 *
 * WHY. .github/workflows/uptime.yml asks "is prod answering?" on an every-10-minute cron,
 * but GitHub throttles scheduled workflows: its last 40 scheduled runs
 * (2026-09-28 16:49Z .. 2026-10-06 19:05Z) were 164-558 minutes apart, and
 * prod had no heartbeat of its own. An outage could go unseen for nine hours.
 *
 * WHAT. A Vercel Cron (vercel.json `crons`, every 10 minutes; Vercel Pro, no
 * extra cost) calls this function, which runs the SAME check as uptime.yml
 * (scripts/lib/uptimeProbe.mjs: the site, the jobs list, the Declutter list and
 * sign-in all answer; two consecutive failed rounds before "down"). On `down` it posts a CRITICAL alert to #ops-alerts through the
 * slack-ops-alert edge function. The edge function records its ops-ledger row
 * with a 5 s timeout and posts to Slack regardless, so a dead database does
 * not silence the alert about it.
 *
 * WHEN SUPABASE ITSELF IS DOWN (BDQ-08) that function is down with it, so an
 * alert it did not take is posted straight to Slack from here, which needs
 * SLACK_WEBHOOK_URL in this Vercel project. If Vercel is down nothing here runs:
 * only a watcher outside both can tell anyone.
 *
 * Only `down` alerts. `empty` (a zero-row marketplace before launch, owner
 * 2026-10-02) is uptime.yml's WARNING ledger item already; paging it every 10
 * minutes from here would be noise. Recovery is not announced.
 *
 * WHO MAY TRIGGER AN ALERT. Vercel Cron calls with `user-agent: vercel-cron/1.0`
 * (and, when the project has CRON_SECRET, `Authorization: Bearer <it>`). Anyone
 * else is refused before any probe runs (SEQ-14, 2026-12-28: each run holds a
 * function for 20-90 s and probes the site and database three times). With
 * CRON_SECRET set, only the secret counts. Without it the user agent does, which
 * a stranger can copy, so the watch never goes dark waiting for the secret, but a
 * copied one gets the last answer back instead of a new run for 5 minutes.
 *
 * ENV (existing Vercel production variables only, owner 2026-10-07):
 *   SUPABASE_URL | VITE_SUPABASE_URL
 *   SUPABASE_PUBLISHABLE_KEY | VITE_SUPABASE_PUBLISHABLE_KEY | SUPABASE_ANON_KEY  (the probe)
 *   SUPABASE_SECRET_KEY, then SUPABASE_SERVICE_ROLE_KEY  (slack-ops-alert accepts either;
 *     the first answered 401 is retried with the second)
 *   SLACK_WEBHOOK_URL (the #ops-alerts webhook, same value as the Supabase secret; only used when slack-ops-alert fails)
 *   CRON_SECRET (set it: Vercel then sends it with every cron call by itself)
 */
import { runUptime, EMPTY_IS_WARNING_BEFORE_LAUNCH } from "../scripts/lib/uptimeProbe.mjs";

const SITE_URL = "https://www.louisianahelpr.com/";
/** Two alert routes after a 70 s worst-case check must still fit vercel.json's maxDuration (90 s). */
const ALERT_TIMEOUT_MS = 9_000;

type Verdict = { status: string; summary: string };

function env(...names: string[]): string {
  for (const n of names) {
    const v = process.env[n];
    if (v) return v;
  }
  return "";
}

/** One critical alert: through slack-ops-alert (which also files it), or straight to Slack when that fails. */
export async function alertDown(summary: string): Promise<string> {
  const viaSupabase = await alertThroughSupabase(summary);
  if (viaSupabase.startsWith("sent")) return viaSupabase;
  const direct = await alertSlackDirectly(summary);
  // Never silent: Vercel's function log keeps this line.
  if (!direct.startsWith("sent")) console.error(`uptime-heartbeat: the DOWN alert was not delivered (slack-ops-alert: ${viaSupabase}; Slack: ${direct})`);
  return direct.startsWith("sent") ? `${direct}; slack-ops-alert: ${viaSupabase}` : `not delivered (slack-ops-alert: ${viaSupabase}; Slack: ${direct})`;
}

async function alertSlackDirectly(summary: string): Promise<string> {
  const hook = env("SLACK_WEBHOOK_URL");
  if (!hook) return "no SLACK_WEBHOOK_URL in this environment";
  try {
    const res = await fetch(hook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `:rotating_light: Prod is DOWN (Vercel uptime heartbeat, straight to Slack because Supabase did not take the alert)\n${summary}\n${SITE_URL}` }),
      signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
    });
    return res.ok ? `sent straight to Slack (HTTP ${res.status})` : `HTTP ${res.status}`;
  } catch (e) {
    // Not swallowed: alertDown logs and returns the reason. Never the message: a fetch error can quote the webhook URL.
    return e instanceof Error ? e.name : "fetch failed";
  }
}

async function alertThroughSupabase(summary: string): Promise<string> {
  const base = env("SUPABASE_URL", "VITE_SUPABASE_URL").replace(/\/+$/, "");
  const keys = [env("SUPABASE_SECRET_KEY"), env("SUPABASE_SERVICE_ROLE_KEY")].filter(Boolean);
  if (!base || !keys.length) return "no SUPABASE_URL or service key in this environment";
  const body = JSON.stringify({
    kind: "custom",
    severity: "critical",
    title: "Prod is DOWN (Vercel uptime heartbeat)",
    message: summary,
    fields: { source: "Vercel Cron → /api/uptime-heartbeat (every 10 min)", site: SITE_URL },
  });
  let last = "";
  for (const key of keys) {
    try {
      const res = await fetch(`${base}/functions/v1/slack-ops-alert`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
      });
      if (res.ok) return `sent (HTTP ${res.status})`;
      last = `HTTP ${res.status}`;
      if (res.status !== 401) break; // only a refused key is worth the other key
    } catch (e) {
      // Not swallowed: the reason is kept in `last` and returned.
      last = e instanceof Error ? e.message : "fetch failed";
      break;
    }
  }
  return last;
}

/** The last run in this instance. Only read while CRON_SECRET is missing; Vercel's own calls are 10 minutes apart. */
let last: { at: number; verdict: Promise<Verdict> } | null = null;
const SAME_ANSWER_MS = 5 * 60_000;

const answer = (verdict: Verdict, alerted: string): Response =>
  new Response(JSON.stringify({ status: verdict.status, summary: verdict.summary, alerted }), {
    status: verdict.status === "down" ? 503 : 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export default {
  async fetch(request: Request): Promise<Response> {
    const secret = process.env.CRON_SECRET;
    const auth = request.headers.get("authorization") ?? "";
    const vercelCron = (request.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
    if (secret ? auth !== `Bearer ${secret}` : !vercelCron) {
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "content-type": "application/json" } });
    }
    if (!secret) {
      console.warn("uptime-heartbeat: CRON_SECRET is not set; trusting the caller's user agent");
      if (last && Date.now() - last.at < SAME_ANSWER_MS) {
        const seen = await last.verdict;
        return answer(seen, "no: repeated within 5 minutes");
      }
    }
    const gap = Number(process.env.UPTIME_ROUND_GAP_MS ?? 20_000);
    const run: Promise<Verdict> = runUptime({
      siteUrl: SITE_URL,
      supabaseUrl: env("SUPABASE_URL", "VITE_SUPABASE_URL"),
      key: env("SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY"),
      rounds: 3,
      roundGapMs: Number.isFinite(gap) ? gap : 20_000,
      timeoutMs: 10_000,
      emptyIsWarning: EMPTY_IS_WARNING_BEFORE_LAUNCH,
      userAgent: "louisianahelpr-uptime-vercel/1",
      log: (line: string) => console.log(line),
    });
    last = { at: Date.now(), verdict: run };
    run.catch(() => { last = null; }); // a run that broke is not an answer; the caller of this run still gets the error
    const verdict = await run;
    const alerted = verdict.status === "down" ? await alertDown(verdict.summary) : "no";
    console.log(`uptime-heartbeat: ${verdict.summary} (alert: ${alerted})`);
    return answer(verdict, alerted);
  },
};

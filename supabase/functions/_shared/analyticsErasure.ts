/**
 * SEQ-08 (security audit 12-27): ask PostHog to erase the people whose accounts were deleted.
 *
 * public.analytics_erasures (20261228064000) is filled by a trigger on every deleted login. This drains it once a night
 * (cleanup-abandoned-accounts): POST /persons/bulk_delete/ with delete_events, then the rows go. PostHog only erases
 * what it stored before the request, so a row waits an hour first, for a phone still sending its last events.
 *
 * Needs two function secrets, which nobody had made when this was written:
 *   POSTHOG_PERSONAL_API_KEY   a personal API key with the one scope person:write
 *   POSTHOG_PROJECT_ID         the project's number
 * Without them nothing is erased and every run with somebody waiting reports a defect, so it cannot be forgotten.
 *
 * Its one import has none of its own, so a vitest loads it. Guard: src/test/analyticsErasure.test.ts.
 */
import { caughtMessage } from "./caughtMessage.ts";

type Fail = { message: string } | null;
export interface ErasureClient {
  from(table: "analytics_erasures"): {
    select(cols: "user_id, attempts"): {
      lt(col: "requested_at", v: string): {
        order(col: "requested_at", o: { ascending: boolean }): { limit(n: number): PromiseLike<{ data: { user_id: string; attempts: number }[] | null; error: Fail }> };
      };
    };
    delete(): { in(col: "user_id", ids: string[]): { select(cols: "user_id"): PromiseLike<{ data: { user_id: string }[] | null; error: Fail }> } };
    update(v: { attempts: number; last_error: string }): { eq(col: "user_id", id: string): PromiseLike<{ error: Fail }> };
  };
}

export interface ErasureResult {
  waiting: number;
  erased: number;
  failures: string[];
}

/** PostHog takes at most 1,000 ids in one call. */
const BATCH = 500;
/** The private API's host; us.i.posthog.com only takes events. */
const HOST = "https://us.posthog.com";

/** Never throws. */
export async function drainAnalyticsErasures(
  client: ErasureClient,
  opts: { key: string | undefined; projectId: string | undefined; dryRun?: boolean; now?: () => number; fetchImpl?: typeof fetch },
): Promise<ErasureResult> {
  const out: ErasureResult = { waiting: 0, erased: 0, failures: [] };
  const before = new Date((opts.now ?? Date.now)() - 60 * 60 * 1000).toISOString();
  try {
    const { data, error } = await client.from("analytics_erasures").select("user_id, attempts")
      .lt("requested_at", before).order("requested_at", { ascending: true }).limit(BATCH);
    // Before db-deploy adds the table there is nobody in it.
    if (error) {
      if (!/analytics_erasures/.test(error.message) || !/does not exist|schema cache/i.test(error.message)) out.failures.push(`read: ${error.message}`);
      return out;
    }
    const rows = data ?? [];
    out.waiting = rows.length;
    if (!rows.length || opts.dryRun) return out;
    if (!opts.key || !opts.projectId) {
      out.failures.push(`${rows.length} deleted account(s) still have a PostHog profile: POSTHOG_PERSONAL_API_KEY (scope person:write) and POSTHOG_PROJECT_ID are not both set`);
      return out;
    }
    const ids = rows.map((r) => r.user_id);
    const why = await askPostHog(ids, opts.key, opts.projectId, opts.fetchImpl ?? fetch);
    if (why) {
      out.failures.push(why);
      for (const r of rows) {
        const { error: noteErr } = await client.from("analytics_erasures").update({ attempts: r.attempts + 1, last_error: why.slice(0, 300) }).eq("user_id", r.user_id);
        if (noteErr) { out.failures.push(`could not note the failed try: ${noteErr.message}`); break; }
      }
      return out;
    }
    const gone = await client.from("analytics_erasures").delete().in("user_id", ids).select("user_id");
    if (gone.error) out.failures.push(`erased at PostHog but still queued here: ${gone.error.message}`);
    out.erased = gone.data?.length ?? 0;
    return out;
  } catch (e) {
    // Not swallowed: the caller records every failure here as a defect of the nightly run, which alerts.
    out.failures.push(caughtMessage(e));
    return out;
  }
}

/** Null when PostHog accepted every id, otherwise what went wrong (never the key). */
async function askPostHog(ids: string[], key: string, projectId: string, fetchImpl: typeof fetch): Promise<string | null> {
  const res = await fetchImpl(`${HOST}/api/projects/${encodeURIComponent(projectId)}/persons/bulk_delete/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ distinct_ids: ids, delete_events: true, delete_recordings: true }),
  });
  if (!res.ok) return `PostHog refused the erasure: HTTP ${res.status}`;
  // Someone who never opened the site signed in is not known to PostHog: fewer found than asked is fine, errors are not.
  const body = (await res.json().catch(() => null)) as { deletion_errors?: unknown } | null;
  const errors = body?.deletion_errors;
  const n = Array.isArray(errors) ? errors.length : typeof errors === "number" ? errors : 0;
  return n > 0 ? `PostHog could not erase ${n} of ${ids.length} people` : null;
}

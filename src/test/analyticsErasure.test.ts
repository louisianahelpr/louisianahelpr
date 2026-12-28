/**
 * SEQ-07 and SEQ-08 (security audit 12-27): PostHog is given the member's id and never their email address, and a
 * deleted account is erased there too, or the nightly run says loudly that it was not.
 *
 * @mutate src/hooks/useLoginTracking.ts |     identifyUser(userId, { email_verified: emailVerified }); |     identifyUser(userId, { email: userId, email_verified: emailVerified });
 * @mutate supabase/functions/_shared/analyticsErasure.ts |     if (!opts.key \|\| !opts.projectId) { |     if (!opts.key \|\| !opts.projectId) return out; if (false) {
 * @mutate supabase/functions/_shared/analyticsErasure.ts |   if (!res.ok) return `PostHog refused the erasure: HTTP ${res.status}`; |
 * @mutate supabase/functions/_shared/analyticsErasure.ts |   return n > 0 ? | return n > 1e9 ?
 * @mutate supabase/functions/cleanup-abandoned-accounts/index.ts |     for (const f of analytics.failures) defects.record(`analytics erasure: ${f}`); |
 * @mutate supabase/migrations/20261228064000_analytics_erasures.sql |   BEFORE DELETE ON auth.users |   BEFORE UPDATE ON auth.users
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drainAnalyticsErasures, type ErasureClient } from "../../supabase/functions/_shared/analyticsErasure";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { walkSource } from "./helpers/walkSource";

const IDS = ["u1", "u2"];
function fake(over: { readError?: string } = {}) {
  const state = { queue: [...IDS], notes: [] as { id: string; attempts: number; last_error: string }[] };
  const client = {
    from: () => ({
      select: () => ({ lt: () => ({ order: () => ({ limit: async () => over.readError ? { data: null, error: { message: over.readError } } : { data: state.queue.map((user_id) => ({ user_id, attempts: 1 })), error: null } }) }) }),
      delete: () => ({ in: (_c: string, ids: string[]) => ({ select: async () => { state.queue = state.queue.filter((i) => !ids.includes(i)); return { data: ids.map((user_id) => ({ user_id })), error: null }; } }) }),
      update: (v: { attempts: number; last_error: string }) => ({ eq: async (_c: string, id: string) => { state.notes.push({ id, ...v }); return { error: null }; } }),
    }),
  } as unknown as ErasureClient;
  return { state, client };
}
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
const SET = { key: "phx_secret", projectId: "123" };

describe("the nightly erasure", () => {
  it("asks PostHog to erase each person and their events, then forgets them here", async () => {
    const { state, client } = fake();
    const fetchImpl = answer(202, { persons_found: 1, persons_queued_for_deletion: 1, deletion_errors: [] });
    expect(await drainAnalyticsErasures(client, { ...SET, fetchImpl })).toEqual({ waiting: 2, erased: 2, failures: [] });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://us.posthog.com/api/projects/123/persons/bulk_delete/");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ distinct_ids: IDS, delete_events: true, delete_recordings: true });
    expect(state.queue).toEqual([]);
  });
  it.each([[{ key: undefined, projectId: "123" }], [{ key: "phx", projectId: undefined }]])("without a key or a project it is loud and keeps everyone: %o", async (env) => {
    const { state, client } = fake();
    const fetchImpl = answer(202, {});
    const r = await drainAnalyticsErasures(client, { ...env, fetchImpl });
    expect(r.failures.join()).toMatch(/2 deleted account\(s\).*POSTHOG_PERSONAL_API_KEY.*POSTHOG_PROJECT_ID/);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(state.queue).toEqual(IDS);
  });
  it.each([["refused", 403, {}, /HTTP 403/], ["partly failed", 202, { deletion_errors: [{ id: "u2" }] }, /could not erase 1 of 2/]])("%s: kept for tomorrow, noted, no key in the message", async (_n, status, body, why) => {
    const { state, client } = fake();
    const r = await drainAnalyticsErasures(client, { ...SET, fetchImpl: answer(status, body) });
    expect(r.failures.join()).toMatch(why);
    expect(r.failures.join()).not.toContain(SET.key);
    expect(state.queue).toEqual(IDS);
    expect(state.notes.map((n) => [n.id, n.attempts])).toEqual([["u1", 2], ["u2", 2]]);
  });
  it("a rehearsal asks for nothing; a missing table (before the migration) is quiet; any other read error is not", async () => {
    const fetchImpl = answer(202, {});
    expect((await drainAnalyticsErasures(fake().client, { ...SET, dryRun: true, fetchImpl })).failures).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await drainAnalyticsErasures(fake({ readError: "Could not find the table 'public.analytics_erasures' in the schema cache" }).client, SET)).failures).toEqual([]);
    expect((await drainAnalyticsErasures(fake({ readError: "permission denied" }).client, SET)).failures).toHaveLength(1);
  });
  it("runs in the nightly cleanup, and a failure there is a defect of the run", () => {
    const fn = blankComments(readFileSync("supabase/functions/cleanup-abandoned-accounts/index.ts", "utf8"));
    expect(fn).toContain("await drainAnalyticsErasures(");
    expect(fn).toContain("for (const f of analytics.failures) defects.record(");
  });
  it("every deleted login is queued by the database, whichever way it was deleted, and members cannot read the queue", () => {
    const sql = blankSqlComments(readFileSync("supabase/migrations/20261228064000_analytics_erasures.sql", "utf8"));
    expect(sql).toMatch(/CREATE TRIGGER zz_queue_analytics_erasure\s+BEFORE DELETE ON auth\.users/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON public\.analytics_erasures FROM PUBLIC, anon, authenticated/);
  });
});

describe("PostHog never gets an email address", () => {
  it("no call that identifies a person names one", () => {
    const files = walkSource([join(process.cwd(), "src")]).filter((f) => !/\.test\.tsx?$/.test(f));
    const calls: string[] = [];
    for (const f of files) {
      const raw = readFileSync(f, "utf8");
      if (!/identifyUser|identifyInPostHog|setPersonProperties|posthog\.(?:identify|people|register)/.test(raw)) continue;
      const code = blankComments(raw);
      for (const m of code.matchAll(/\b(?:identifyUser|identifyInPostHog|posthog\.identify|setPersonProperties|posthog\.register|posthog\.people\.set)\(([^;]*)\);/g)) calls.push(m[1]);
    }
    expect(calls.length).toBeGreaterThan(3);
    expect(calls.filter((c) => /\bemail\b(?!_)|full_?name|phone/i.test(c))).toEqual([]);
  });
});

/**
 * Fix queue 1203, packet Q4-111 (edge half, second pass).
 *
 * FTU-0119: come-back-emails sends a member's note in their language. claim_come_back_emails returns
 * profiles.language (migration 20261204071144); a Spanish member gets the Spanish subject and template.
 * FTU-0118: one track for a newcomer. Day 3 is one email (the SQL half, PGlite proof
 * comeBackSpanishOneDay3Email.pglite.mjs), and the day 7 tips email does not go to a member who was sent the
 * come-back note (they had not come back); the day 10 note is their last.
 *
 * Runs the REAL function sources through the edge harness; Supabase and email are doubled.
 *
 * @mutate supabase/functions/come-back-emails/index.ts |         const lang = comeBackLang(m.language); |         const lang = comeBackLang(null);
 * @mutate supabase/functions/engagement-automations/index.ts |       if (onComeBackTrack.has(user.user_id)) continue |       if (false) continue
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { emailRenders, resetEmailMocks } from "../edge/mocks/email";
import { COME_BACK_COPY, COME_BACK_COPY_ES } from "../../../supabase/functions/_shared/comeBackEmail";

const CRON = "cron-secret";
type Payload = Record<string, unknown>;
const sent = () =>
  (scenario.rpcCalls ?? []).filter((c) => c.name === "enqueue_email").map((c) => (c.args as { payload: Payload }).payload);
const rendered = () => emailRenders as { type: { name: string }; props: Record<string, unknown> }[];

describe("FTU-0119: come-back notes go out in the member's language", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEmailMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET: CRON });
    scenario.rpc.claim_come_back_emails = (a?: unknown) =>
      (a as { p_step: number }).p_step === 1
        ? [
            { user_id: "u-1", email: "ana@gmail.com", full_name: "Ana Pérez", language: "es" },
            { user_id: "u-2", email: "pat@gmail.com", full_name: "Pat Smith", language: "en" },
          ]
        : [{ user_id: "u-3", email: "luis@gmail.com", full_name: "Luis R.", language: "es" }];
    scenario.rpc.enqueue_email = 1;
    scenario.writeSelectRows.come_back_email_sends = [{ user_id: "u-1" }];
  });
  afterEach(() => resetEnv());

  it("FTU-0119: a Spanish member gets the Spanish subject and template; an English member the English one", async () => {
    const fn = await loadEdgeFunction("come-back-emails");
    const res = await fn.fetch(fn.request({ url: "https://edge.test/come-back-emails", headers: { Authorization: `Bearer ${CRON}` }, body: {} }));
    expect(res.status).toBe(200);
    expect(sent().map((p) => [p.to, p.subject])).toEqual([
      ["ana@gmail.com", COME_BACK_COPY_ES[1].subject],
      ["pat@gmail.com", COME_BACK_COPY[1].subject],
      ["luis@gmail.com", COME_BACK_COPY_ES[2].subject],
    ]);
    expect(rendered().map((e) => e.props.lang)).toEqual(["es", "en", "es"]);
  });
});

const EIGHT_DAYS_AGO = new Date(Date.now() - 8 * 86_400_000).toISOString();

function seedDaySevenMember() {
  scenario.rpc.owner_daily_summary_stats = {
    new_users: 0, jobs_posted: 0, items_posted: 0, jobs_completed: 0, items_sold: 0, sales_cents: 0,
    open_reports: 0, failed_payouts: 0, member_errors: 0, members_with_errors: 0, top_sources: [],
    job_fee_revenue: 0,
  };
  scenario.reads.suppressed_emails = { rows: [] };
  scenario.reads.notification_preferences = { rows: [] };
  scenario.reads.profiles = {
    rows: [],
    selectOverrides: [
      {
        includes: "drip_step",
        result: {
          rows: [{ user_id: "user-1", full_name: "Dana", email: "dana@example.com", drip_step: 0, last_drip_at: null, created_at: EIGHT_DAYS_AGO }],
        },
      },
      { includes: "approval_email_count", result: { rows: [] } },
    ],
  };
  scenario.reads.user_roles = { rows: [] };
  scenario.reads.jobs = { rows: [] };
  scenario.reads.messages = { rows: [] };
  scenario.reads.reports = { rows: [] };
}

describe("FTU-0118: no day 7 tips for a member on the come-back track", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetSharedMocks();
    resetEmailMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET: CRON });
    seedDaySevenMember();
  });
  afterEach(() => resetEnv());

  const run = async () => {
    const fn = await loadEdgeFunction("engagement-automations");
    const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON}` } }));
    return { res, body: JSON.parse(await res.text()) as Record<string, unknown> };
  };

  it("FTU-0118: a member who was sent the come-back note (days ago, not in the last 20 hours) gets no tips email", async () => {
    // The 20-hour list (claimed_at filter) is empty; the come-back track list (email_step = 1, any time) has them.
    scenario.reads.come_back_email_sends = {
      rows: [],
      eqOverrides: [{ column: "email_step", value: 1, result: { rows: [{ user_id: "user-1" }] } }],
    };
    const { res, body } = await run();
    expect(res.status).toBe(200);
    expect(body.drip).toBe(0);
    expect(rendered().filter((e) => e.type.name === "WelcomeDripStep3Email")).toHaveLength(0);
  });

  it("FTU-0118: a member never sent the note still gets the day 7 tips", async () => {
    scenario.reads.come_back_email_sends = { rows: [] };
    const { res, body } = await run();
    expect(res.status).toBe(200);
    expect(body.drip).toBe(1);
    expect(rendered().map((e) => e.type.name)).toContain("WelcomeDripStep3Email");
  });

  it("FTU-0118: the come-back track list unreadable: nothing is mailed (fails closed)", async () => {
    scenario.reads.come_back_email_sends = {
      rows: [],
      eqOverrides: [{ column: "email_step", value: 1, result: { error: { message: "permission denied" } } }],
    };
    const { res } = await run();
    expect(res.status).toBe(503);
    expect(sent()).toHaveLength(0);
  });
});

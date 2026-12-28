/**
 * SET-07 (settings audit 12-27): "Confirm you'll be there" is "Always on" in Settings, but with "Changes to my jobs"
 * email off (or every email off) and no push, it reached nobody and the job went to someone else. Runs the real
 * send-notification-email: an always-on job reminder is emailed whatever its own switch says; with every email off,
 * only when no push can reach the member. Nothing else gets past a switch.
 *
 * Red before (origin/main 06372e872f): every "is emailed" case answered { skipped: true, reason: "email_disabled" }.
 *
 * @mutate supabase/functions/send-notification-email/index.ts |     if (heldBack && !sendAnyway) { |     if (heldBack) {
 * @mutate supabase/functions/send-notification-email/index.ts |       && (!masterOff \|\| !(await pushReachesMember(supabase, user_id, prefs))) | \n
 * @mutate supabase/functions/send-notification-email/index.ts |   return !error && data === true |   return true
 * @mutate supabase/functions/send-notification-email/index.ts |   if (prefs.push_enabled !== true) return false | \n
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { resetEmailMocks } from "./mocks/email";

async function emailed(prefs: Record<string, unknown>, opts: { reminder?: boolean; device?: boolean } = {}): Promise<boolean> {
  scenario.reads.notification_preferences = { rows: [{ user_id: "real-user-1", push_enabled: true, email_enabled: true, email_job_updates: true, ...prefs }] };
  scenario.reads.push_tokens = { rows: opts.device ? [{ id: "t1" }] : [] };
  scenario.rpc.always_on_job_reminder = opts.reminder !== false;
  const fn = await loadEdgeFunction("send-notification-email");
  const res = await fn.fetch(fn.request({
    headers: { Authorization: "Bearer service-key" },
    body: { user_id: "real-user-1", title: "Confirm you'll be there", message: "Tap Confirm.", type: "job_updates", link: "/jobs?job=1" },
  }));
  const body = (await res.json()) as { skipped?: boolean; reason?: string };
  if (body.skipped) expect(body.reason).toBe("email_disabled");
  return body.skipped !== true;
}

beforeEach(() => {
  resetEnv();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", RESEND_API_KEY: "re_test" });
  scenario.rpc.notification_crosses_seed_boundary = false;
  scenario.reads.profiles = { rows: [{ email: "real.user@gmail.com", full_name: "Real User" }] };
  scenario.reads.suppressed_emails = { rows: [] };
});

describe("SET-07: a must-have job reminder keeps a way to reach the person", () => {
  it("is emailed with Changes to my jobs email off, as push already does", async () => {
    expect(await emailed({ email_job_updates: false }, { device: true })).toBe(true);
  });
  it("is emailed with every email off when push is off too, or on with no phone or browser", async () => {
    expect(await emailed({ email_enabled: false, push_enabled: false }, { device: true })).toBe(true);
    expect(await emailed({ email_enabled: false }, { device: false })).toBe(true);
  });
  it("is not emailed with every email off while push reaches them", async () => {
    expect(await emailed({ email_enabled: false }, { device: true })).toBe(false);
  });
  it("any other notice still stops at the member's switches", async () => {
    expect(await emailed({ email_job_updates: false }, { reminder: false })).toBe(false);
    expect(await emailed({ email_enabled: false, push_enabled: false }, { reminder: false })).toBe(false);
  });
  it("when it can't be told, the switch decides", async () => {
    scenario.rpcErrors!.always_on_job_reminder = { code: "PGRST202", message: "not deployed" };
    expect(await emailed({ email_job_updates: false })).toBe(false);
  });
});

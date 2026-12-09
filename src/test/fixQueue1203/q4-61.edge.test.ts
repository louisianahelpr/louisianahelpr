/**
 * Fix queue 1203, Q4-61 (edge half): create-notification's "Send a test" result.
 *
 * JOB-611: the self-test reported push "queued" whenever a device existed, so a member with Push off or inside quiet
 * hours was told the push went out. It now reads push_enabled / quiet hours for the self-test and says which held it.
 *
 * @mutate supabase/functions/create-notification/index.ts |       } else if (pushPrefs && pushPrefs.push_enabled === false) { |       } else if (false) {
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { resetStripeMock } from "../edge/mocks/stripe";

const ME = "11111111-1111-4111-8111-111111111111";

async function sendTest() {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", PUBLISHABLE_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key" });
  scenario.authUser = { id: ME, email: "me@test.dev" };
  const fn = await loadEdgeFunction("create-notification");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body: { user_id: ME, template: "test" } }));
  expect(res.status).toBe(200);
  return (await res.json()) as { channels: { push: { status: string; devices: number; reason?: string; until?: string } } };
}

beforeEach(() => {
  resetSupabaseMock();
  resetSharedMocks();
  resetStripeMock();
  resetEnv();
  scenario.reads.push_tokens = { count: 1 };
  scenario.reads.push_subscriptions = { count: 0 };
});

describe("JOB-611: Send a test", () => {
  it("JOB-611: Push off is reported as skipped (push_off), not queued", async () => {
    scenario.reads.notification_preferences = { rows: [{ push_enabled: false, quiet_start: null, quiet_end: null }] };
    const body = await sendTest();
    expect(body.channels.push).toMatchObject({ status: "skipped", reason: "push_off", devices: 1 });
  });

  it("JOB-611: quiet hours are reported with the time they end", async () => {
    scenario.reads.notification_preferences = { rows: [{ push_enabled: true, quiet_start: "00:00:00", quiet_end: "23:59:00" }] };
    const body = await sendTest();
    expect(body.channels.push).toMatchObject({ status: "skipped", reason: "quiet_hours", until: "23:59" });
  });

  it("JOB-611: with Push on and no quiet hours it is still queued to the devices", async () => {
    scenario.reads.notification_preferences = { rows: [{ push_enabled: true, quiet_start: null, quiet_end: null }] };
    const body = await sendTest();
    expect(body.channels.push).toMatchObject({ status: "queued", devices: 1 });
  });
});

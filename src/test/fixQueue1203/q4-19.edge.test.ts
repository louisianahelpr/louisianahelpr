/**
 * Fix queue 1203, packet Q4-19 (edge half). JOB-543 / FTU-0492: create-notification's "Send a test" answer counted
 * only push_tokens (phones), so a member whose browser gets pushes (push_subscriptions, which send-push-notification
 * also sends to) was told "No device is registered for push." It now counts both.
 *
 * Runs the REAL create-notification source through the edge harness; Supabase is doubled.
 *
 * @mutate supabase/functions/create-notification/index.ts |     const pushDevices = (nativeDevices ?? 0) + (webDevices ?? 0); |     const pushDevices = (nativeDevices ?? 0);
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { resetStripeMock } from "../edge/mocks/stripe";

const ME = "00000000-0000-4000-8000-0000000000c1";

async function sendTest() {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", PUBLISHABLE_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key" });
  const fn = await loadEdgeFunction("create-notification");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body: { user_id: ME, template: "test" } }));
  expect(res.status).toBe(200);
  return (await res.json()) as { channels: { push: { status: string; devices: number; reason?: string } } };
}

describe("JOB-543: the test send counts browsers as push devices", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: true }))));
    scenario.rpc.has_role = false;
    scenario.rpc.notification_crosses_seed_boundary = false;
    scenario.authUser = { id: ME };
  });
  afterEach(() => vi.unstubAllGlobals());

  it("JOB-543: a browser-only member is queued, not told no device is registered", async () => {
    scenario.reads.push_tokens = { rows: [], count: 0 };
    scenario.reads.push_subscriptions = { rows: [], count: 1 };
    const body = await sendTest();
    expect(body.channels.push).toEqual({ status: "queued", devices: 1 });
    const asked = scenario.readQueries.filter((q) => q.table === "push_subscriptions");
    expect(asked.length).toBeGreaterThan(0);
    expect(asked[0].filters.some((f) => f.op === "eq" && f.column === "user_id" && f.value === ME)).toBe(true);
  });

  it("JOB-543: phones and browsers add up; none at all still says no_registered_devices", async () => {
    scenario.reads.push_tokens = { rows: [], count: 2 };
    scenario.reads.push_subscriptions = { rows: [], count: 1 };
    expect((await sendTest()).channels.push.devices).toBe(3);
    scenario.reads.push_tokens = { rows: [], count: 0 };
    scenario.reads.push_subscriptions = { rows: [], count: 0 };
    expect((await sendTest()).channels.push).toEqual({ status: "skipped", devices: 0, reason: "no_registered_devices" });
  });
});

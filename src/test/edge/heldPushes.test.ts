/**
 * FTU-0583: a push that falls in quiet hours is held for the end of them, not dropped, and the one that comes after them
 * is sent. The database half (once, and not when it is no use) is proven in src/test/pglite/heldPushes.pglite.mjs.
 *
 * Red before (origin/main 12fcd949bd): hold_push_for_quiet_hours was never called, and the later push was skipped too.
 *
 * @mutate supabase/functions/send-push-notification/index.ts |     if (payload.notification_id) {\n      const { data, error } = await supabase.rpc( |     if (false) {\n      const { data, error } = await supabase.rpc(
 * @mutate supabase/functions/send-push-notification/index.ts | payload.must_reach !== true && payload.after_quiet_hours !== true && | payload.must_reach !== true &&
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const ME = "11111111-1111-4111-8111-111111111111";
const NOTICE = "22222222-2222-4222-8222-222222222222";
let toApple = 0;

beforeEach(() => {
  resetEnv();
  resetSupabaseMock();
  resetSharedMocks();
  toApple = 0;
  const p8 = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    APNS_KEY_ID: "KEY1234567", APNS_TEAM_ID: "TEAM123456", APNS_BUNDLE_ID: "com.test", APNS_AUTH_KEY: p8,
  });
  vi.stubGlobal("fetch", async (url: string) => {
    if (new URL(String(url)).hostname.endsWith(".push.apple.com")) toApple += 1;
    return new Response("{}", { status: 200 });
  });
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T08:00:00Z") }); // 2 AM in Louisiana
  scenario.reads.notification_preferences = { rows: [{ user_id: ME, push_enabled: true, quiet_start: "22:00:00", quiet_end: "07:00:00" }] };
  scenario.reads.push_tokens = { rows: [{ id: "t1", token: "abc", platform: "ios" }] };
  scenario.reads.profiles = { rows: [{ language: "en" }] };
  scenario.reads.messages = { rows: [] };
  scenario.reads.notifications = { rows: [], count: 0 };
  scenario.rpc.hold_push_for_quiet_hours = "held";
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function push(extra: Record<string, unknown> = {}) {
  const fn = await loadEdgeFunction("send-push-notification");
  const res = await fn.fetch(fn.request({
    headers: { Authorization: "Bearer service-key" },
    body: { user_id: ME, title: "New job offer", body: "x", link: "/jobs/1", thread_id: "new_offers", notification_id: NOTICE, ...extra },
  }));
  expect(res.status).toBe(200);
  return (await res.json()) as { sent: number; skipped?: string; held?: boolean };
}
const holds = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "hold_push_for_quiet_hours").map((c) => c.args);

describe("FTU-0583: quiet hours hold a push, they don't lose it", () => {
  it("in quiet hours the notice is held and nothing rings", async () => {
    expect(await push()).toMatchObject({ sent: 0, skipped: "quiet_hours", held: true });
    expect(holds()).toEqual([{ p_notification_id: NOTICE }]);
    expect(toApple).toBe(0);
  });

  it("an admin's own alert is held once too", async () => {
    expect(await push({ thread_id: "admin_alert", link: "/admin?tab=disputes" })).toMatchObject({ skipped: "quiet_hours", held: true });
    expect(holds()).toHaveLength(1);
  });

  it("the push sent when they end goes out and is not held again", async () => {
    expect(await push({ after_quiet_hours: true })).toMatchObject({ sent: 1 });
    expect(holds()).toEqual([]);
    expect(toApple).toBe(1);
  });

  it("a rental emergency never waits", async () => {
    expect(await push({ must_reach: true })).toMatchObject({ sent: 1 });
    expect(holds()).toEqual([]);
  });

  it("the database not answering is said, never called held", async () => {
    scenario.rpcErrors = { hold_push_for_quiet_hours: { message: "not there yet", code: "PGRST202" } };
    expect(await push()).toMatchObject({ skipped: "quiet_hours", held: false });
  });

  it("a push that names no notice can't be held", async () => {
    expect(await push({ notification_id: undefined })).toMatchObject({ held: false });
    expect(holds()).toEqual([]);
  });
});

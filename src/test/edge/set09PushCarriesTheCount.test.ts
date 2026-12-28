/**
 * SET-09 (settings audit 12-27): the unread number was put on a copy that was never sent, so no iPhone push carried
 * aps.badge and a closed app's icon kept its old number. The NB-002 guard (pushCarriesServerBadge) only read words in
 * the file, so it stayed green. This one runs the real function and reads what goes to Apple.
 *
 * Red before (origin/main 06372e872f): aps.badge was undefined.
 *
 * @mutate supabase/functions/send-push-notification/index.ts | const devicePayload: PushPayload = { ...payload, ...deviceText } | const devicePayload: PushPayload = { ...payload, ...deviceText, badge: undefined }
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const ME = "11111111-1111-4111-8111-111111111111";
let toApple: Array<{ aps: { badge?: number } }> = [];

beforeEach(() => {
  resetEnv();
  resetSupabaseMock();
  resetSharedMocks();
  toApple = [];
  const p8 = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    APNS_KEY_ID: "KEY1234567", APNS_TEAM_ID: "TEAM123456", APNS_BUNDLE_ID: "com.test", APNS_AUTH_KEY: p8,
  });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (new URL(String(url)).hostname.endsWith(".push.apple.com")) toApple.push(JSON.parse(String(init?.body)) as (typeof toApple)[number]);
    return new Response("{}", { status: 200 });
  });
  scenario.reads.notification_preferences = { rows: [{ user_id: ME, push_enabled: true, quiet_start: null, quiet_end: null }] };
  scenario.reads.push_tokens = { rows: [{ id: "t1", token: "abc", platform: "ios" }] };
  scenario.reads.profiles = { rows: [{ language: "en" }] };
  scenario.reads.messages = { rows: [{ job_id: "j1", sender_id: "s1" }, { job_id: "j1", sender_id: "s1" }, { job_id: "j2", sender_id: "s1" }] };
  scenario.reads.notifications = { rows: [], count: 3 };
});
afterEach(() => vi.unstubAllGlobals());

describe("SET-09: an iPhone push carries the unread number", () => {
  it("two unread chats and three unread notices put 5 on the icon", async () => {
    const fn = await loadEdgeFunction("send-push-notification");
    const res = await fn.fetch(fn.request({
      headers: { Authorization: "Bearer service-key" },
      body: { user_id: ME, title: "New message", body: "Hi", link: "/messages/1", thread_id: "message" },
    }));
    expect(res.status, await res.clone().text()).toBe(200);
    expect(toApple).toHaveLength(1);
    expect(toApple[0].aps.badge).toBe(5);
  });
});

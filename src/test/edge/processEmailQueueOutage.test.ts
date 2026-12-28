/**
 * BDQ-05: when the email sender has trouble, the waiting emails wait and go out once each when it is back.
 *
 * The worker counted every read of a message as a try, so five failed runs (25 to 30 minutes) put every waiting
 * receipt and gift card email on the dead pile, which nothing sends again. This runs the real worker against an
 * in-memory queue and a sender that can be down, slow after taking the mail, or strict about one address, and that
 * keeps an idempotency key like Resend does (24 hours). What each kind of email is worth, how long it is kept and how
 * long it waits is SQL, proven in src/test/pglite/emailQueueOutage.pglite.mjs.
 *
 * @mutate supabase/functions/_shared/emailSendFailure.ts |   return "sender_down";\n} |   return "refused";\n}
 * @mutate supabase/functions/_shared/emailSendFailure.ts |   if (/api key/i.test(text)) return "sender_down"; |
 * @mutate supabase/functions/process-email-queue/index.ts |             idempotencyKey: payload.message_id ?? `${queue}-${msg.msg_id}`, |
 * @mutate supabase/functions/process-email-queue/index.ts |           if (senderTroubleInARow >= SENDER_DOWN_AFTER) { |           if (false) {
 * @mutate supabase/functions/process-email-queue/index.ts |           if (Date.now() > goodUntilMs && msg.lapse === 'old_news') { |           if (false) {
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { resetEmailMocks, sendWithResend } from "./mocks/email";
import { classifySendFailure } from "../../../supabase/functions/_shared/emailSendFailure";

interface Msg { msg_id: number; read_ct: number; message: Record<string, unknown>; good_until: string; lapse: string; refusals: number; hidden: boolean }
const failure = (status: number, message: string) => Object.assign(new Error(message), { status });

describe("process-email-queue while the sender has trouble", () => {
  let queue: Msg[];
  let dead: number[];
  /** What reached a person: one entry per delivered email. */
  let delivered: string[];
  let keys: Set<string>;
  let sender: (to: string) => "ok" | "down" | "took_it_then_timed_out" | Error;

  const put = (to: string, over: Partial<Msg> = {}) => {
    const msg_id = 100 + queue.length;
    queue.push({
      msg_id, read_ct: 0, refusals: 0, hidden: false, lapse: "dead", good_until: new Date(Date.now() + 86_400_000).toISOString(),
      message: { message_id: `m-${msg_id}`, to, subject: "Your receipt", html: "<p>hi</p>", text: "hi", label: "declutter_receipt" }, ...over,
    });
  };
  const run = async () => {
    for (const m of queue) m.hidden = false; // five minutes later
    const fn = await loadEdgeFunction("process-email-queue");
    const res = await fn.fetch(fn.request({ url: "https://edge.test/process-email-queue", headers: { Authorization: "Bearer cron-secret" }, body: {} }));
    return (await res.json()) as Record<string, unknown>;
  };

  beforeEach(() => {
    resetSupabaseMock(); resetSharedMocks(); resetEmailMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET: "cron-secret", RESEND_API_KEY: "re_test" });
    queue = []; dead = []; delivered = []; keys = new Set(); sender = () => "ok";
    scenario.reads.email_send_state = { rows: [{ retry_after_until: null, batch_size: 10, send_delay_ms: 0, auth_email_ttl_minutes: 15, transactional_email_ttl_minutes: 10080 }] };
    scenario.reads.email_send_log = { rows: [] };
    scenario.reads.profiles = { rows: [] };
    scenario.rpc.read_email_batch = (a?: unknown) => {
      const { queue_name, batch_size } = a as { queue_name: string; batch_size: number };
      if (queue_name !== "transactional_emails") return [];
      const batch = queue.filter((m) => !m.hidden).slice(0, batch_size);
      for (const m of batch) { m.hidden = true; m.read_ct++; }
      return batch.map((m) => ({ ...m }));
    };
    const drop = (id: number) => { queue = queue.filter((m) => m.msg_id !== id); return true; };
    scenario.rpc.delete_email = (a?: unknown) => drop((a as { message_id: number }).message_id);
    scenario.rpc.move_to_dlq = (a?: unknown) => { const id = (a as { message_id: number }).message_id; dead.push(id); drop(id); return id; };
    scenario.rpc.defer_email = (a?: unknown) => {
      const { message_id, refused } = a as { message_id: number; refused: boolean };
      const m = queue.find((x) => x.msg_id === message_id);
      return m ? (refused ? ++m.refusals : 1) : 0;
    };
    scenario.rpc.wake_waiting_emails = 0;
    scenario.rpc.note_email_queue_waiting = { waiting: 0 };
    sendWithResend.mockReset();
    sendWithResend.mockImplementation(async (_key: string, raw: unknown) => {
      const { to, idempotencyKey } = raw as { to: string; idempotencyKey?: string };
      const does = sender(to);
      if (does instanceof Error) throw does;
      if (does === "down") throw failure(503, "Resend API error [503]: service_unavailable");
      if (!idempotencyKey || !keys.has(idempotencyKey)) delivered.push(to);
      if (idempotencyKey) keys.add(idempotencyKey);
      if (does === "took_it_then_timed_out") throw failure(504, "Resend send timed out after 10000ms");
      return { id: "re_1" };
    });
  });
  afterEach(() => resetEnv());

  it.each([["10 minutes", 2], ["2 hours", 24], ["2 days", 576]])("down %s: nothing is thrown away, and each email goes out once when it is back", async (_name, runs) => {
    for (let i = 0; i < 12; i++) put(`member${i}@gmail.com`);
    sender = () => "down";
    // The two-day case plays its first and last hours; every run in between is the same run.
    for (let i = 0; i < Math.min(runs, 24); i++) {
      expect(await run()).toMatchObject({ processed: 0, stopped: "sender_down" });
    }
    expect(dead).toEqual([]);
    expect(queue).toHaveLength(12);
    sender = () => "ok";
    expect(await run()).toMatchObject({ processed: 12 });
    expect([...delivered].sort()).toEqual(Array.from({ length: 12 }, (_, i) => `member${i}@gmail.com`).sort());
    expect(queue).toEqual([]);
  });

  it("while it is down a run asks twice and stops, instead of trying every email", async () => {
    for (let i = 0; i < 30; i++) put(`member${i}@gmail.com`);
    sender = () => "down";
    await run();
    expect(sendWithResend).toHaveBeenCalledTimes(2);
  });

  it("a crash between sending and noting it sends one email, not two", async () => {
    put("buyer@gmail.com");
    const realDelete = scenario.rpc.delete_email;
    // The mail left, then the run died: no 'sent' row was written and the message is still in the queue.
    scenario.rpc.delete_email = { __rpcError: { message: "connection closed" } };
    await run();
    expect(queue).toHaveLength(1);
    scenario.rpc.delete_email = realDelete;
    await run();
    expect(sendWithResend).toHaveBeenCalledTimes(2);
    expect(delivered).toEqual(["buyer@gmail.com"]);
    expect(queue).toEqual([]);
  });

  it("a send that timed out after the sender took it is not sent again", async () => {
    put("buyer@gmail.com");
    sender = () => "took_it_then_timed_out";
    await run();
    sender = () => "ok";
    await run();
    expect(delivered).toEqual(["buyer@gmail.com"]);
    expect(queue).toEqual([]);
  });

  it("an address the sender refuses goes to the dead pile after three refusals, and holds nobody else up", async () => {
    put("broken@@gmail.com"); put("good@gmail.com");
    sender = (to) => (to.startsWith("broken") ? failure(422, "Resend API error [422]: validation_error Invalid `to` field") : "ok");
    await run();
    expect(delivered).toEqual(["good@gmail.com"]);
    await run();
    expect(dead).toEqual([]);
    await run();
    expect(dead).toEqual([100]);
  });

  it("old news is dropped on purpose and counted, never sent and never on the dead pile", async () => {
    put("late@gmail.com", { lapse: "old_news", good_until: new Date(Date.now() - 60_000).toISOString() });
    put("good@gmail.com");
    expect(await run()).toMatchObject({ processed: 1, dropped_old_news: 1 });
    expect(delivered).toEqual(["good@gmail.com"]);
    expect(dead).toEqual([]);
  });

  it("a receipt past its limit goes to the dead pile, where the owner is told", async () => {
    put("late@gmail.com", { good_until: new Date(Date.now() - 60_000).toISOString() });
    await run();
    expect(dead).toEqual([100]);
    expect(delivered).toEqual([]);
  });

  it("the waiting-mail check runs even while a cooldown holds the sender", async () => {
    scenario.reads.email_send_state = { rows: [{ retry_after_until: new Date(Date.now() + 3_600_000).toISOString(), batch_size: 10, send_delay_ms: 0, auth_email_ttl_minutes: 15, transactional_email_ttl_minutes: 10080 }] };
    expect(await run()).toMatchObject({ skipped: true });
    expect((scenario.rpcCalls ?? []).map((c) => c.name)).toContain("note_email_queue_waiting");
  });

  it("a database that has not got the new functions yet loses nothing", async () => {
    put("buyer@gmail.com");
    const missing = { __rpcError: { message: "not found", code: "PGRST202" } };
    Object.assign(scenario.rpc, { defer_email: missing, wake_waiting_emails: missing, note_email_queue_waiting: missing });
    sender = () => "down";
    expect(await run()).toMatchObject({ ok: true });
    sender = () => "ok";
    expect(await run()).toMatchObject({ ok: true, processed: 1 });
  });
});

describe("what a failed send means", () => {
  it.each([
    [failure(422, "Resend API error [422]: validation_error"), "refused"],
    [failure(400, "Resend API error [400]: validation_error Invalid `to`"), "refused"],
    [failure(400, "Resend API error [400]: validation_error API key is invalid"), "sender_down"],
    [failure(401, "Resend API error [401]: missing_api_key"), "sender_down"],
    [failure(403, "Resend API error [403]: validation_error The domain is not verified"), "sender_down"],
    [failure(409, "Resend API error [409]: invalid_idempotent_request"), "already_sent"],
    [failure(409, "Resend API error [409]: concurrent_idempotent_requests"), "sender_down"],
    [failure(429, "Resend API error [429]: daily_quota_exceeded"), "sender_down"],
    [failure(500, "Resend API error [500]: application_error"), "sender_down"],
    [failure(0, "Resend API error [0]: application_error Unable to fetch data"), "sender_down"],
    [new TypeError("fetch failed"), "sender_down"],
  ])("%s", (error, want) => expect(classifySendFailure(error)).toBe(want));
});

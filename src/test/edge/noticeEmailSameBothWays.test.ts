/**
 * BDQ-05: a notice email leaves through the queue, or straight from send-notification-email when the queue does not
 * answer. The queue may have taken it all the same, so both carry one idempotency key, and Resend sends one email only
 * while both ask for the SAME email under it. This sends one notice both ways and compares everything Resend is given.
 *
 * @mutate supabase/functions/send-notification-email/index.ts | html: markEmailLinks(html, emailPayload.template_name, getAppUrl(), 'html'), | html,
 * @mutate supabase/functions/send-notification-email/index.ts | text: markEmailLinks(text, emailPayload.template_name, getAppUrl(), 'text'), | text,
 * @mutate supabase/functions/send-notification-email/index.ts |           idempotencyKey: messageId, |
 * @mutate supabase/functions/send-notification-email/index.ts |           replyTo: SUPPORT_EMAIL, |
 * @mutate supabase/functions/send-notification-email/index.ts | ...(listHeaders ? { headers: listHeaders } : {}),\n        }) |         })
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { getAppUrl, resetSharedMocks } from "./mocks/shared";
import { renderEmail, resetEmailMocks, sendWithResend } from "./mocks/email";

beforeEach(() => {
  resetSupabaseMock(); resetSharedMocks(); resetEmailMocks(); sendWithResend.mockReset(); sendWithResend.mockResolvedValue({ id: "re_1" });
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET: "cron-secret", RESEND_API_KEY: "re_test" });
  renderEmail.mockResolvedValue({ html: `<a href="${getAppUrl()}/posts?job=1">Open it</a>`, text: `Open it: ${getAppUrl()}/posts?job=1` } as never);
  scenario.reads.notification_preferences = { rows: [{ user_id: "real-user-1", email_work_status: true, email_job_matches: true }] };
  scenario.reads.profiles = { rows: [{ email: "real.user@gmail.com", full_name: "Real User" }] };
  scenario.reads.suppressed_emails = { rows: [] };
  scenario.reads.email_send_state = { rows: [{ retry_after_until: null, batch_size: 10, send_delay_ms: 0, auth_email_ttl_minutes: 15, transactional_email_ttl_minutes: 10080 }] };
  scenario.reads.email_send_log = { rows: [] };
  Object.assign(scenario.rpc, { delete_email: true, wake_waiting_emails: 0, note_email_queue_waiting: { waiting: 0 } });
});
afterEach(() => resetEnv());

it.each(["work_status", "job_match"])("a %s notice is the same email both ways", async (type) => {
  scenario.rpcErrors = { enqueue_email: { code: "57014", message: "the answer was lost" } } as never;
  const notice = await loadEdgeFunction("send-notification-email");
  const answer = await notice.fetch(notice.request({
    headers: { Authorization: "Bearer service-key" },
    body: { user_id: "real-user-1", title: "Arrival confirmed", message: "Your Helpr arrived", type, link: "/posts?job=1" },
  }));
  expect(await answer.json()).toMatchObject({ success: true, delivery: "direct" });
  const direct = sendWithResend.mock.calls[0][1] as Record<string, unknown>;
  expect(direct.html).toContain("utm_source=email&amp;utm_campaign=notification_");

  // The queue did take it: its worker sends the very payload that was put on it.
  const { payload } = (scenario.rpcCalls ?? []).find((c) => c.name === "enqueue_email")!.args as { payload: Record<string, unknown> };
  scenario.rpcErrors = {};
  scenario.rpc.read_email_batch = (a?: unknown) => (a as { queue_name: string }).queue_name === "transactional_emails"
    ? [{ msg_id: 1, read_ct: 1, message: payload, good_until: new Date(Date.now() + 60_000).toISOString(), lapse: "dead" }] : [];
  sendWithResend.mockClear();
  const worker = await loadEdgeFunction("process-email-queue");
  await worker.fetch(worker.request({ headers: { Authorization: "Bearer cron-secret" }, body: {} }));
  expect(sendWithResend).toHaveBeenCalledTimes(1);
  expect(sendWithResend.mock.calls[0][1]).toEqual(direct);
  expect(direct.idempotencyKey).toBe(payload.message_id);
});

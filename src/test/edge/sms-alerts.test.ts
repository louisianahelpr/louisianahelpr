/**
 * SMS alerts (owner, 2026-10-20): send-sms-notification and twilio-inbound,
 * run from their REAL source through the edge harness with Twilio's API
 * mocked (global fetch). The decision logic lives in public.sms_claim_due /
 * sms_claim_confirmation (proved in PGlite, src/test/pglite/smsAlerts.pglite.mjs,
 * migration 20261021193738); these tests prove the edge side:
 * service-only auth, nothing sent without the secrets, the text never carries
 * the notification's title/body, and the inbound webhook refuses an unsigned
 * or wrongly signed request before it changes anything.
 */
//
// Registered mutations - each turns this guard RED on its own:
//   The signature check is the only gate on a verify_jwt=false webhook that
//   can unsubscribe anyone.
// @mutate supabase/functions/twilio-inbound/index.ts | if (!timingSafeEqual(presented, expected)) { | if (false) {
//   The service-role gate: without it anyone could make us text a member.
// @mutate supabase/functions/send-sms-notification/index.ts | if (!serviceRoleKey \|\| !timingSafeEqual(presented, serviceRoleKey)) { | if (false) {
//   Missing secrets must be reported to the claim, never treated as ready.
// @mutate supabase/functions/send-sms-notification/index.ts | { p_limit: BATCH, p_provider_ready: twilio !== null } | { p_limit: BATCH, p_provider_ready: true }
//   A text that went out but could not be recorded must be loud.
// @mutate supabase/functions/send-sms-notification/index.ts |   if (unrecorded > 0) return json(500, | if (false) return json(500,
//   STOP must reach the database.
// @mutate supabase/functions/twilio-inbound/index.ts | if (action === 'stop' \|\| action === 'start') { | if (action === 'start') {
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { SMS_CONFIRM_HINT, SMS_OPTED_IN_REPLY, smsConfirmText, twilioSignature } from "../../../supabase/functions/_shared/smsPolicy";

const SID = "AC" + "0".repeat(32);
const MG = "MG" + "1".repeat(32);
const TOKEN = "twilio-auth-token";
const NOTIF = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const JOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const BASE_ENV = {
  SUPABASE_URL: "https://fncmgoasalhdgfwzhsqa.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
};

type FetchCall = { url: string; init?: RequestInit };
let fetchCalls: FetchCall[];

function stubTwilio(response: { status: number; body: unknown }) {
  fetchCalls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), init });
    return new Response(JSON.stringify(response.body), { status: response.status });
  }));
}

async function loadSend(env: Record<string, string> = {}): Promise<EdgeHarness> {
  setEnv({ ...BASE_ENV, ...env });
  return loadEdgeFunction("send-sms-notification");
}

const TWILIO_ENV = { TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, TWILIO_MESSAGING_SERVICE_SID: MG };

describe("send-sms-notification", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
    stubTwilio({ status: 201, body: { sid: "SM123" } });
  });
  afterEach(() => vi.unstubAllGlobals());

  const DRAIN = { drain: true };

  // Owner 10-30: "You will have to text me if someone messages in support".
  // @mutate supabase/functions/send-sms-notification/index.ts |       p_phone: Deno.env.get('OWNER_ALERT_PHONE')?.trim() \|\| null, |       p_phone: null,
  // @mutate supabase/functions/send-sms-notification/index.ts |     if (claim.action !== 'send' \|\| !claim.sms_id \|\| !claim.phone) return json(200, { sent: false, reason: claim.reason ?? 'unknown' }) |
  // @mutate supabase/functions/send-sms-notification/index.ts |       message: 'support text failed', |       message: 'x',
  describe("the owner's support text", () => {
    const OWNER = { owner_support_text: true };
    const send = async (env: Record<string, string> = TWILIO_ENV) => {
      const fn = await loadSend(env);
      return fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: OWNER }));
    };

    it("refuses a caller without the service-role bearer", async () => {
      const fn = await loadSend(TWILIO_ENV);
      const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer not-the-key" }, body: OWNER }));
      expect(res.status).toBe(401);
      expect(fetchCalls).toEqual([]);
    });

    it("sends the fixed words and the inbox link to the claimed number, and records it", async () => {
      scenario.rpc.sms_claim_owner_support = { action: "send", sms_id: "sms-9", phone: "+12255550142" };
      scenario.rpc.sms_record_result = true;
      const res = await send();
      expect(res.status).toBe(200);
      expect(scenario.rpcCalls?.[0]).toMatchObject({ name: "sms_claim_owner_support", args: { p_provider_ready: true, p_phone: null } });
      const form = new URLSearchParams(String(fetchCalls[0].init?.body));
      expect(form.get("To")).toBe("+12255550142");
      expect(form.get("Body")).toBe("New Helpr support message https://www.louisianahelpr.com/admin?view=support");
      expect(scenario.rpcCalls?.[1]).toMatchObject({ name: "sms_record_result", args: { p_sms_id: "sms-9", p_status: "sent", p_provider_sid: "SM123" } });
    });

    it("a Team thread reply links to that thread", async () => {
      scenario.rpc.sms_claim_owner_support = { action: "send", sms_id: "sms-9", phone: "+12255550142" };
      scenario.rpc.sms_record_result = true;
      const fn = await loadSend(TWILIO_ENV);
      await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: { ...OWNER, team_thread_user_id: NOTIF } }));
      expect(new URLSearchParams(String(fetchCalls[0].init?.body)).get("Body")).toBe(`New Helpr support message https://www.louisianahelpr.com/messages?teamThread=${NOTIF}`);
    });

    // ADM-05: a member report and a new dispute reach her the same way.
    // @mutate supabase/functions/send-sms-notification/index.ts | ownerAlertText(getAppUrl(), overnight !== null ? 'overnight' : payload.owner_alert, payload.owner_alert_job, payload.owner_alert_case) ?? |
    it.each([
      ["report", "Helpr: A member sent a report. Look here: https://www.louisianahelpr.com/admin?view=reports"],
      ["safety", "Helpr: A member reported a safety problem. Look here: https://www.louisianahelpr.com/admin?view=reports"],
      // JWO-23: a danger said in a job dispute opens Disputes, where the case is.
      ["safety_dispute", "Helpr: A member reported a safety problem. Look here: https://www.louisianahelpr.com/admin?view=disputes"],
      ["safety_stalled", "Helpr: A member reported a safety problem. Look here: https://www.louisianahelpr.com/admin?view=stalled"],
      ["dispute", "Helpr: New job dispute. Look here: https://www.louisianahelpr.com/admin?view=disputes"],
      ["anything typed", "New Helpr support message https://www.louisianahelpr.com/admin?view=support"],
    ])("owner_alert %s sends its own fixed words", async (kind, words) => {
      scenario.rpc.sms_claim_owner_support = { action: "send", sms_id: "sms-9", phone: "+12255550142" };
      scenario.rpc.sms_record_result = true;
      const fn = await loadSend(TWILIO_ENV);
      await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: { ...OWNER, owner_alert: kind } }));
      expect(new URLSearchParams(String(fetchCalls[0].init?.body)).get("Body")).toBe(words);
      expect(words.length).toBeLessThan(160);
    });

    // @mutate supabase/functions/_shared/smsPolicy.ts | typeof jobId === "string" && UUID_RE.test(jobId) ? `&job= | typeof jobId === "string" ? `&job=
    // @mutate supabase/functions/_shared/smsPolicy.ts | (caseIn === "jobs" \|\| caseIn === "declutter" \|\| caseIn === "shops") ? | (caseIn === "jobs") ?
    // Q2919: said outside a dispute. The kind is 'safety', which a version without the page beside it still words rightly.
    it.each([
      ["jobs", NOTIF, `?view=jobs&job=${NOTIF}`],
      ["jobs", "the poster pulled a gun", "?view=jobs"],
      ["declutter", undefined, "?view=declutter"],
      ["shops", undefined, "?view=shops"],
      ["the poster pulled a gun", undefined, "?view=reports"],
    ])("a danger said about a case opens its page (%s), and only a real id is ever in the link", async (where, job, link) => {
      scenario.rpc.sms_claim_owner_support = { action: "send", sms_id: "sms-9", phone: "+12255550142" };
      scenario.rpc.sms_record_result = true;
      const fn = await loadSend(TWILIO_ENV);
      await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: { ...OWNER, owner_alert: "safety", owner_alert_case: where, owner_alert_job: job } }));
      const text = new URLSearchParams(String(fetchCalls[0].init?.body)).get("Body")!;
      expect(text).toBe(`Helpr: A member reported a safety problem. Look here: https://www.louisianahelpr.com/admin${link}`);
      expect(text.length).toBeLessThan(160);
    });

    // The 8 AM text for the reports that waited: off the list only once Twilio took it.
    // @mutate supabase/functions/send-sms-notification/index.ts | if (sid && overnight !== null) { | if (overnight !== null) {
    // @mutate supabase/functions/send-sms-notification/index.ts | if (cleared.error) cleared = await supabase.rpc('owner_texts_sent', { p_through: overnight }) |
    describe("the 8 AM text", () => {
      const morning = async () => {
        scenario.rpc.sms_claim_owner_support = { action: "send", sms_id: "sms-9", phone: "+12255550142" };
        scenario.rpc.sms_record_result = true;
        scenario.rpc.owner_texts_sent = 3;
        const fn = await loadSend(TWILIO_ENV);
        return fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: { owner_overnight: 41 } }));
      };
      const clears = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "owner_texts_sent").map((c) => c.args);

      it("goes out in its own words, and clears what it stood for", async () => {
        expect((await morning()).status).toBe(200);
        expect(new URLSearchParams(String(fetchCalls[0].init?.body)).get("Body")).toBe("Helpr: New reports came in overnight. Look here: https://www.louisianahelpr.com/admin?view=reports");
        expect(clears()).toEqual([{ p_through: 41 }]);
      });

      it("refused by Twilio, clears nothing: the next run asks again", async () => {
        stubTwilio({ status: 500, body: { code: 20500 } });
        expect((await morning()).status).toBe(502);
        expect(clears()).toEqual([]);
      });

      it("a clear that fails is tried once more", async () => {
        scenario.rpcErrors = { owner_texts_sent: { message: "timeout" } };
        expect((await morning()).status).toBe(200);
        expect(clears()).toHaveLength(2);
        expect(fetchCalls).toHaveLength(1);
      });
    });

    it("passes the OWNER_ALERT_PHONE secret to the claim", async () => {
      scenario.rpc.sms_claim_owner_support = { action: "skip", reason: "no_owner_phone" };
      await send({ ...TWILIO_ENV, OWNER_ALERT_PHONE: " +12255557777 " });
      expect(scenario.rpcCalls?.[0]).toMatchObject({ args: { p_phone: "+12255557777" } });
    });

    it("a claim that says skip sends nothing", async () => {
      scenario.rpc.sms_claim_owner_support = { action: "skip", reason: "no_owner_phone" };
      const res = await send();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ sent: false, reason: "no_owner_phone" });
      expect(fetchCalls).toEqual([]);
    });

    it("without the Twilio secrets tells the claim the provider isn't ready", async () => {
      scenario.rpc.sms_claim_owner_support = { action: "skip", reason: "twilio_not_configured" };
      await send({});
      expect(scenario.rpcCalls?.[0]).toMatchObject({ args: { p_provider_ready: false } });
      expect(fetchCalls).toEqual([]);
    });

    it("a refused text is recorded as failed and logged", async () => {
      stubTwilio({ status: 400, body: { code: 21610 } });
      scenario.rpc.sms_claim_owner_support = { action: "send", sms_id: "sms-9", phone: "+12255550142" };
      scenario.rpc.sms_record_result = true;
      const res = await send();
      expect(res.status).toBe(502);
      expect(scenario.rpcCalls?.[1]).toMatchObject({ name: "sms_record_result", args: { p_status: "failed", p_error_code: "21610" } });
      expect(JSON.stringify(scenario.writes.filter((w) => w.table === "error_logs" && w.op === "insert"))).toContain("support text failed");
    });
  });

  it("refuses a caller without the service-role bearer, before any claim", async () => {
    const fn = await loadSend(TWILIO_ENV);
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer not-the-key" }, body: DRAIN }));
    expect(res.status).toBe(401);
    expect(scenario.rpcCalls).toEqual([]);
    expect(fetchCalls).toEqual([]);
  });

  it("without the Twilio secrets tells the claim the provider is not ready and sends nothing", async () => {
    scenario.rpc.sms_claim_due = [];
    const fn = await loadSend();
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 0, failed: 0 });
    expect(scenario.rpcCalls?.[0]).toMatchObject({ name: "sms_claim_due", args: { p_limit: 25, p_provider_ready: false } });
    expect(fetchCalls).toEqual([]);
  });

  it("a drain sends each claimed text: the FIXED phrase and a job link, never the notification's own text, and records the SID", async () => {
    scenario.rpc.sms_claim_due = [
      { sms_id: "sms-1", phone: "+12255550123", kind: "job_offer", job_id: JOB, first_text: true },
    ];
    scenario.rpc.sms_record_result = true;
    const fn = await loadSend(TWILIO_ENV);
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 1, failed: 0 });
    expect(scenario.rpcCalls?.[0]).toMatchObject({ name: "sms_claim_due", args: { p_provider_ready: true } });
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`);
    const form = new URLSearchParams(String(fetchCalls[0].init?.body));
    expect(form.get("To")).toBe("+12255550123");
    expect(form.get("MessagingServiceSid")).toBe(MG);
    expect(form.get("Body")).toBe(
      `Louisiana Helpr: New job offer. Answer soon. https://www.louisianahelpr.com/jobs/${JOB} Reply STOP to opt out.`,
    );
    expect(scenario.rpcCalls?.[1]).toMatchObject({
      name: "sms_record_result", args: { p_sms_id: "sms-1", p_status: "sent", p_provider_sid: "SM123", p_error_code: null },
    });
  });

  it("a money problem links to the earnings page", async () => {
    scenario.rpc.sms_claim_due = [{ sms_id: "sms-m", phone: "+12255550123", kind: "money_problem", job_id: JOB, first_text: false }];
    scenario.rpc.sms_record_result = true;
    const fn = await loadSend(TWILIO_ENV);
    await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    const form = new URLSearchParams(String(fetchCalls[0].init?.body));
    expect(form.get("Body")).toBe(
      "Louisiana Helpr: A payout or payment needs you. https://www.louisianahelpr.com/profile?tab=earnings Reply STOP to opt out.",
    );
  });

  // MNO-14: the text is in the member's own language. Mail and phone alerts were already.
  // @mutate supabase/functions/send-sms-notification/index.ts |       const r = await sendOne(claim, claim.sms_id && spanish.has(claim.sms_id) ? 'es' : null) |       const r = await sendOne(claim)
  it("a member who reads Spanish gets the Spanish text, and the other one in the batch the English one", async () => {
    scenario.rpc.sms_claim_due = [
      { sms_id: "sms-es", phone: "+12255550123", kind: "job_offer", job_id: JOB, first_text: false },
      { sms_id: "sms-en", phone: "+12255550124", kind: "job_offer", job_id: JOB, first_text: false },
    ];
    scenario.rpc.sms_record_result = true;
    scenario.reads.sms_messages = { rows: [{ id: "sms-es", user_id: "u-es" }, { id: "sms-en", user_id: "u-en" }] };
    scenario.reads.profiles = { rows: [{ user_id: "u-es" }] };
    const fn = await loadSend(TWILIO_ENV);
    await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    const said = fetchCalls.map((c) => new URLSearchParams(String(c.init?.body)).get("Body"));
    expect(said).toEqual([
      `Louisiana Helpr: Oferta de trabajo. Responda pronto. https://www.louisianahelpr.com/jobs/${JOB} Responda STOP para cancelar.`,
      `Louisiana Helpr: New job offer. Answer soon. https://www.louisianahelpr.com/jobs/${JOB} Reply STOP to opt out.`,
    ]);
  });

  // Owner 2026-10-23: no text is ever sent for a nearby or matching job, even if a claim for one reached the sender.
  // @mutate supabase/functions/send-sms-notification/index.ts |     if (claim.kind === 'job_match') { |     if (false) {
  it("a nearby-job (job_match) claim is refused and recorded, and Twilio is never called", async () => {
    scenario.rpc.sms_claim_due = [{ sms_id: "sms-jm", phone: "+12255550123", kind: "job_match", job_id: JOB, first_text: false }];
    scenario.rpc.sms_record_result = true;
    const fn = await loadSend(TWILIO_ENV);
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    expect(fetchCalls.filter((c) => new URL(c.url).hostname === "api.twilio.com")).toEqual([]);
    expect(await res.json()).toMatchObject({ sent: 0, failed: 1 });
    expect(scenario.rpcCalls?.[1]).toMatchObject({
      name: "sms_record_result", args: { p_sms_id: "sms-jm", p_status: "failed", p_provider_sid: null, p_error_code: "job_match_retired" },
    });
  });

  it("records a Twilio refusal with its error code (21610 = recipient replied STOP)", async () => {
    stubTwilio({ status: 400, body: { code: 21610, message: "Attempt to send to unsubscribed recipient" } });
    scenario.rpc.sms_claim_due = [{ sms_id: "sms-2", phone: "+12255550123", kind: "message", job_id: null, first_text: false }];
    scenario.rpc.sms_record_result = true;
    const fn = await loadSend(TWILIO_ENV);
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 0, failed: 1 });
    expect(scenario.rpcCalls?.[1]).toMatchObject({
      name: "sms_record_result", args: { p_sms_id: "sms-2", p_status: "failed", p_provider_sid: null, p_error_code: "21610" },
    });
  });

  // @mutate supabase/functions/send-sms-notification/index.ts |         notTaken = res.status === 429 \|\| res.status >= 500 |         notTaken = false
  // @mutate supabase/functions/send-sms-notification/index.ts |       errorCode = 'network' |       errorCode = 'network'; notTaken = true
  it.each([[429, { code: 20429 }, "20429"], [503, {}, "http_503"], [500, { code: 20500 }, "20500"]])(
    "BDQ-05: Twilio busy or down (%i) puts the text back in line instead of losing it", async (status, body, code) => {
      stubTwilio({ status, body });
      scenario.rpc.sms_claim_due = [{ sms_id: "sms-5", phone: "+12255550123", kind: "message", job_id: null, first_text: false }];
      scenario.rpc.sms_record_result = true;
      const fn = await loadSend(TWILIO_ENV);
      const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
      expect(res.status).toBe(200);
      expect(scenario.rpcCalls?.[1]).toMatchObject({ name: "sms_record_result", args: { p_sms_id: "sms-5", p_status: "retry", p_error_code: code } });
    });

  it("BDQ-05: a call with no answer may have gone out, so it is never sent again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("connection reset"); }));
    scenario.rpc.sms_claim_due = [{ sms_id: "sms-6", phone: "+12255550123", kind: "message", job_id: null, first_text: false }];
    scenario.rpc.sms_record_result = true;
    const fn = await loadSend(TWILIO_ENV);
    await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    expect(scenario.rpcCalls?.[1]).toMatchObject({ name: "sms_record_result", args: { p_status: "failed", p_error_code: "network" } });
  });

  it("a text sent but not recorded is a 500 (loud), never a silent success", async () => {
    scenario.rpc.sms_claim_due = [{ sms_id: "sms-3", phone: "+12255550123", kind: "message", job_id: null, first_text: false }];
    scenario.rpc.sms_record_result = false;
    const fn = await loadSend(TWILIO_ENV);
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ error: "result_not_recorded", sent: 1, unrecorded: 1 });
  });

  it("the double opt-in job sends the fixed confirmation text to the pending number", async () => {
    scenario.rpc.sms_claim_confirmation = { action: "send", sms_id: "sms-c", phone: "+12255550123", kind: "confirm", job_id: null, first_text: false, code: "0427" };
    scenario.rpc.sms_record_result = true;
    const fn = await loadSend(TWILIO_ENV);
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: { confirm_user_id: NOTIF } }));
    expect(res.status).toBe(200);
    expect(scenario.rpcCalls?.[0]).toMatchObject({ name: "sms_claim_confirmation", args: { p_user_id: NOTIF, p_provider_ready: true } });
    const form = new URLSearchParams(String(fetchCalls[0].init?.body));
    expect(form.get("Body")).toBe(smsConfirmText("0427"));
    expect(form.get("Body")).toMatch(/Reply YES 0427 /);
  });

  it("rejects a body that is neither a drain nor a uuid (no claim)", async () => {
    const fn = await loadSend(TWILIO_ENV);
    for (const body of [{ confirm_user_id: "x'; drop" }, { notification_id: NOTIF }, { drain: "true" }]) {
      const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body }));
      expect(res.status).toBe(400);
    }
    expect(scenario.rpcCalls).toEqual([]);
  });

  it("a claim error is a 500, not a silent success", async () => {
    scenario.rpcErrors = { sms_claim_due: { message: "boom" } };
    const fn = await loadSend(TWILIO_ENV);
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: DRAIN }));
    expect(res.status).toBe(500);
    expect(fetchCalls).toEqual([]);
  });
});

describe("twilio-inbound", () => {
  const URL_PUBLIC = "https://fncmgoasalhdgfwzhsqa.supabase.co/functions/v1/twilio-inbound";

  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
    scenario.rpc.sms_inbound_keyword = 1;
  });

  async function post(params: Record<string, string>, signature?: string) {
    setEnv({ ...BASE_ENV, TWILIO_AUTH_TOKEN: TOKEN });
    const fn = await loadEdgeFunction("twilio-inbound");
    const sig = signature ?? (await twilioSignature(TOKEN, URL_PUBLIC, params));
    return fn.fetch(fn.request({
      // The runtime's own request URL differs from the public one Twilio signed.
      url: "http://localhost:9000/twilio-inbound",
      headers: { "content-type": "application/x-www-form-urlencoded", "X-Twilio-Signature": sig },
      rawBody: new URLSearchParams(params).toString(),
    }));
  }

  it("STOP with a valid signature opts the number out", async () => {
    const res = await post({ From: "+12255550123", Body: " stop ", MessageSid: "SM1" });
    expect(res.status).toBe(200);
    expect(scenario.rpcCalls).toEqual([
      expect.objectContaining({ name: "sms_inbound_keyword", args: { p_phone: "+12255550123", p_action: "stop", p_code: null } }),
    ]);
  });

  // @mutate supabase/functions/twilio-inbound/index.ts |     const code = action === 'start' ? parseConfirmCode(params.Body) : null | const code = null
  it("YES with the code from the confirmation passes the code to the database", async () => {
    const res = await post({ From: "+12255550123", Body: "Yes 0427", MessageSid: "SM2" });
    expect(res.status).toBe(200);
    expect(scenario.rpcCalls).toEqual([
      expect.objectContaining({ name: "sms_inbound_keyword", args: { p_phone: "+12255550123", p_action: "start", p_code: "0427" } }),
    ]);
  });

  // @mutate supabase/functions/twilio-inbound/index.ts |     if (action === 'start' && code !== null && changed === 1) { |     if (false) {
  it("a confirmed YES <code> gets the opt-in confirmation reply Twilio's A2P review requires (owner 2026-10-23)", async () => {
    scenario.rpc.sms_inbound_keyword = 1;
    const res = await post({ From: "+12255550123", Body: "YES 0427", MessageSid: "SM5" });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("You&apos;re now signed up for job alert texts");
    expect(body).toContain("Reply HELP for help. Reply STOP to opt out.");
    expect(SMS_OPTED_IN_REPLY).toBe("Louisiana Helpr: You're now signed up for job alert texts. Msg frequency varies. Msg & data rates may apply. Reply HELP for help. Reply STOP to opt out.");
  });

  it("a YES <code> the database did not accept (wrong or expired code) gets no confirmation", async () => {
    scenario.rpc.sms_inbound_keyword = 0;
    const res = await post({ From: "+12255550123", Body: "YES 9999", MessageSid: "SM6" });
    expect(await res.text()).not.toContain("signed up");
  });

  it("a bare YES that changed nothing gets the hint to add the code", async () => {
    scenario.rpc.sms_inbound_keyword = 0;
    const res = await post({ From: "+12255550123", Body: "YES", MessageSid: "SM3" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("reply YES and the 4-digit code");
    expect(SMS_CONFIRM_HINT).toContain("reply YES and the 4-digit code");
  });

  it("refuses a forged STOP (wrong signature) and changes nothing", async () => {
    const res = await post({ From: "+12255550123", Body: "STOP" }, "bm90LXRoZS1zaWduYXR1cmU=");
    expect(res.status).toBe(403);
    expect(scenario.rpcCalls).toEqual([]);
  });

  it("refuses a request signed with a different token", async () => {
    const params = { From: "+12255550123", Body: "STOP" };
    const res = await post(params, await twilioSignature("other-token", URL_PUBLIC, params));
    expect(res.status).toBe(403);
    expect(scenario.rpcCalls).toEqual([]);
  });

  it("HELP gets the fixed help reply as TwiML", async () => {
    const res = await post({ From: "+12255550123", Body: "help" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/xml");
    expect(await res.text()).toContain("<Message>Louisiana Helpr alerts: help at louisianahelpr.com/support or admin@louisianahelpr.com.");
    expect(scenario.rpcCalls).toEqual([]);
  });

  it("an ordinary reply changes nothing", async () => {
    const res = await post({ From: "+12255550123", Body: "please don't stop, thanks" });
    expect(res.status).toBe(200);
    expect(scenario.rpcCalls).toEqual([]);
  });

  it("503s (and changes nothing) when TWILIO_AUTH_TOKEN is not set", async () => {
    setEnv({ ...BASE_ENV });
    const fn = await loadEdgeFunction("twilio-inbound");
    const res = await fn.fetch(fn.request({ rawBody: "From=%2B12255550123&Body=STOP", headers: { "X-Twilio-Signature": "x" } }));
    expect(res.status).toBe(503);
    expect(scenario.rpcCalls).toEqual([]);
  });
});

describe("sms-provider-check (read-only)", () => {
  // @mutate supabase/functions/sms-provider-check/index.ts | if (isAdmin !== true) return json(403, { error: 'Forbidden: admin only' }) |
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEnv();
  });
  afterEach(() => vi.unstubAllGlobals());

  async function call(isAdmin: boolean, env: Record<string, string> = TWILIO_ENV) {
    scenario.authUser = { id: "admin-1", email: "a@test.dev" };
    scenario.rpc.has_role = isAdmin;
    fetchCalls = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      fetchCalls.push({ url: String(url), init });
      const u = String(url);
      const body = u.includes("/PhoneNumbers") ? { phone_numbers: [{ sid: "PN1" }] }
        : u.includes("Tollfree/Verifications") ? { verifications: [{ tollfree_phone_number_sid: "PN1", status: "PENDING_REVIEW" }] }
        : { friendly_name: "Louisiana Helpr alerts", inbound_request_url: "https://fncmgoasalhdgfwzhsqa.supabase.co/functions/v1/twilio-inbound" };
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    setEnv({ ...BASE_ENV, SUPABASE_ANON_KEY: "anon", ...env });
    const fn = await loadEdgeFunction("sms-provider-check");
    return fn.fetch(fn.request({ headers: { Authorization: "Bearer user-jwt" }, body: {} }));
  }

  it("refuses a non-admin before touching Twilio", async () => {
    const res = await call(false);
    expect(res.status).toBe(403);
    expect(fetchCalls).toEqual([]);
  });

  it("only GETs (never the Messages endpoint) and reports verification status", async () => {
    const res = await call(true);
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out).toMatchObject({ configured: true, credentials_ok: true, sender_count: 1, inbound_webhook_set: true, tollfree_verification: [{ status: "PENDING_REVIEW" }] });
    expect(fetchCalls.length).toBe(3);
    for (const c of fetchCalls) {
      expect(c.init?.method).toBe("GET");
      expect(c.url).not.toMatch(/Messages/);
    }
    expect(JSON.stringify(out)).not.toContain(TOKEN);
  });

  it("names the missing secrets without reading Twilio", async () => {
    const res = await call(true, {});
    expect(await res.json()).toMatchObject({ configured: false, secrets: { TWILIO_ACCOUNT_SID: false } });
    expect(fetchCalls).toEqual([]);
  });

  // Q76 (lh-authz-rls note on the guard fixes, 2026-10-23): the admin who ran
  // the check is recorded once, with no details (no secret, number or Twilio
  // answer), and a non-admin leaves no row.
  // @mutate supabase/functions/sms-provider-check/index.ts | await writeAdminAudit(admin, { | await notAnAuditWrite(admin, {
  it("records the admin who ran the check in admin_audit_log, with no details; a non-admin writes nothing", async () => {
    const audits = () => (scenario.writes as Array<{ table: string; op: string; payload: unknown }>)
      .filter((w) => w.table === "admin_audit_log" && w.op === "insert")
      .map((w) => w.payload as Record<string, unknown>);
    await call(true);
    expect(audits()).toHaveLength(1);
    expect(audits()[0]).toMatchObject({ admin_id: "admin-1", action: "sms_provider_check", target_type: "sms_provider", target_id: "twilio", details: null });
    resetSupabaseMock();
    await call(false);
    expect(audits()).toEqual([]);
  });

  // Q837: an unconfirmed-email caller is refused before the role check, the audit row and Twilio.
  // @mutate supabase/functions/sms-provider-check/index.ts | if (unconfirmedEmail) return unconfirmedEmail; |
  it("refuses an unconfirmed-email caller before anything else", async () => {
    scenario.rpc.has_role = true;
    fetchCalls = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      fetchCalls.push({ url: String(url), init });
      return new Response("{}", { status: 200 });
    }));
    scenario.authUser = { id: "admin-1", email: "a@test.dev", email_confirmed_at: null };
    setEnv({ ...BASE_ENV, SUPABASE_ANON_KEY: "anon", ...TWILIO_ENV });
    const fn = await loadEdgeFunction("sms-provider-check");
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer user-jwt" }, body: {} }));
    expect(res.status).toBe(403);
    expect(fetchCalls).toEqual([]);
    expect((scenario.writes as Array<{ table: string }>).filter((w) => w.table === "admin_audit_log")).toEqual([]);
  });
});

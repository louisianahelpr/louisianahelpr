/**
 * Unit tests for the `stripe-idv-webhook` Supabase edge function — the inbound
 * callback for Stripe Identity verification sessions.
 *
 * Covers the idempotency ROLLBACK. Every delivery writes a dedupe row before
 * processing; when the handler then throws, the function returns 500 to ask
 * Stripe to redeliver and deletes that dedupe row so the redelivery is not
 * recognised as a duplicate. If the delete silently removes nothing, Stripe's
 * retry hits the dedupe wall, 200-skips, and the identity-verification status
 * transition (approval / manual review) is dropped for good.
 *
 * A DELETE matching zero rows returns `{ data: [], error: null }`, so before the
 * fix that outcome was indistinguishable from success. These tests force it and
 * assert it is now loud.
 *
 * Runs the REAL function source via the edge harness; only Stripe, Supabase,
 * the Slack alerter, and the Deno runtime are doubled.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { slackAlerts, resetSharedMocks } from "./mocks/shared";

async function loadConfigured(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    STRIPE_IDV_WEBHOOK_SECRET: "whsec_idv",
  });
  return loadEdgeFunction("stripe-idv-webhook");
}

function webhookRequest(fn: EdgeHarness) {
  return fn.request({
    rawBody: "{}",
    headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" },
  });
}

/**
 * Drive the function to a handler throw so the rollback runs: the `profiles`
 * UPDATE errors, which the source deliberately re-throws into the outer catch.
 * `processing` is the simplest event type — it needs no Stripe report fetch.
 */
async function runHandlerFailure(): Promise<Response> {
  const fn = await loadConfigured();
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: "evt_idv_zero",
    type: "identity.verification_session.processing",
    data: { object: { id: "vs_1", metadata: { user_id: "user-1" } } },
  });
  scenario.writeErrors.profiles = { message: "deadlock detected", code: "40P01" };
  return fn.fetch(webhookRequest(fn));
}

function rollbackAlert() {
  return slackAlerts.find((a) =>
    String((a as { title?: string }).title ?? "").includes("rollback matched 0 rows"),
  ) as { severity?: string; fields?: Record<string, string> } | undefined;
}

describe("stripe-idv-webhook edge function", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  /**
   * SIGNATURE ENFORCEMENT.
   *
   * Added 2026-09-21 after this file was shown HOLLOW here: with the whole
   * rejection path replaced by "parse the body anyway"
   *   try { event = await stripe.webhooks.constructEventAsync(...) }
   *   catch { event = JSON.parse(body) as Stripe.Event }
   * all four existing tests still passed 4/4. Every one of them mocks
   * `constructEventAsync` to RESOLVE, so none of them ever reached the catch.
   * A forged POST could have driven `profiles.idv_status` to `verified` for any
   * user id it named, with no test noise at all.
   *
   * The two cases below are the ones that were missing: an unsigned request and
   * a request whose signature does not verify must both be refused BEFORE
   * anything is written — including the dedupe row, which is the first write the
   * function makes.
   */
  describe("signature enforcement", () => {
    /** A forged "this person is verified" payload, well-formed but unsigned. */
    const FORGED = JSON.stringify({
      id: "evt_forged",
      type: "identity.verification_session.verified",
      data: { object: { id: "vs_forged", metadata: { user_id: "victim-1" } } },
    });

    /*
     * Q156: refused with a non-2xx, never acknowledged, so a genuine event
     * whose secret is wrong is retried by Stripe instead of lost.
     *
     * @mutate supabase/functions/stripe-idv-webhook/index.ts | return webhookRejectResponse("signature_verification_failed", corsHeaders); | return new Response("{}", { status: 200 });
     * @mutate supabase/functions/stripe-idv-webhook/index.ts | return webhookRejectResponse("missing_signature_header", corsHeaders); | return new Response("{}", { status: 200 });
     * @mutate supabase/functions/stripe-idv-webhook/index.ts | await postSlackOpsAlert(\n      signatureFailureAlert({\n        fn: "stripe-idv-webhook", | void (\n      signatureFailureAlert({\n        fn: "stripe-idv-webhook",
     */
    it("refuses an unsigned POST and writes nothing", async () => {
      const fn = await loadConfigured();
      const res = await fn.fetch(
        fn.request({ rawBody: FORGED, headers: { "content-type": "application/json" } }),
      );
      // 400: Stripe signs every delivery, so this caller is not Stripe.
      expect(res.status).toBe(400);
      expect(JSON.parse(await res.text()).error).toBe("missing_signature_header");
      expect(stripeMock.webhooks.constructEventAsync).not.toHaveBeenCalled();
      expect(scenario.writes).toHaveLength(0);
    });

    it("refuses a payload whose signature does not verify, and writes nothing", async () => {
      const fn = await loadConfigured();
      stripeMock.webhooks.constructEventAsync.mockRejectedValue(
        new Error("No signatures found matching the expected signature"),
      );
      const res = await fn.fetch(
        fn.request({
          rawBody: FORGED,
          headers: { "stripe-signature": "t=1,v1=forged", "content-type": "application/json" },
        }),
      );
      // 400, not 200: Stripe retries it, so fixing the secret recovers a real event.
      expect(res.status).toBe(400);
      expect(JSON.parse(await res.text()).error).toBe("signature_verification_failed");
      // The whole point: the forged body must NOT be parsed and processed. The
      // dedupe insert is the first write, so zero writes proves the function
      // stopped at the signature and never reached the handler.
      expect(scenario.writes).toHaveLength(0);
      const alert = slackAlerts.find((a) =>
        /signature failed/i.test(String((a as { title?: string }).title ?? "")),
      ) as { severity?: string } | undefined;
      expect(alert?.severity).toBe("critical");
    });
  });

  describe("idempotency rollback", () => {
    it("records the dedupe row, then rolls it back when processing throws", async () => {
      const res = await runHandlerFailure();
      expect(res.status).toBe(500);
      expect(JSON.parse(await res.text()).error).toBe("processing_error");

      const insert = scenario.writes.find(
        (w) => w.table === "stripe_webhook_events" && w.op === "insert",
      );
      const rollback = scenario.writes.find(
        (w) => w.table === "stripe_webhook_events" && w.op === "delete",
      );
      expect(insert).toBeDefined();
      expect(rollback?.filters).toEqual([
        { op: "eq", column: "event_id", value: "evt_idv_zero" },
      ]);
    });

    it("pages ops when the rollback DELETE matches zero rows", async () => {
      scenario.writeSelectRows["stripe_webhook_events:delete"] = [];

      const res = await runHandlerFailure();
      expect(res.status).toBe(500);

      // BEFORE the fix: no alert, no log. The delete's result was never
      // inspected, so a rollback that removed nothing looked exactly like one
      // that worked — and the row surviving strands the IDV transition.
      const alert = rollbackAlert();
      expect(alert).toBeDefined();
      expect(alert?.severity).toBe("critical");
      expect(alert?.fields?.["Event ID"]).toBe("evt_idv_zero");
    });

    it("stays quiet when the rollback DELETE actually removes the row", async () => {
      scenario.writeSelectRows["stripe_webhook_events:delete"] = [
        { event_id: "evt_idv_zero" },
      ];

      const res = await runHandlerFailure();
      expect(res.status).toBe(500);
      expect(
        slackAlerts.filter((a) =>
          String((a as { title?: string }).title ?? "").includes("rollback"),
        ),
      ).toHaveLength(0);
    });

    it("asks the rollback DELETE for `event_id`, the only key this table has", async () => {
      // The mock returns the seeded rows regardless of projection, so the tests
      // above would pass on `.select("id")` too. They must not:
      // `stripe_webhook_events` is `event_id TEXT PRIMARY KEY` with no `id`
      // column — verified against prod (`?select=id` → 400) — so `id` would turn
      // every rollback into a hard 400 and a permanent false-alarm page.
      scenario.writeSelectRows["stripe_webhook_events:delete"] = [];
      await runHandlerFailure();

      const rollback = scenario.writes.find(
        (w) => w.table === "stripe_webhook_events" && w.op === "delete",
      );
      expect(rollback?.selectCols).toBe("event_id");
    });
  });
});

// Proof this guard can fail (scripts/vacuity). This mutation keeps the happy
// path byte-identical (the mock resolves) and removes ONLY the refusal, so it
// isolates signature ENFORCEMENT rather than event shape. Before the
// "signature enforcement" block above it SURVIVED — 4/4 green with a forged
// payload processed as if Stripe had signed it.
// @mutate supabase/functions/stripe-idv-webhook/index.ts | event = await stripe.webhooks.constructEventAsync(body, sig, webhookSecret); | try { event = await stripe.webhooks.constructEventAsync(body, sig, webhookSecret); } catch { event = JSON.parse(body) as Stripe.Event; }


// Q1416 (a): the ID NEAR-match. A verified session also hands the
// document-free identity hash to flag_possible_ban_evasion_by_identity
// (admin doubt-check only). A failure there never fails the verification.
// @mutate supabase/functions/stripe-idv-webhook/index.ts |               const { error: flagErr } = await supabase.rpc("flag_possible_ban_evasion_by_identity", { |               const { error: flagErr } = await supabase.rpc("flag_possible_ban_evasion_by_identity_off", {
describe("stripe-idv-webhook: ID near-match doubt-check (Q1416)", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  async function verify() {
    const fn = await loadConfigured();
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_idv_near",
      type: "identity.verification_session.verified",
      data: { object: { id: "vs_near", metadata: { user_id: "user-1" } } },
    });
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({
      id: "vs_near",
      verified_outputs: { first_name: "Ann", last_name: "Lee", dob: { year: 1990, month: 1, day: 2 } },
      last_verification_report: { document: { number: "D123" }, selfie: {} },
    });
    scenario.rpc.identity_fingerprint = "a".repeat(64);
    scenario.rpc.enforce_retained_ban = { banned: false };
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
    return fn.fetch(webhookRequest(fn));
  }

  it("asks for the document-free hash and files it for the doubt-check", async () => {
    scenario.rpc.flag_possible_ban_evasion_by_identity = { flagged: false };
    const res = await verify();
    expect(res.status).toBe(200);
    const fps = (scenario.rpcCalls ?? []).filter((c) => c.name === "identity_fingerprint");
    expect(fps.map((c) => (c.args as { p_doc_number: string | null }).p_doc_number)).toEqual(["D123", null]);
    const flag = (scenario.rpcCalls ?? []).find((c) => c.name === "flag_possible_ban_evasion_by_identity");
    expect(flag?.args).toEqual({ p_user_id: "user-1", p_nodoc_sha256: "a".repeat(64) });
  });

  it("a failed doubt-check pages a warning and still completes the verification", async () => {
    scenario.rpcErrors = { flag_possible_ban_evasion_by_identity: { message: "boom", code: "XX000" } };
    const res = await verify();
    expect(res.status).toBe(200);
    expect((slackAlerts as Array<{ title?: string }>).some((a) => /ID doubt-check did not run/.test(String(a.title)))).toBe(true);
    const upd = scenario.writes.find((w) => w.table === "profiles" && w.op === "update");
    expect((upd?.payload as { idv_status?: string })?.idv_status).toBeDefined();
  });
});

// A DECISION WINS (owner report 2026-10-21, the restart): the webhook's status
// write lands only on an undecided profile ('verified' and 'failed' are final
// until an admin moves them) and only for the CURRENT session (or none stored).
// A write that matches no row is a deliberate, acknowledged no-op: no
// "verified" notice, no email, no admin flag.
// @mutate supabase/functions/stripe-idv-webhook/index.ts |         .not("idv_status", "in", "(verified,failed)")\n | \n
// @mutate supabase/functions/stripe-idv-webhook/index.ts |       if (!updRows \|\| (updRows as unknown[]).length === 0) { |       if (false) {
describe("stripe-idv-webhook: an admin's decision and the current session win", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  async function deliver(type: string) {
    const fn = await loadConfigured();
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_idv_decided",
      type,
      data: { object: { id: "vs_new1", metadata: { user_id: "user-1" }, last_error: null } },
    });
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({
      id: "vs_new1",
      verified_outputs: { first_name: "Ann", last_name: "Lee", dob: { year: 1990, month: 1, day: 2 } },
      last_verification_report: { document: {}, selfie: {} },
    });
    scenario.rpc.identity_fingerprint = "a".repeat(64);
    scenario.rpc.enforce_retained_ban = { banned: false };
    scenario.rpc.flag_possible_ban_evasion_by_identity = { flagged: false };
    return fn.fetch(webhookRequest(fn));
  }

  const statusWrite = () =>
    scenario.writes.find((w) => w.table === "profiles" && w.op === "update" && "idv_status" in ((w.payload as object) ?? {}));

  it("the status write is conditional: never over verified/failed, only the current (or no) session", async () => {
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
    const res = await deliver("identity.verification_session.verified");
    expect(res.status).toBe(200);
    const w = statusWrite();
    expect((w?.payload as { idv_status?: string }).idv_status).toBe("verified");
    expect(w?.filters).toEqual(expect.arrayContaining([
      { op: "eq", column: "user_id", value: "user-1" },
      { op: "not", column: "idv_status", operator: "in", value: "(verified,failed)" },
      { op: "or", column: "", value: "idv_session_id.is.null,idv_session_id.eq.vs_new1" },
    ]));
    expect(w?.selectCols).toBe("user_id");
  });

  for (const type of ["identity.verification_session.verified", "identity.verification_session.requires_input"]) {
    it(`${type.split(".").pop()} on a decided profile or an older session: acknowledged, nothing announced`, async () => {
      scenario.writeSelectRows.profiles = [];
      const res = await deliver(type);
      expect(res.status).toBe(200);
      expect((JSON.parse(await res.text()) as { skipped?: string }).skipped).toBe("decided_or_stale_session");
      expect(scenario.writes.filter((w) => w.table === "notifications")).toHaveLength(0);
    });
  }
});

// Live 2026-11-20: a member tapped "decline" on Stripe's consent step, and the
// webhook put them in manual_review and paged every admin with nothing to review.
// @mutate supabase/functions/stripe-idv-webhook/index.ts | if (err.code === "consent_declined") return true; | if (err.code === "consent_declined") return false;
// @mutate supabase/functions/stripe-idv-webhook/index.ts | event.type === "identity.verification_session.requires_input" && consentDeclined(session) | event.type === "identity.verification_session.requires_input" && false
describe("stripe-idv-webhook: a declined consent is the member backing out, not a review", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  async function deliverRequiresInput(lastError: { code?: string | null; reason?: string | null } | null) {
    const fn = await loadConfigured();
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_idv_consent",
      type: "identity.verification_session.requires_input",
      data: { object: { id: "vs_consent1", metadata: { user_id: "user-1" }, last_error: lastError } },
    });
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }, { user_id: "admin-2" }] };
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
    return fn.fetch(webhookRequest(fn));
  }

  const statusWrite = () =>
    scenario.writes.find((w) => w.table === "profiles" && w.op === "update" && "idv_status" in ((w.payload as object) ?? {}));
  const adminAlerts = () =>
    scenario.writes
      .filter((w) => w.table === "notifications")
      .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Array<{ type?: string; user_id?: string }>)
      .filter((n) => n.type === "admin_alert");

  const declined = [
    ["Stripe's code", { code: "consent_declined", reason: "The user declined to grant consent to collect and verify their data." }],
    ["the reason text alone", { code: null, reason: "The user declined to grant consent to collect and verify their data." }],
  ] as const;

  for (const [label, lastError] of declined) {
    it(`consent declined (${label}): reset to not_started, no session, no review flag, no admin alert`, async () => {
      const res = await deliverRequiresInput(lastError);
      expect(res.status).toBe(200);
      const w = statusWrite();
      expect(w?.payload).toEqual({
        idv_session_id: null,
        idv_status: "not_started",
        idv_failure_reason: null,
        idv_failure_code: null,
        legacy_manual_review: false,
      });
      // Still only over an undecided profile on this (or no) session.
      expect(w?.filters).toEqual(expect.arrayContaining([
        { op: "not", column: "idv_status", operator: "in", value: "(verified,failed)" },
        { op: "or", column: "", value: "idv_session_id.is.null,idv_session_id.eq.vs_consent1" },
      ]));
      expect(adminAlerts()).toHaveLength(0);
      expect(scenario.writes.filter((w) => w.table === "notifications")).toHaveLength(0);
    });
  }

  it("a real requires_input failure still goes to manual review and alerts every admin", async () => {
    const res = await deliverRequiresInput({ code: "document_unverified_other", reason: "The document was invalid." });
    expect(res.status).toBe(200);
    const w = statusWrite();
    expect(w?.payload).toMatchObject({
      idv_session_id: "vs_consent1",
      idv_status: "manual_review",
      idv_failure_reason: "The document was invalid.",
      legacy_manual_review: true,
    });
    const alerts = adminAlerts();
    expect(alerts.map((a) => a.user_id).sort()).toEqual(["admin-1", "admin-2"]);
  });
});

/**
 * Fix queue 1203, packet Q1-12 (edge half), FTU-1436 part (c).
 *
 * A poster refused at their first offer for the ID check is sent to Stripe from that page. The verified notice
 * said "Your ID check is done ..." and the email "you're all set to post jobs", so a poster who read the bell or the
 * email (another device, a closed tab: the resume note lives only in sessionStorage) thought the offer went out.
 * Now stripe-idv-start puts reason "post" and the page into the VerificationSession metadata, and on the verified
 * event stripe-idv-webhook links the notice to that page with "Your ID is verified. Go back and send your offer.",
 * and the email says the same. Copy and links only: the ID rule is unchanged.
 *
 * Runs the REAL function sources through the edge harness; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/stripe-idv-start/index.ts |         ...offerMeta, |
 * @mutate supabase/functions/stripe-idv-start/index.ts | .get("verify_reason") === "post" | .get("verify_reason") !== null
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |         const offer = idCheckDoneOffer(session.metadata); |         const offer = null;
 * @mutate supabase/functions/_shared/idCheckDoneNext.ts |   if (meta?.reason !== "post") return null; |
 * @mutate supabase/functions/_shared/idCheckDoneNext.ts |   if (typeof raw !== "string" \|\| raw.length > 500 \|\| !IN_APP_PATH.test(raw)) return null; |   if (typeof raw !== "string") return null;
 * @mutate supabase/functions/send-account-status-email/index.ts |     const next = idCheckDoneOffer({ reason, return_path }) ?? await idCheckDoneNext(supabaseAdmin, userId) |     const next = await idCheckDoneNext(supabaseAdmin, userId)
 * @mutate supabase/functions/send-account-status-email/index.ts |       offer: next.offer === true, |       offer: false,
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { emailRenders, resetEmailMocks } from "../edge/mocks/email";
import { idCheckDoneOffer } from "../../../supabase/functions/_shared/idCheckDoneNext";

const OFFER_PAGE = "/posts?tab=posted&verify_reason=post";
type Notice = { user_id?: string; title?: string; message?: string; link?: string };
const memberNotices = (): Notice[] =>
  scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Notice[])
    .filter((n) => n.user_id === "user-1");

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
});

describe("FTU-1436 (c): stripe-idv-start puts the offer reason and page in the session metadata", () => {
  async function start(returnPath: string) {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_test_abc123",
    });
    scenario.authUser = { id: "user-1", email: "poster@test.com" };
    scenario.reads.profiles = { rows: [{ idv_status: null, idv_session_id: null, full_name: "Dana R" }] };
    scenario.rpc.claim_idv_attempt = { claimed: true, reason: null, attempt: 1, max_attempts: 1 };
    stripeMock.identity.verificationSessions.create.mockResolvedValue({ id: "vs_1", url: "https://verify.stripe.com/vs_1" });
    const fn = await loadEdgeFunction("stripe-idv-start");
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: { return_path: returnPath } }));
    expect(res.status).toBe(200);
    expect(stripeMock.identity.verificationSessions.create).toHaveBeenCalledTimes(1);
    return stripeMock.identity.verificationSessions.create.mock.calls[0][0] as { metadata: Record<string, string> };
  }

  it("a check opened by a refused offer carries reason post and the page", async () => {
    const params = await start(OFFER_PAGE);
    expect(params.metadata).toEqual({ user_id: "user-1", full_name: "Dana R", reason: "post", return_path: OFFER_PAGE });
  });

  it("any other check carries no reason, whatever else the page asks", async () => {
    const params = await start("/jobs?tab=mine&verify_reason=accept");
    expect(params.metadata).toEqual({ user_id: "user-1", full_name: "Dana R" });
  });
});

describe("FTU-1436 (c): stripe-idv-webhook sends a poster verified at the offer back to send it", () => {
  async function verified(metadata: Record<string, string>) {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_test_abc",
      STRIPE_IDV_WEBHOOK_SECRET: "whsec_idv",
    });
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }] };
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
    // An open post with no hire: without the offer reason this member would get the /posts notice.
    scenario.reads.jobs = { rows: [{ id: "job-1" }] };
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({
      id: "vs_ok1",
      verified_outputs: { first_name: "Ann", last_name: "Lee", dob: { year: 1990, month: 1, day: 2 } },
      last_verification_report: { document: {}, selfie: {} },
    });
    scenario.rpc.identity_fingerprint = "a".repeat(64);
    scenario.rpc.enforce_retained_ban = { banned: false };
    scenario.rpc.flag_possible_ban_evasion_by_identity = { flagged: false };
    const fn = await loadEdgeFunction("stripe-idv-webhook");
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_v",
      type: "identity.verification_session.verified",
      data: { object: { id: "vs_ok1", metadata } },
    });
    const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
    expect(res.status).toBe(200);
    const done = memberNotices().find((n) => n.title === "ID check done");
    expect(done, "inventory floor: the verified notice was written").toBeTruthy();
    return done!;
  }

  it("the offer reason links the notice to the offer's page, with words to send it", async () => {
    const done = await verified({ user_id: "user-1", reason: "post", return_path: OFFER_PAGE });
    expect(done.link).toBe(`${OFFER_PAGE}&idv=complete`);
    expect(done.message).toBe("Your ID is verified. Go back and send your offer.");
    expect(done.message).not.toMatch(/all set/i);
  });

  it("no offer reason keeps the FTU-0747 next step", async () => {
    const done = await verified({ user_id: "user-1" });
    expect(done.link).toBe("/posts");
    expect(done.message).toBe("Your ID check is done. Open your posts to send your offer again.");
  });

  it("a return_path that is not an in-app path is never used as the link", async () => {
    const done = await verified({ user_id: "user-1", reason: "post", return_path: "//evil.example/x" });
    expect(done.link).toBe("/posts");
  });

  it("the email request carries the offer reason and page (source)", () => {
    const src = readFileSync(join(process.cwd(), "supabase/functions/stripe-idv-webhook/index.ts"), "utf8");
    expect(src).toContain('body: { userId, status: "verified", ...(offer ? { reason: "post", return_path: session.metadata?.return_path } : {}) },');
  });
});

describe("FTU-1436 (c): the verified email says to go back and send the offer", () => {
  async function send(body: Record<string, unknown>) {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      RESEND_API_KEY: "re_test",
      CRON_SECRET: "cron-secret",
    });
    scenario.reads.profiles = { rows: [{ full_name: "Ann Lee", email: "ann@example.com" }] };
    scenario.reads.jobs = { rows: [{ id: "job-1" }] };
    const fn = await loadEdgeFunction("send-account-status-email");
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body }));
    expect(res.status).toBe(200);
    expect(emailRenders, "inventory floor: the email was rendered").toHaveLength(1);
    return (emailRenders[0] as { props: { offer?: boolean; ctaLabel?: string; ctaUrl: string } }).props;
  }

  it("an offer check: offer words, a Send my offer button to the offer's page", async () => {
    const props = await send({ userId: "user-1", status: "verified", reason: "post", return_path: OFFER_PAGE });
    expect(props.offer).toBe(true);
    expect(props.ctaLabel).toBe("Send my offer");
    expect(decodeURIComponent(props.ctaUrl)).toContain(`${OFFER_PAGE}&idv=complete`);
  });

  it("no offer reason: the usual words and the FTU-0747 button", async () => {
    const props = await send({ userId: "user-1", status: "verified" });
    expect(props.offer).toBe(false);
    expect(props.ctaLabel).toBe("Open my posts");
  });

  it("the template's offer body says the same as the notice, and the old line stays for everyone else", () => {
    const tpl = readFileSync(join(process.cwd(), "supabase/functions/_shared/email-templates/account-status.tsx"), "utf8");
    expect(tpl).toContain("Your ID is <Accent>verified</Accent>. Go back and send your offer.");
    expect(tpl).toMatch(/\{offer \? \(/);
  });
});

describe("FTU-1436 (c): idCheckDoneOffer", () => {
  it("only reason post with an in-app path", () => {
    expect(idCheckDoneOffer({ reason: "post", return_path: "/posts" })?.path).toBe("/posts?idv=complete");
    expect(idCheckDoneOffer({ reason: "post", return_path: "/posts?idv=complete" })?.path).toBe("/posts?idv=complete");
    expect(idCheckDoneOffer({ reason: "accept", return_path: "/posts" })).toBeNull();
    expect(idCheckDoneOffer({ reason: "post", return_path: "https://evil.example" })).toBeNull();
    expect(idCheckDoneOffer({ reason: "post", return_path: "/\\evil" })).toBeNull();
    expect(idCheckDoneOffer({ reason: "post", return_path: `/${"a".repeat(500)}` })).toBeNull();
    expect(idCheckDoneOffer(null)).toBeNull();
  });
});

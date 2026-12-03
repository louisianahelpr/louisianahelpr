/**
 * Fix queue 12-03, packet Q1-12: the edge halves of FTU-1436 / FTU-1701. A poster whose first offer was refused for
 * the ID check verified, then read "Your ID check is done. You're all set." with a link to Home, and took it that the
 * offer went out; it never did. stripe-idv-start now keeps why the check opened ("post", the offer refusal) and the
 * page to go back to; stripe-idv-webhook's verified notice says the offer wasn't sent and links back there.
 *
 * @mutate supabase/functions/stripe-idv-start/index.ts |         reason: offerReason,\n |         \n
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |         const forOffer = md.reason === "post"; |         const forOffer = false;
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |           link: forOffer && offerBack ? offerBack : "/home", |           link: "/home",
 *
 * Review round (12-03): the resumed session is brought up to date, the verified email says it too, and the notice
 * reads in Spanish.
 * @mutate supabase/functions/stripe-idv-start/index.ts |           if ((md.reason ?? "") !== offerReason \|\| (md.return_path ?? "") !== returnPath) { |           if (false) {
 * @mutate supabase/functions/send-account-status-email/index.ts |     const forOffer = rawForOffer === true |     const forOffer = false
 * @mutate supabase/functions/send-account-status-email/index.ts |   const destination = `${siteUrl}${offer.forOffer && offer.offerPath ? offer.offerPath : '/home'}` |   const destination = `${siteUrl}/home`
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Your ID is verified. Your offer wasn't sent yet, so go back and send it now.", |   ["Your ID is verified. Your offer was not sent yet, so go back and send it now.",
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "../edge/mocks/stripe";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { emailRenders, resetEmailMocks } from "../edge/mocks/email";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "../helpers/blankNonCode";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
});

async function startWith(body: Record<string, unknown>) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc123",
  });
  const fn = await loadEdgeFunction("stripe-idv-start");
  scenario.authUser = { id: "poster-1", email: "poster@test.com" };
  scenario.reads.profiles = { rows: [{ idv_status: null, idv_session_id: null, full_name: "Pat P" }] };
  scenario.rpc.claim_idv_attempt = { claimed: true, reason: null, attempt: 1, max_attempts: 3 };
  stripeMock.identity.verificationSessions.create.mockResolvedValue({ id: "vs_1", url: "https://verify.stripe.com/vs_1" });
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body }));
  expect(res.status).toBe(200);
  return stripeMock.identity.verificationSessions.create.mock.calls[0][0] as { metadata: Record<string, string> };
}

async function verifiedWith(metadata: Record<string, string>) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    STRIPE_IDV_WEBHOOK_SECRET: "whsec_idv",
  });
  const fn = await loadEdgeFunction("stripe-idv-webhook");
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: "evt_q112",
    type: "identity.verification_session.verified",
    data: { object: { id: "vs_1", metadata: { user_id: "poster-1", ...metadata } } },
  });
  stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({
    id: "vs_1",
    verified_outputs: { first_name: "Pat", last_name: "P", dob: { year: 1990, month: 1, day: 2 } },
    last_verification_report: { document: {}, selfie: {} },
  });
  scenario.rpc.identity_fingerprint = "a".repeat(64);
  scenario.rpc.enforce_retained_ban = { banned: false };
  scenario.rpc.flag_possible_ban_evasion_by_identity = { flagged: false };
  scenario.writeSelectRows.profiles = [{ user_id: "poster-1" }];
  const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
  expect(res.status).toBe(200);
  const n = scenario.writes.find((w) => w.table === "notifications");
  return n?.payload as { message: string; link: string };
}

describe("Q1-12 edge: FTU-1436 / FTU-1701", () => {
  it("FTU-1436: stripe-idv-start keeps the offer reason and the page to go back to (only the known word)", async () => {
    const md = await startWith({ return_path: "/jobs?tab=posted", reason: "post" });
    expect(md.metadata).toMatchObject({ user_id: "poster-1", reason: "post", return_path: "/jobs?tab=posted" });
    resetStripeMock();
    resetSupabaseMock();
    const other = await startWith({ return_path: "//evil.example", reason: "<script>" });
    expect(other.metadata.reason).toBe("");
    expect(other.metadata.return_path).toBe("/home");
  });

  it("FTU-1436: the verified notice after a refused offer says it wasn't sent and links back; any other reason keeps the old words", async () => {
    const offer = await verifiedWith({ reason: "post", return_path: "/jobs?tab=posted" });
    expect(offer.message).toBe("Your ID is verified. Your offer wasn't sent yet, so go back and send it now.");
    expect(offer.link).toBe("/jobs?tab=posted");
    resetStripeMock();
    resetSupabaseMock();
    const other = await verifiedWith({ reason: "", return_path: "/jobs/abc" });
    expect(other.message).toBe("Your ID check is done. You're all set.");
    expect(other.link).toBe("/home");
    resetStripeMock();
    resetSupabaseMock();
    const badPath = await verifiedWith({ reason: "post", return_path: "https://evil.example" });
    expect(badPath.link).toBe("/home");
  });

  it("FTU-1701 / FTU-1436: a resumed session from an earlier check gets the offer reason and page before it is handed back", async () => {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_test_abc123",
    });
    const fn = await loadEdgeFunction("stripe-idv-start");
    scenario.authUser = { id: "poster-1", email: "poster@test.com" };
    scenario.reads.profiles = { rows: [{ idv_status: "pending", idv_session_id: "vs_old", full_name: "Pat P" }] };
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({
      id: "vs_old", status: "requires_input", url: "https://verify.stripe.com/vs_old",
      metadata: { user_id: "poster-1", full_name: "Pat P", reason: "", return_path: "/home" },
    });
    stripeMock.identity.verificationSessions.update.mockResolvedValue({ id: "vs_old" });
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: { return_path: "/jobs?tab=posted", reason: "post" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe("https://verify.stripe.com/vs_old");
    expect(stripeMock.identity.verificationSessions.update).toHaveBeenCalledWith("vs_old", {
      metadata: { user_id: "poster-1", full_name: "Pat P", reason: "post", return_path: "/jobs?tab=posted" },
    });
    // No new session, no attempt used.
    expect(stripeMock.identity.verificationSessions.create).not.toHaveBeenCalled();

    // Stripe refuses the update: the check still resumes.
    stripeMock.identity.verificationSessions.update.mockReset();
    stripeMock.identity.verificationSessions.update.mockRejectedValue(new Error("rate limited"));
    const again = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: { return_path: "/jobs?tab=posted", reason: "post" } }));
    expect(again.status).toBe(200);
    expect((await again.json()).url).toBe("https://verify.stripe.com/vs_old");

    // Already up to date: no update call.
    stripeMock.identity.verificationSessions.update.mockReset();
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({
      id: "vs_old", status: "requires_input", url: "https://verify.stripe.com/vs_old",
      metadata: { user_id: "poster-1", reason: "post", return_path: "/jobs?tab=posted" },
    });
    await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: { return_path: "/jobs?tab=posted", reason: "post" } }));
    expect(stripeMock.identity.verificationSessions.update).not.toHaveBeenCalled();
  });

  it("FTU-1436: the verified email says the offer wasn't sent and its button goes back there; a bad page or no offer keeps Home", async () => {
    async function send(body: Record<string, unknown>) {
      resetSupabaseMock();
      resetEmailMocks();
      setEnv({
        SUPABASE_URL: "https://x.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "service-key",
        RESEND_API_KEY: "re_test",
        CRON_SECRET: "cron-secret",
        APP_URL: "https://louisianahelpr.com",
      });
      const fn = await loadEdgeFunction("send-account-status-email");
      scenario.reads.profiles = { rows: [{ full_name: "Pat P", email: "pat@example.com", is_seed: false }] };
      const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer service-key" }, body: { userId: "poster-1", status: "verified", ...body } }));
      expect(res.status).toBe(200);
      const el = emailRenders[0] as { props: { forOffer?: boolean; ctaUrl: string } };
      return { forOffer: el.props.forOffer, redirect: decodeURIComponent(new URL(el.props.ctaUrl).searchParams.get("redirect") ?? "") };
    }
    const offer = await send({ forOffer: true, offerPath: "/jobs?tab=posted" });
    expect(offer.forOffer).toBe(true);
    expect(offer.redirect).toMatch(/\/jobs\?tab=posted$/);
    const bad = await send({ forOffer: true, offerPath: "//evil.example" });
    expect(bad.redirect).toMatch(/\/home$/);
    const plain = await send({});
    expect(plain.forOffer).toBe(false);
    expect(plain.redirect).toMatch(/\/home$/);

    // The template's words for it, and the webhook passes both.
    const tpl = code("supabase/functions/_shared/email-templates/account-status.tsx");
    expect(tpl).toContain("Your offer wasn&apos;t sent yet, so go back and send it now.");
    expect(tpl).toContain("label={forOffer ? 'Send your offer' : copy.cta}");
    expect(code("supabase/functions/stripe-idv-webhook/index.ts")).toContain('body: { userId, status: "verified", forOffer, offerPath: forOffer ? offerBack : null },');
  });

  it("FTU-1436: the verified notices (title and both messages) read in Spanish", () => {
    expect(noticeInSpanish("ID check done")).toBe("Revisión de identidad lista");
    expect(noticeInSpanish("Your ID is verified. Your offer wasn't sent yet, so go back and send it now."))
      .toBe("Su identidad está verificada. Su oferta todavía no se ha enviado, así que vuelva y envíela ahora.");
    expect(noticeInSpanish("Your ID check is done. You're all set.")).toBe("Terminó su revisión de identidad. Ya está todo listo.");
  });
});

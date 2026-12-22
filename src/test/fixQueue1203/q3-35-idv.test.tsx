/**
 * Fix queue 1203 Q3-35, FTU-1443: "With our team" hid why Stripe failed. The webhook now saves Stripe's
 * last_error.code (profiles.idv_failure_code, migration 20261209120000 + src/test/pglite/idvFailureCode.pglite.mjs),
 * and the sheet says in one line what went wrong, leads with "Try again with Stripe" for a retake-able code, and
 * says what waiting blocks.
 *
 * @mutate src/components/identity/IdentityCheckSheet.tsx |   const retryLeads = staleReview \|\| missKey !== null; |   const retryLeads = staleReview;
 * @mutate src/components/identity/idvMissLine.ts |   selfie_face_mismatch: "idv.miss.selfieMatch", |
 * @mutate src/components/identity/IdentityCheckSheet.tsx |   const waitLine = canRestart && !staleReview; |   const waitLine = false;
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |         updateData.idv_failure_code = session.last_error?.code ?? null; |
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |           idv_failure_code: null,\n          legacy_manual_review: false, |           legacy_manual_review: false,
 * @mutate supabase/functions/stripe-idv-start/index.ts |                 idv_failure_code: null,\n | \n
 * @mutate supabase/migrations/20261221210701_payout_reminders_wait_while_stripe_checks.sql |     'idv_failure_code',\n |     'idv_failure_code_unused',\n
 *
 * Review fixes (12-09): the grant-sync cron gives `authenticated` UPDATE on every profiles column NOT in
 * profiles_locked_update_columns(), so the column is in the newest locked list (PGlite runs the real sync); and an
 * older attempt's code is cleared when a stranded pending check is queued for review and when consent is declined.
 */
import { act, render, screen } from "@testing-library/react";
import { join } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { enIdentity } from "@/lib/i18n/enIdentity";
import { esIdentity } from "@/lib/i18n/esIdentity";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "../edge/mocks/stripe";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const state = {
  profile: { idv_status: "manual_review", updated_at: new Date().toISOString(), idv_failure_code: null as string | null },
};

vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => chain, maybeSingle: async () => ({ data: null, error: null }) };
  return { supabase: { from: () => chain, functions: { invoke: async () => ({ data: null, error: null }) }, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } } };
});
const stable = { user: { id: "u1" }, refresh: async () => {} };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: stable.user, profile: state.profile, refresh: stable.refresh }) }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

import { IdentityCheckHost } from "@/components/identity/IdentityCheckSheet";
import { closeIdentityCheck, openIdentityCheck } from "@/lib/identityCheck";

beforeEach(() => { setIdentityCheckOn(true); closeIdentityCheck(); });
afterEach(() => setIdentityCheckOn(false));

const isPrimary = (el: HTMLElement) => el.className.split(/\s+/).includes("btn-grad-primary");

async function openSheet() {
  render(<MemoryRouter initialEntries={["/post-job"]}><IdentityCheckHost /></MemoryRouter>);
  await act(async () => { openIdentityCheck("post"); });
  await act(async () => { await Promise.resolve(); });
}

describe("Q3-35 FTU-1443", () => {
  it("FTU-1443: a selfie mismatch says so in one plain line, and 'Try again with Stripe' leads", async () => {
    state.profile = { ...state.profile, idv_failure_code: "selfie_face_mismatch" };
    await openSheet();
    const sheet = screen.getByTestId("identity-check-sheet");
    expect(sheet.textContent).toContain("Stripe couldn't match your selfie to the ID.");
    expect(sheet.textContent).toContain(enIdentity["idv.with_team.wait"]);
    const restart = screen.getByTestId("identity-check-restart");
    expect(isPrimary(restart)).toBe(true);
    expect(screen.queryByText("Got it")).toBeNull();
  });

  it("FTU-1443: a blurry ID photo (document_unverified_other) says Stripe couldn't read it", async () => {
    state.profile = { ...state.profile, idv_failure_code: "document_unverified_other" };
    await openSheet();
    expect(screen.getByTestId("identity-check-sheet").textContent).toContain("Stripe couldn't read your ID photo.");
  });

  it("FTU-1443: no code (or one a retake can't fix) keeps 'Got it' first, still says what waiting blocks", async () => {
    for (const code of [null, "selfie_manipulated"]) {
      closeIdentityCheck();
      state.profile = { ...state.profile, idv_failure_code: code };
      const { unmount } = render(<MemoryRouter initialEntries={["/post-job"]}><IdentityCheckHost /></MemoryRouter>);
      await act(async () => { openIdentityCheck("post"); });
      await act(async () => { await Promise.resolve(); });
      const sheet = screen.getByTestId("identity-check-sheet");
      expect(sheet.textContent).not.toMatch(/Stripe couldn't (read|match|use)/);
      expect(sheet.textContent).toContain("Until it's done you can't head out on a job or send an offer.");
      expect(isPrimary(screen.getByTestId("identity-check-primary"))).toBe(true);
      expect(screen.getByTestId("identity-check-primary").textContent).toBe("Got it");
      unmount();
    }
  });

  it("FTU-1443: every new line is in Spanish, with no em dash", () => {
    const keys = ["idv.with_team.wait", "idv.miss.document", "idv.miss.expired", "idv.miss.docType", "idv.miss.selfieMatch", "idv.miss.selfie"] as const;
    for (const k of keys) {
      expect(enIdentity[k]).toBeTruthy();
      expect(esIdentity[k]).toBeTruthy();
      expect(esIdentity[k]).not.toBe(enIdentity[k]);
      expect(`${enIdentity[k]} ${esIdentity[k]}`).not.toMatch(/—/);
    }
  });

  it("FTU-1443: the webhook saves Stripe's last_error.code on requires_input", async () => {
    resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_IDV_WEBHOOK_SECRET: "whsec_idv" });
    const fn = await loadEdgeFunction("stripe-idv-webhook");
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_idv_code",
      type: "identity.verification_session.requires_input",
      data: { object: { id: "vs_code1", metadata: { user_id: "user-1" }, last_error: { code: "selfie_face_mismatch", reason: "The selfie did not match." } } },
    });
    scenario.reads.user_roles = { rows: [] };
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
    const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
    expect(res.status).toBe(200);
    const w = scenario.writes.find((x) => x.table === "profiles" && x.op === "update" && "idv_status" in ((x.payload as object) ?? {}));
    expect(w?.payload).toMatchObject({ idv_status: "manual_review", idv_failure_code: "selfie_face_mismatch" });
  });

  const profileStatusWrite = () =>
    scenario.writes.find((x) => x.table === "profiles" && x.op === "update" && "idv_status" in ((x.payload as object) ?? {}));

  it("FTU-1443 review: a declined consent clears an older attempt's Stripe code", async () => {
    resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_IDV_WEBHOOK_SECRET: "whsec_idv" });
    const fn = await loadEdgeFunction("stripe-idv-webhook");
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_idv_consent_code",
      type: "identity.verification_session.requires_input",
      data: { object: { id: "vs_consent2", metadata: { user_id: "user-1" }, last_error: { code: "consent_declined", reason: "The user declined to grant consent to collect and verify their data." } } },
    });
    scenario.reads.user_roles = { rows: [] };
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
    const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
    expect(res.status).toBe(200);
    const payload = profileStatusWrite()?.payload as Record<string, unknown> | undefined;
    expect(payload).toMatchObject({ idv_status: "not_started" });
    expect(payload && "idv_failure_code" in payload).toBe(true);
    expect(payload?.idv_failure_code).toBeNull();
  });

  it("FTU-1443 review: a stranded pending check queued for review clears an older attempt's Stripe code", async () => {
    resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_test_abc" });
    const fn = await loadEdgeFunction("stripe-idv-start");
    scenario.authUser = { id: "helper-1", email: "helper@test.com" };
    scenario.reads.profiles = { rows: [{ idv_status: "pending", idv_session_id: null, full_name: "Dana R" }] };
    scenario.rpc.claim_idv_attempt = { claimed: false, reason: "attempt_limit_reached", attempt: 1, max_attempts: 1 };
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: {} }));
    expect(res.status).toBe(429);
    expect(stripeMock.identity.verificationSessions.create).not.toHaveBeenCalled();
    const payload = profileStatusWrite()?.payload as Record<string, unknown> | undefined;
    expect(payload).toMatchObject({ idv_status: "manual_review", idv_failure_reason: "The earlier ID check could not be resumed" });
    expect(payload && "idv_failure_code" in payload).toBe(true);
    expect(payload?.idv_failure_code).toBeNull();
  });

  it("FTU-1443 review: idv_failure_code is in the NEWEST profiles_locked_update_columns(), so the grant-sync cron never lets a member write it", () => {
    const d = effectiveDefs(join(process.cwd(), "supabase", "migrations")).get("profiles_locked_update_columns");
    expect(d).toBeDefined();
    const listed = [...blankSqlComments(d!.stmt).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(listed.length).toBeGreaterThan(15);
    expect(listed).toEqual(expect.arrayContaining(["idv_failure_code", "phone", "ban_status", "auto_suspended_until"]));
  });
});

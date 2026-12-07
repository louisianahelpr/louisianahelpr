/**
 * Fix queue 1203, packet Q1-21 (Jobs: Payouts and earnings), the payout card (PayoutSetupForm).
 *
 * JOB-324: a rejected or under-review payout account showed "Checking your bank" forever, with no button.
 * @mutate src/components/payouts/payoutAccountState.ts |   const closedByStripe = connected && !payoutsOn && !!reason && reason.startsWith("rejected."); |   const closedByStripe = false;
 * @mutate src/components/payouts/payoutAccountState.ts |   const underReview = connected && !payoutsOn && reason === "under_review"; |   const underReview = false;
 * JOB-328 (same problem: FTU-1459): payouts on but Stripe wants more drew "Payouts are on" AND "That bank didn't
 * connect", with no button.
 * @mutate src/components/payouts/payoutAccountState.ts |   const ready = payoutsOn && submitted && due === 0; |   const ready = payoutsOn && submitted;
 * @mutate src/components/PayoutSetupForm.tsx | (!status?.details_submitted \|\| acct.stripeWantsMore) | (!status?.details_submitted)
 * JOB-326: with a payout failure open, the card still said "Payouts are on" for the bank that sent it back.
 * @mutate src/components/PayoutSetupForm.tsx |       {isFullyOnboarded && !openPayoutFailure && ( |       {isFullyOnboarded && (
 * @mutate src/components/payouts/PayoutAccountNotes.tsx |   const latest = failures[0] as OpenFailure \| undefined; |   const latest = undefined as OpenFailure \| undefined;
 * JOB-326 review: with payouts off after the failure, the card said "That bank didn't connect. Nothing was charged and
 * nothing is lost." under the red payout-failed card; it now says the payout came back and drops that line.
 * @mutate src/components/payouts/PayoutAccountNotes.tsx |   const latest = failures[0] as OpenFailure \| undefined; |   const latest = acct.payoutsOn ? failures[0] : undefined;
 * @mutate src/components/PayoutSetupForm.tsx | {(!didNotConnect \|\| !openPayoutFailure) && (<p | {true && (<p
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));
const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    auth: { getUser: async () => ({ data: { user: { id: "helper-1" } }, error: null }) },
  },
}));
let statusFixture: Record<string, unknown> | null = null;
let methodsFixture: Record<string, unknown>[] = [];
vi.mock("@/lib/payoutSetupQueries", () => ({
  fetchPayoutStatus: async () => statusFixture,
  fetchPayoutMethods: async () => methodsFixture,
  payoutStatusQueryOptions: {},
  payoutMethodsQueryOptions: {},
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "helper-1" }, ready: true, session: null }) }));
let openFailures: { id: string; amount_cents: number; failure_code: string | null; failed_at: string }[] = [];
vi.mock("@/components/money/payoutProblems", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/money/payoutProblems")>()),
  useOpenPayoutFailures: () => ({ data: openFailures }),
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => undefined) }));
vi.mock("@/lib/authRedirects", () => ({ getPublicReturnUrl: () => "https://louisianahelpr.com/profile", getPublicSiteUrl: () => "https://louisianahelpr.com" }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: { PayoutSetupStarted: "s", PayoutSetupCompleted: "c" } }));
vi.mock("@/lib/ppoAttribution", () => ({ ppoTrackingProps: () => ({}) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { PayoutSetupForm } from "@/components/PayoutSetupForm";

const BANK = [{ id: "ba_1", type: "bank_account", last4: "6789", bank_name: "Chase", brand: null, default_for_currency: true }];
const SUBMITTED_OFF = { connected: true, details_submitted: true, payouts_enabled: false, transfers_status: "inactive", requirements: [] };
const ON = { connected: true, details_submitted: true, payouts_enabled: true, transfers_status: "active", requirements: [] };

function renderForm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <PayoutSetupForm />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const actionsSent = () => invokeMock.mock.calls
  .map(([, opts]) => (opts as { body?: { action?: string } } | undefined)?.body?.action)
  .filter((a) => a && a !== "status" && a !== "list_payout_methods");

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { url: "https://connect.stripe.com/setup/x" }, error: null });
  statusFixture = null;
  methodsFixture = [];
  openFailures = [];
});

describe("JOB-324: Stripe closed or is reviewing the payout account", () => {
  it("JOB-324: a rejected account says Stripe closed it and offers a new one (onboard, which replaces a rejected account)", async () => {
    statusFixture = { ...SUBMITTED_OFF, disabled_reason: "rejected.other" };
    renderForm();
    await screen.findByText("Stripe closed this payout account");
    expect(text()).not.toContain("Checking your bank");
    fireEvent.click(screen.getByRole("button", { name: /Set up a new payout account with Stripe/ }));
    await waitFor(() => expect(actionsSent()).toEqual(["onboard"]));
    expect(screen.getByRole("button", { name: /Reset & start fresh/ })).toBeInTheDocument();
  });

  it("JOB-324: an account under review says so, with a link to Help, and offers nothing to press at Stripe", async () => {
    statusFixture = { ...SUBMITTED_OFF, disabled_reason: "under_review" };
    renderForm();
    await screen.findByText("Stripe is reviewing your account");
    expect(text()).toContain("This can take a few days.");
    expect(text()).not.toContain("Checking your bank");
    expect(screen.getByRole("link", { name: /Talk to a real person/ }).getAttribute("href")).toBe("/help");
    expect(screen.queryByRole("button", { name: /Stripe/ })).toBeNull();
  });

  it("JOB-324: Stripe still checking (no reason, or pending_verification) keeps Checking your bank", async () => {
    for (const disabled_reason of [null, "requirements.pending_verification"]) {
      statusFixture = { ...SUBMITTED_OFF, disabled_reason };
      const view = renderForm();
      await screen.findByText("Checking your bank");
      expect(screen.queryByText("Stripe closed this payout account")).toBeNull();
      view.unmount();
    }
  });
});

describe("JOB-328 / FTU-1459: payouts on, but Stripe wants one more thing", () => {
  it("JOB-328: one state, not two: Stripe needs one more thing, the due date, and a Finish with Stripe button", async () => {
    statusFixture = { ...ON, requirements: ["individual.verification.document"], current_deadline: Date.UTC(2027, 0, 15, 18) / 1000 };
    methodsFixture = BANK;
    renderForm();
    await screen.findByText("Stripe needs one more thing");
    expect(text()).toContain("Your payouts are on for now. Finish this before Stripe pauses them.");
    expect(text()).toContain("Due by Jan 15.");
    expect(screen.queryByText("Payouts are on")).toBeNull();
    expect(screen.queryByText("That bank didn't connect")).toBeNull();
    expect(screen.queryByText("One more step")).toBeNull();
    // Payouts are on: no reset of a working account is offered.
    expect(screen.queryByRole("button", { name: /Reset & start fresh/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Finish with Stripe/ }));
    await waitFor(() => expect(actionsSent()).toEqual(["update_onboarding"]));
  });

  it("JOB-328: with nothing due it is plain Payouts are on", async () => {
    statusFixture = ON;
    methodsFixture = BANK;
    renderForm();
    await screen.findByText("Payouts are on");
    expect(screen.queryByText("Stripe needs one more thing")).toBeNull();
    expect(screen.queryByRole("button", { name: /Finish with Stripe/ })).toBeNull();
  });
});

describe("JOB-326: an open payout failure replaces Payouts are on", () => {
  it("JOB-326: the card says the payout came back from which bank, why, and the fix is the primary button", async () => {
    statusFixture = ON;
    methodsFixture = BANK;
    openFailures = [{ id: "f1", amount_cents: 4200, failure_code: "account_closed", failed_at: "2026-12-01T00:00:00Z" }];
    renderForm();
    await screen.findByText("Your payout didn't go through");
    await waitFor(() => expect(text()).toContain("$42.00 came back from bank ending 6789. The bank account is closed. Fix your bank on Stripe so it can be sent again."));
    expect(screen.queryByText("Payouts are on")).toBeNull();
    expect(text()).not.toContain("Payouts run automatically");
    const fix = screen.getByRole("button", { name: /Fix your bank on Stripe/ });
    expect(fix.className).toContain("btn-grad-primary");
    expect(screen.queryByRole("button", { name: /Manage payouts on Stripe/ })).toBeNull();
    fireEvent.click(fix);
    await waitFor(() => expect(actionsSent()).toEqual(["dashboard"]));
  });
});

describe("JOB-326 review: a failed payout after which Stripe turned payouts off", () => {
  it("JOB-326: the card says the payout came back and drops the 'nothing was charged' line", async () => {
    statusFixture = { connected: true, details_submitted: true, payouts_enabled: false, transfers_status: "inactive", requirements: ["external_account"], disabled_reason: "requirements.past_due" };
    methodsFixture = BANK;
    openFailures = [{ id: "f1", amount_cents: 4200, failure_code: "account_closed", failed_at: "2026-12-01T00:00:00Z" }];
    renderForm();
    await screen.findByText("Your payout didn't go through");
    await waitFor(() => expect(text()).toContain("$42.00 came back from bank ending 6789."));
    expect(text()).not.toContain("Nothing was charged and nothing is lost");
  });
  it("JOB-326: with no failure open, the same account still gets the 'nothing was charged' line", async () => {
    statusFixture = { connected: true, details_submitted: true, payouts_enabled: false, transfers_status: "inactive", requirements: ["external_account"], disabled_reason: "requirements.past_due" };
    methodsFixture = BANK;
    renderForm();
    await screen.findByText("That bank didn't connect");
    expect(text()).toContain("Nothing was charged and nothing is lost");
    expect(screen.queryByText("Your payout didn't go through")).toBeNull();
  });
});

describe("JOB-324 JOB-326 JOB-328: the new words, in English and Spanish, read like a person", () => {
  const KEYS = ["mny.ps.closedTitle", "mny.ps.closedBody", "mny.ps.newAccount", "mny.ps.reviewTitle", "mny.ps.reviewBody", "mny.ps.reviewHelp",
    "mny.ps.graceTitle", "mny.ps.graceBody", "mny.ps.graceDue", "mny.ps.finishStripe", "mny.ps.pfBody", "mny.ps.pfBodyNoBank", "mny.ps.pfFix"] as const;
  it("JOB-324 JOB-326 JOB-328: every key is in both dictionaries, Spanish is not the English, no em dash, no exclamation", () => {
    expect(KEYS.length).toBeGreaterThan(10);
    const en = enMoneyPages as Record<string, string>;
    const es = esMoneyPages as Record<string, string>;
    for (const k of KEYS) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      for (const w of [en[k], es[k]]) {
        expect(w, k).not.toMatch(/—|!|seamless|effortless|unlock|journey/i);
      }
    }
  });
  it("JOB-324 JOB-326 JOB-328: the card draws each new English line from its key (wordInLang fallback matches the dictionary)", () => {
    const src = readFileSync(join(process.cwd(), "src/components/payouts/PayoutAccountNotes.tsx"), "utf8")
      + readFileSync(join(process.cwd(), "src/components/PayoutSetupForm.tsx"), "utf8");
    for (const k of ["mny.ps.closedTitle", "mny.ps.reviewTitle", "mny.ps.graceTitle", "mny.ps.finishStripe", "mny.ps.newAccount", "mny.ps.pfFix"] as const) {
      expect(src).toContain(`wordInLang("${k}", "${(enMoneyPages as Record<string, string>)[k]}")`);
    }
  });
});

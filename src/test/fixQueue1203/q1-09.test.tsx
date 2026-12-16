/**
 * Fix queue 12-03, packet Q1-09 (Jobs: paying to post), the checkout return screen.
 *
 * JOB-097 (same problem: FTU-0267): a bank (ACH) payer came back to "We couldn't confirm your payment", an alert
 *   triangle and "usually lands within a minute... contact support". A bank Checkout completes with the job still
 *   'unpaid' and its PaymentIntent stored (jobAwaitsBankPayment), and it settles in up to 4 business days. The page
 *   now reads stripe_payment_intent_id, stops polling and says the bank payment is on its way.
 * Review 12-06 (JOB-097 / FTU-0267 / FTU-0268): "See your posted jobs" on the bank-pending and unconfirmed screens went
 *   to /posts?job=<id>. The job is still 'unpaid', in no Posted bucket, so Posts toasted "That job is no longer in
 *   Posted." right after "your job is on its way". Those two buttons now open plain Posts (the funded screen keeps
 *   its ?job= link to the job's card).
 * FTU-0268: a failed payment ("Your payment didn't go through") sent the poster to Posts, where an unpaid job never
 *   shows. Its primary button is now Try again, which opens Post a job (where the draft card is), and the words say
 *   so. The unconfirmed bodies no longer send the poster to look for the job in Posts.
 *
 * @mutate src/pages/post-job/PaymentSuccess.tsx |         if (jobAwaitsBankPayment(data)) { |         if (false) {
 * @mutate src/pages/post-job/PaymentSuccess.tsx | customer_id, status, stripe_payment_intent_id") | customer_id, status")
 * @mutate src/pages/post-job/PaymentSuccess.tsx | onClick={confirmState === "not_held" ? handleTryPaymentAgain : () => handleViewApplicants(false)} | onClick={() => handleViewApplicants(false)}
 * @mutate src/pages/post-job/PaymentSuccess.tsx | onClick={confirmState === "not_held" ? handleTryPaymentAgain : () => handleViewApplicants(false)} | onClick={confirmState === "not_held" ? handleTryPaymentAgain : () => handleViewApplicants()}
 * @mutate src/pages/post-job/paymentReturnCopy.ts |         : state === "bank_pending" ? t("postJob.ret.bankHeading") |         : state === "bank_pending" ? "We couldn't confirm your payment."
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const JOB_ID = "10000000-0000-4000-8000-000000000001";
const POSTER = "20000000-0000-4000-8000-000000000002";

let jobsLookup: { data: unknown; error: unknown } = { data: null, error: null };
const maybeSingle = vi.fn(async () => jobsLookup);
const selected: string[] = [];

vi.mock("@/hooks/useMembershipsOn", () => ({ useMembershipsOn: () => false }));
vi.mock("@/lib/jobOfferTargets", () => ({ fetchJobOfferTargets: async () => new Map() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      getSession: () => Promise.resolve({ data: { session: { user: { id: POSTER } } }, error: null }),
    },
    rpc: async () => ({ data: [], error: null }),
    from: () => ({
      select: (cols: string) => {
        selected.push(cols);
        const chain = {
          eq: () => chain,
          not: () => Promise.resolve({ count: 1, error: null }),
          maybeSingle: () => maybeSingle(),
        };
        return chain;
      },
    }),
  },
}));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/lib/analytics", () => ({
  track: vi.fn(),
  AhaEvent: { PaymentMade: "payment_made", FirstPaymentCollected: "first_payment_collected" },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/components/notificationPreferences/SmsPhonePrompt", () => ({ SmsPhonePrompt: () => null }));
const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const { default: PaymentSuccess } = await import("@/pages/post-job/PaymentSuccess");
const { paymentHeading, paymentPageTitle, unknownPaymentBody } = await import("@/pages/post-job/paymentReturnCopy");

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={[`/payment-success?job_id=${JOB_ID}`]}>
      <PaymentSuccess />
    </MemoryRouter>,
  );

beforeEach(() => {
  maybeSingle.mockClear();
  navigateMock.mockReset();
  selected.length = 0;
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => { vi.useRealTimers(); });

describe("Q1-09 checkout return", () => {
  it("JOB-097 (FTU-0267): a bank payment on its way says so at once, with no alert words and no support push", async () => {
    jobsLookup = {
      data: { budget: 120, category: "cleaning", payment_status: "unpaid", customer_id: POSTER, status: "open", stripe_payment_intent_id: "pi_ach_1" },
      error: null,
    };
    renderPage();
    const heading = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(heading).toHaveTextContent("Your bank payment is on its way"));
    // It read the PaymentIntent, and stopped after the first answer (no 4 x 1.5 s poll).
    expect(selected.some((c) => c.includes("stripe_payment_intent_id"))).toBe(true);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/up to 4 business days/);
    expect(text).toMatch(/don't pay again/i);
    expect(text).not.toMatch(/couldn't confirm/i);
    expect(text).not.toMatch(/within a minute/i);
    expect(screen.queryByRole("button", { name: /contact support/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
    // Posts shows a job waiting on its bank payment (PendingBankPayments), so that is where it points.
    // Plain Posts: a ?job= link to an unpaid job toasts "That job is no longer in Posted." (review 12-06).
    fireEvent.click(screen.getByRole("button", { name: /see your posted jobs/i }));
    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith("/posts");
    // The copy itself: its own heading and title, distinct from every other state; no em dash.
    expect(paymentHeading("bank_pending", false)).toBe("Your bank payment is on its way");
    expect(paymentPageTitle("bank_pending", false)).not.toMatch(/unconfirmed/i);
    expect(paymentPageTitle("bank_pending", false)).toBe("Bank payment on its way | Helpr");
    expect(paymentPageTitle("bank_pending", false)).not.toMatch(/\u2014/);
    expect(paymentHeading("bank_pending", false)).not.toBe(paymentHeading("unknown", false));
  });

  it("JOB-097: 'unpaid' with NO PaymentIntent is still a card race, not a bank payment (keeps polling, then unconfirmed)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "unpaid", customer_id: POSTER, status: "open", stripe_payment_intent_id: null }, error: null };
    renderPage();
    await act(async () => { await vi.advanceTimersByTimeAsync(8_000); });
    await waitFor(() => expect(screen.getByText(/double-checking your payment/i)).toBeInTheDocument());
    expect(maybeSingle.mock.calls.length).toBeGreaterThan(1);
    expect(screen.queryByText(/bank payment is on its way/i)).toBeNull();
    // FTU-0268 (review 12-06): the unconfirmed screen's primary button opens plain Posts, never /posts?job=<id>,
    // where the unpaid job is in no bucket and Posts said "That job is no longer in Posted."
    fireEvent.click(screen.getByRole("button", { name: /see your posted jobs/i }));
    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith("/posts");
  });

  it("FTU-0268: a failed payment offers Try again to Post a job (the draft), never Posts, and says how", async () => {
    jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "failed", customer_id: POSTER, status: "open", stripe_payment_intent_id: null }, error: null };
    renderPage();
    await screen.findByText(/your payment didn't go through/i);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/from your posted jobs/i);
    // JOB-104: the retry opens the job's finish link with its details filled in, on any device.
    expect(text).toMatch(/your details are already filled in/);
    expect(screen.queryByRole("button", { name: /see your posted jobs/i })).toBeNull();
    const tryAgain = screen.getAllByRole("button", { name: /try again/i });
    expect(tryAgain).toHaveLength(1);
    fireEvent.click(tryAgain[0]);
    expect(navigateMock).toHaveBeenCalledWith(`/post-job?finish=${JOB_ID}`);
    expect(screen.getByRole("button", { name: /contact support/i })).toBeInTheDocument();
    // The unconfirmed bodies no longer tell the poster to check the job's payment in Posts.
    for (const r of ["no-reference", "not-found", "pending", "unreachable"] as const) {
      expect(unknownPaymentBody(r)).not.toMatch(/posted jobs to (check|see) (this|the) job's payment status/);
      expect(unknownPaymentBody(r)).not.toMatch(/—/);
      expect(unknownPaymentBody(r)).toMatch(/don't pay again/i);
    }
  });
});

/**
 * PaymentSuccess — the screen is only allowed to claim the money is held when
 * it has CONFIRMED that from a successful read.
 *
 * This file exists because the page used to be a static "Payment authorized.
 * Held securely…" card: it asserted the outcome purely because the router had
 * landed here, so every request behind it could 500 and the copy would not
 * change by a single word. Telling someone their money is secured when we have
 * no idea whether it is, is the most damaging bug this app can ship — so the
 * "failed confirmation must NOT render a success claim" behaviour is pinned
 * here permanently rather than left to a sweep that only runs on demand.
 */
// @mutate src/pages/post-job/PaymentSuccess.tsx |   const live = jobStatus === "open" && !alreadyReleased && !directOffer; |   const live = !alreadyReleased && !directOffer;
// The offeree comes only from get_job_offer_targets (offeredHelperPrivacy), never a jobs select.
let offerTargets = new Map<string, string>();
// The "Live now" line reads the memberships switch (F15); off, as for every member today.
vi.mock("@/hooks/useMembershipsOn", () => ({ useMembershipsOn: () => false }));
vi.mock("@/lib/jobOfferTargets", () => ({ fetchJobOfferTargets: async () => offerTargets }));
afterEach(() => { offerTargets = new Map(); });
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, act, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PaymentSuccess from "./PaymentSuccess";

const JOB_ID = "10000000-0000-4000-8000-000000000001";
/** The signed-in account, and by default the job's poster. */
const POSTER = "20000000-0000-4000-8000-000000000002";
/** Another account that can read the job (an admin reads every job). */
const OTHER = "30000000-0000-4000-8000-000000000003";
let viewerId: string | null = POSTER;

/** What the `jobs` confirmation lookup will answer with. */
let jobsLookup: { data: unknown; error: unknown } = { data: null, error: null };

const maybeSingle = vi.fn(async () => jobsLookup);
/** What get_my_job_card_hold answers (Q2399: a card only HELD at posting). */
let cardHoldRead: { data: unknown; error: unknown } = { data: [], error: null };
const getUser = vi.fn(async () => ({ data: { user: null } }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: () => getUser(),
      // AuthShell renders the shared Navbar on web, which reads useAuthReady.
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      getSession: () =>
        Promise.resolve({ data: { session: viewerId ? { user: { id: viewerId } } : null }, error: null }),
    },
    rpc: async () => cardHoldRead,
    from: () => ({
      // The confirmation lookup: .select(...).eq(...).maybeSingle()
      // The analytics count query: .select(..., {count}).eq(...).not(...)
      select: () => {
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

vi.mock("@/lib/haptics", () => ({
  hapticSuccess: vi.fn(),
  hapticLight: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({
  track: vi.fn(),
  AhaEvent: { PaymentMade: "payment_made", FirstPaymentCollected: "first_payment_collected" },
}));

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// JOB-076: the first-post confetti runs only once payment is held; jsdom has no canvas to draw it on.
vi.mock("./firstPostConfetti", () => ({ maybeFireFirstPostConfetti: vi.fn(async () => undefined) }));
// The one-time "Add your phone" ask reads React Query (covered by src/test/smsPhonePrompt.test.ts); not this screen's subject.
vi.mock("@/components/notificationPreferences/SmsPhonePrompt", () => ({ SmsPhonePrompt: () => null }));

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const renderAt = (search = `?job_id=${JOB_ID}`) =>
  render(
    <MemoryRouter initialEntries={[`/payment-success${search}`]}>
      <PaymentSuccess />
    </MemoryRouter>,
  );

/** Every phrasing on this screen that asserts the money is safely held. */
const SUCCESS_CLAIMS = [/payment authorized/i, /your job is live/i, /held securely/i, /is held securely/i];

function expectNoSuccessClaim() {
  for (const claim of SUCCESS_CLAIMS) {
    expect(screen.queryByText(claim)).toBeNull();
  }
  // The escrow promise panel is part of the same claim.
  expect(screen.queryByText(/your money stays protected/i)).toBeNull();
}

describe("PaymentSuccess", () => {
  beforeEach(() => {
    offerTargets = new Map();
    maybeSingle.mockClear();
    getUser.mockClear();
    navigateMock.mockReset();
    jobsLookup = { data: null, error: null };
    viewerId = POSTER;
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("the confirmation read FAILED", () => {
    beforeEach(() => {
      jobsLookup = {
        data: null,
        error: { code: "XX000", message: "simulated query failure", details: null, hint: null },
      };
    });

    it("does NOT claim the payment was authorized or is held", async () => {
      renderAt();
      await screen.findByText(/double-checking your payment/i);
      expectNoSuccessClaim();
    });

    it("says plainly that it could not confirm, without claiming money was or wasn't taken", async () => {
      renderAt();
      const heading = await screen.findByRole("heading", { level: 1 });
      expect(heading).toHaveTextContent(/double-checking your payment/i);
      // Honest about uncertainty in BOTH directions.
      expect(screen.getByText(/can't tell you either way/i)).toBeInTheDocument();
      expect(screen.getByText(/does not mean it failed/i)).toBeInTheDocument();
    });

    it("tells the user what to do next and gives a way out", async () => {
      renderAt();
      await screen.findByText(/double-checking your payment/i);
      expect(screen.getByRole("button", { name: /^go to posts$/i })).toBeInTheDocument(); // FTU-0300
      expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /contact support/i })).toBeInTheDocument();
      expect(screen.getByText(/don't pay again/i)).toBeInTheDocument();
    });

    it("does not offer Share / Post another for a job it can't confirm is funded", async () => {
      renderAt();
      await screen.findByText(/double-checking your payment/i);
      expect(screen.queryByRole("button", { name: /^share job$/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /post another/i })).toBeNull();
    });
  });

  describe("the row says the payment never landed", () => {
    // JOB-104 / JOB-117(c): Try again opens the finish link (the server row, any device), not a device-only draft.
    it("a failed payment's Try again opens the job's finish link", async () => {
      jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "failed", customer_id: POSTER, title: "Yard" }, error: null };
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /^your payment didn't go through$/i });
      expect(screen.getByText(/nothing was charged/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /^try again$/i }));
      expect(navigateMock).toHaveBeenCalledWith(`/post-job?finish=${JOB_ID}`);
    });

    // JOB-104: a card hold released because nobody was hired is not a failed payment.
    // @mutate src/pages/post-job/PaymentSuccess.tsx | const holdReleased = status === "cancelled" && (await readCardHoldState(resolvedJobId)) === "released"; | const holdReleased = false;
    it("a released card hold says the card was not charged, never that the payment failed", async () => {
      cardHoldRead = { data: [{ state: "released", amount_cents: 5200, onboarding_fee_cents: 0 }], error: null };
      jobsLookup = { data: { budget: 50, category: "cleaning", payment_status: "cancelled", customer_id: POSTER, title: "Yard" }, error: null };
      try {
        renderAt();
        await screen.findByRole("heading", { level: 1, name: /^your card was not charged$/i });
        expect(screen.queryByText(/didn't go through/i)).toBeNull();
        expect(screen.getByText(/nobody was hired for "yard"/i)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /^post it again$/i }));
        expect(navigateMock).toHaveBeenCalledWith(`/post-job?rebook=${JOB_ID}`);
      } finally {
        cardHoldRead = { data: [], error: null };
      }
    });

    it("does not render a success claim for payment_status 'failed'", async () => {
      jobsLookup = {
        data: { budget: 120, category: "cleaning", payment_status: "failed", customer_id: POSTER },
        error: null,
      };
      renderAt();
      await screen.findByText(/your payment didn't go through/i);
      expectNoSuccessClaim();
      // …and never quotes an amount as held, even though budget read fine.
      expect(screen.queryByText(/\$120/)).toBeNull();
    });
  });

  // Q2399: payment_status 'held' means the card is only HELD (nothing charged until the hire), so the
  // screen says that, with the hold's own amount, and never the escrow "held securely" copy.
  // @mutate src/pages/post-job/PaymentSuccess.tsx | if (line) setCardHold(line); | if (line) void line;
  describe("the card is only held ('held', card hold at posting)", () => {
    afterEach(() => { cardHoldRead = { data: [], error: null }; });
    it("says the card is on hold for the hold's amount, never that money is held in escrow", async () => {
      jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "held", customer_id: POSTER }, error: null };
      cardHoldRead = { data: [{ state: "held", amount_cents: 12600 }], error: null };
      renderAt();
      await screen.findByText(/your card is on hold for \$126\. you're only charged when you hire someone/i);
      expect(screen.queryByText(/held securely/i)).toBeNull();
    });
    it("a hold carrying the one-time setup fee explains it: included, and paid once", async () => {
      jobsLookup = { data: { budget: 40, category: "cleaning", payment_status: "held", customer_id: POSTER }, error: null };
      cardHoldRead = { data: [{ state: "authorized", amount_cents: 4200, onboarding_fee_cents: 200 }], error: null };
      renderAt();
      await screen.findByText(/your card is on hold for \$42, including the one-time \$2 setup fee\..*the \$2 setup fee is charged once per account\./i);
    });
    it("a far-out job's saved card says when the hold comes", async () => {
      jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "held", customer_id: POSTER }, error: null };
      cardHoldRead = { data: [{ state: "scheduled", amount_cents: 12600 }], error: null };
      renderAt();
      await screen.findByText(/your card is saved\. we'll hold \$126 about 4 days before the job/i);
    });
    it("an unreadable hold names no amount and claims no hold", async () => {
      jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "held", customer_id: POSTER }, error: null };
      cardHoldRead = { data: null, error: { code: "XX000", message: "simulated" } };
      renderAt();
      await screen.findByText(/your job is posted\. you're only charged when you hire someone/i);
      expect(screen.queryByText(/on hold/i)).toBeNull();
      expect(screen.queryByText(/held securely/i)).toBeNull();
    });
  });

  describe("the webhook hasn't landed yet ('unpaid')", () => {
    it("ends on 'couldn't confirm', never on a success claim", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      jobsLookup = {
        data: { budget: 120, category: "cleaning", payment_status: "unpaid", customer_id: POSTER },
        error: null,
      };
      renderAt();
      // Poll window is 4 attempts × 1.5s.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(8_000);
      });
      await waitFor(() => {
        expect(screen.getByText(/double-checking your payment/i)).toBeInTheDocument();
      });
      expectNoSuccessClaim();
      expect(screen.getByText(/this page updates by itself/i)).toBeInTheDocument();
    });

    // JOB-126: a slow webhook is not a dead end; the page keeps checking and switches to held when the row lands.
    // @mutate src/pages/post-job/paymentReturnPolling.ts | export const BACKGROUND_POLL_ATTEMPTS = 14; | export const BACKGROUND_POLL_ATTEMPTS = 0;
    it("keeps checking in the background and switches to held when the webhook lands", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "unpaid", customer_id: POSTER }, error: null };
      renderAt();
      await act(async () => { await vi.advanceTimersByTimeAsync(8_000); });
      await waitFor(() => expect(screen.getByText(/this page updates by itself/i)).toBeInTheDocument());
      jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "escrow", customer_id: POSTER, status: "open" }, error: null };
      await act(async () => { await vi.advanceTimersByTimeAsync(40_000); });
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
    });
  });

  // Audit 11-21 (L29): a well-formed id whose read answers with no row was told "We couldn't reach our records".
  // lh-money-escrow review: an empty read keeps polling; not-found only when every attempt is empty.
  // @mutate src/pages/post-job/PaymentSuccess.tsx |           lastNoRow = true;\n          continue; |           lastNoRow = true;\n          break;
  // @mutate src/pages/post-job/PaymentSuccess.tsx | sawReadError ? "unreachable" : lastNoRow ? "not-found" : "pending" | sawReadError ? "unreachable" : "pending"
  describe("the read answers, but there is no such job on this account", () => {
    it("every attempt empty: says it couldn't confirm the job yet (not that the records were unreachable), never a success or a failure", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      jobsLookup = { data: null, error: null };
      renderAt();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(8_000);
      });
      await waitFor(() => expect(screen.getByText(/double-checking your payment/i)).toBeInTheDocument());
      expectNoSuccessClaim();
      expect(screen.getByText(/couldn't confirm this job on your account yet/i)).toBeInTheDocument();
      expect(screen.getByText(/does not mean your payment failed/i)).toBeInTheDocument();
      expect(screen.queryByText(/couldn't reach our records/i)).toBeNull();
      expect(maybeSingle.mock.calls.length).toBeGreaterThan(1);
    });

    it("an empty first read followed by a held row ends held (a just-paid poster is never told the job is missing)", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      jobsLookup = { data: { budget: 120, category: "cleaning", payment_status: "escrow", customer_id: POSTER, status: "open" }, error: null };
      maybeSingle.mockImplementationOnce(async () => ({ data: null, error: null }));
      renderAt();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      await waitFor(() => {
        expect(maybeSingle.mock.calls.length).toBeGreaterThan(1);
        expect(screen.queryByText(/double-checking your payment/i)).toBeNull();
      });
      expect(screen.queryByText(/couldn't confirm this job on your account/i)).toBeNull();
    });
  });

  describe("no job reference at all", () => {
    it("admits it cannot confirm rather than defaulting to success", async () => {
      renderAt("");
      await screen.findByText(/double-checking your payment/i);
      expectNoSuccessClaim();
      expect(screen.getByText(/may have gone through/i)).toBeInTheDocument();
      // Nothing to re-check, so no dead Try again button.
      expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
      // V-293 (fix queue 12-03 Q3-20): plain words for which payment each button checks.
      expect(screen.getByRole("button", { name: "A job I posted" })).toBeInTheDocument();
    });

    // F141 (owner UI audit 11-09): Declutter uses checkout too, so a page with no job reference offers both lists.
    // @mutate src/pages/post-job/PaymentSuccess.tsx |               {(!resolvedJobId \|\| declutterOrderId) && (\n                <Button\n                  type="button"\n                  variant="outline"\n                  data-testid="payment-success-declutter-orders" |               {false && (\n                <Button\n                  type="button"\n                  variant="outline"\n                  data-testid="payment-success-declutter-orders"
    it("offers 'Something I bought (Declutter)' beside 'A job I posted', and it opens Buying", async () => {
      renderAt("");
      await screen.findByText(/double-checking your payment/i);
      fireEvent.click(screen.getByRole("button", { name: "Something I bought (Declutter)" }));
      expect(navigateMock).toHaveBeenCalledWith("/declutter?tab=buying");
    });
  });

  describe("a malformed job_id (Q305)", () => {
    it("never reaches Postgres and lands on the no-reference state", async () => {
      renderAt("?job_id=e2e-stub");
      await screen.findByText(/double-checking your payment/i);
      expectNoSuccessClaim();
      expect(screen.getByText(/may have gone through/i)).toBeInTheDocument();
      expect(maybeSingle).not.toHaveBeenCalled();
    });
  });

  // OWNER BUG, 2026-10-05: signed in to their admin account, the owner opened
  // /payment-success?job_id=X for a job their OTHER account had paid for and
  // was told "Payment authorized — $10 is held securely", with View Applicants.
  // The page read the job by id alone. Only the job's poster gets the claim;
  // never role-gated, so an admin is just another account here.
  describe("the job belongs to a different account", () => {
    beforeEach(() => {
      viewerId = OTHER;
      jobsLookup = {
        data: { budget: 10, category: "cleaning", payment_status: "escrow", customer_id: POSTER, status: "open" },
        error: null,
      };
    });

    it("makes no payment claim, quotes no amount and offers no poster actions", async () => {
      renderAt();
      const heading = await screen.findByRole("heading", { level: 1, name: /belongs to a different account/i });
      expect(heading).toBeInTheDocument();
      expectNoSuccessClaim();
      expect(screen.queryByText(/\$10/)).toBeNull();
      expect(screen.queryByRole("button", { name: /view applicants/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /^share job$/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /post another/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /go to posts/i })).toBeNull();
      // …and a way back.
      expect(screen.getByRole("button", { name: /go to home/i })).toBeInTheDocument();
    });

    it("treats a job with no poster left (anonymised) as not the viewer's", async () => {
      viewerId = POSTER;
      jobsLookup = {
        data: { budget: 10, category: "cleaning", payment_status: "escrow", customer_id: null },
        error: null,
      };
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /belongs to a different account/i });
      expectNoSuccessClaim();
    });

    it("the poster still gets the claim for the same row", async () => {
      viewerId = POSTER;
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
      expect(screen.getByText("$10")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /view applicants/i })).toBeInTheDocument();
    });
  });

  describe("the payment IS confirmed held", () => {
    beforeEach(() => {
      jobsLookup = {
        data: { budget: 120, category: "cleaning", payment_status: "escrow", customer_id: POSTER, status: "open" },
        error: null,
      };
    });

    // Q1873: paying for a quote job (or any job the kept Post a job draft was
    // not sent to Checkout for) must not delete that unrelated draft.
    // @mutate src/pages/post-job/PaymentSuccess.tsx | if (resolvedJobId) dropDraftPaidAs(resolvedJobId); | void resolvedJobId;
    // @mutate src/hooks/useDraftJob.ts | if (safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY) !== paidJobId) return; | void paidJobId;
    it("keeps a Post a job draft that was sent to Checkout for a DIFFERENT job (Q1873)", async () => {
      localStorage.setItem("helpr_draft_job", JSON.stringify({ title: "Unrelated draft" }));
      localStorage.setItem("helpr_draft_checkout_job", "40000000-0000-4000-8000-000000000004");
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
      expect(localStorage.getItem("helpr_draft_job")).toContain("Unrelated draft");
      expect(localStorage.getItem("helpr_draft_checkout_job")).toBe("40000000-0000-4000-8000-000000000004");
    });

    it("keeps a Post a job draft that was never sent to Checkout (Q1873)", async () => {
      localStorage.setItem("helpr_draft_job", JSON.stringify({ title: "Unsent draft" }));
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
      expect(localStorage.getItem("helpr_draft_job")).toContain("Unsent draft");
    });

    it("drops the draft that WAS sent to Checkout for the paid job", async () => {
      localStorage.setItem("helpr_draft_job", JSON.stringify({ title: "Spent draft" }));
      localStorage.setItem("helpr_draft_checkout_job", JOB_ID);
      // The draft is there before the page mounts, so the wait below is for the
      // drop itself, never satisfied by a first paint (waitForEmptyIsVacuous).
      expect(localStorage.getItem("helpr_draft_job")).toContain("Spent draft");
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
      await waitFor(() => expect(localStorage.getItem("helpr_draft_job") ?? "dropped").toBe("dropped"));
      expect(localStorage.getItem("helpr_draft_checkout_job")).toBeNull();
    });

    it("renders the success claim and the amount", async () => {
      renderAt();
      const heading = await screen.findByRole("heading", { level: 1 });
      expect(heading).toHaveTextContent(/your job is live/i);
      expect(screen.getByText("$120")).toBeInTheDocument();
    });

    // Owner, 2026-10-05: nothing on this screen says the same thing twice. The
    // wordmark's "PAYMENT AUTHORIZED" eyebrow repeated the h1, and a shield box
    // repeated the "held securely until you confirm" line and the Released step.
    // JOB-103: the held sum is budget + urgent bonus; the total with tax and the setup fee is its own sentence.
    // @mutate src/pages/post-job/PaymentSuccess.tsx | setEscrowAmount(data.budget + (typeof data.urgent_fee === "number" ? data.urgent_fee : 0)) | setEscrowAmount(data.budget)
    it("an urgent, taxed first job: holds budget + bonus and says what was paid in all", async () => {
      jobsLookup = {
        data: { budget: 100, urgent_fee: 20, sales_tax_amount: 5.4, onboarding_fee_amount: 2, customer_fee_amount: 0, category: "cleaning", payment_status: "escrow", customer_id: POSTER, status: "open" },
        error: null,
      };
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
      expect(screen.getByText("$120")).toBeInTheDocument();
      expect(screen.getByText(/you paid \$127\.40 in all, including the one-time \$2 setup fee and \$5\.40 sales tax\./i)).toBeInTheDocument();
    });

    it("says each thing once", async () => {
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
      expect(screen.getAllByText(/your job is live/i)).toHaveLength(1);
      expect(screen.queryByText(/your money stays protected/i)).toBeNull();
      expect(screen.getAllByText(/held securely/i)).toHaveLength(1);
    });
// @mutate src/pages/post-job/PaymentSuccess.tsx | <AuthShell hideBack hideHeader centerColumn | <AuthShell hideBack centerColumn eyebrow="Your job is live"

    it("offers the post-payment actions", async () => {
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
      expect(screen.getByRole("button", { name: /view applicants/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^share job$/i })).toBeInTheDocument();
    });

    it("accepts payout_pending as a confirmed payment", async () => {
      jobsLookup = {
        data: { budget: 80, category: "cleaning", payment_status: "payout_pending", customer_id: POSTER, status: "open" },
        error: null,
      };
      renderAt();
      await screen.findByRole("heading", { level: 1, name: /your job is live/i });
    });

    // Q2087 (lh-money-escrow@11679ed9a#3): a completed job paying out was told its money is "held securely — released
    // when you confirm the work is done", though both sides had confirmed.
    it("payout_pending on a completed job: the money is on its way to the Helpr, never 'held until you confirm'", async () => {
      jobsLookup = {
        data: { budget: 80, category: "cleaning", payment_status: "payout_pending", customer_id: POSTER, status: "completed" },
        error: null,
      };
      renderAt();
      expect(await screen.findByText(/was paid\. The work is confirmed, and the money is on its way to your Helpr\./)).toBeInTheDocument();
      expect(screen.queryByText(/held securely/i)).not.toBeInTheDocument();
    });

    it("claims success for an ALREADY-RELEASED job, but with corrected copy (not the escrow sentence)", async () => {
      // ME-041 (lh-money-escrow, 2026-09-04): `released` used to match
      // neither HELD_STATUSES nor NOT_HELD_STATUSES, so re-opening this
      // return URL for a job whose payout had already completed fell
      // through every poll attempt and landed on "we couldn't confirm your
      // payment… please don't pay again" — actively wrong for a payment
      // that had not only succeeded but had already been paid out. The
      // fix is to still claim success (the money really was collected and
      // released), just never say the escrow-specific "released when you
      // confirm the work is done" sentence, which IS false once released.
      jobsLookup = {
        data: { budget: 80, category: "cleaning", payment_status: "released", customer_id: POSTER },
        error: null,
      };
      renderAt();
      const heading = await screen.findByRole("heading", { level: 1 });
      // Paid out already: never "Your job is live" (lh-money-escrow review 2026-10-21 #1).
      expect(heading).toHaveTextContent(/^payment confirmed$/i);
      expect(screen.getByText(/already been released/i)).toBeInTheDocument();
      expect(screen.queryByText(/released when you confirm the work is done/i)).not.toBeInTheDocument();
    });

    it("does NOT claim success for 'refunded' — genuinely ambiguous, unlike 'released'", async () => {
      // A refund means money was taken and then returned — "was this
      // payment confirmed" is a real unresolved question, not the same
      // shape as `released` (taken and definitely kept). Declining to
      // claim success here is still the right call.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      jobsLookup = {
        data: { budget: 80, category: "cleaning", payment_status: "refunded", customer_id: POSTER },
        error: null,
      };
      const view = renderAt();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(8_000);
      });
      await waitFor(() => {
        expect(screen.getByText(/double-checking your payment/i)).toBeInTheDocument();
      });
      expectNoSuccessClaim();
      view.unmount();
    });
  });
});

// Q1788: the stepper's YOU ARE HERE and the primary follow the job's status
// (prod 2026-10-13: an in_progress job still said "Posted — YOU ARE HERE" and
// "View Applicants").
describe("PaymentSuccess follows the job's stage (Q1788)", () => {
  beforeEach(() => {
    navigateMock.mockReset();
    viewerId = POSTER;
    localStorage.clear();
    sessionStorage.clear();
  });

  const cases: Array<[string, string, string]> = [
    ["open", "Posted", "View Applicants"],
    ["accepted", "Hired", "View Job"],
    ["in_progress", "Working", "View Job"],
    ["revision_requested", "Working", "View Job"],
    ["disputed", "Working", "View Job"],
    ["completed", "Done", "View Job"],
  ];

  it("a paid job still waiting for approval is not 'live' (open_jobs_browse lists only open jobs)", async () => {
    jobsLookup = {
      data: { budget: 120, category: "cleaning", payment_status: "escrow", customer_id: POSTER, status: "pending_approval" },
      error: null,
    };
    renderAt();
    await screen.findByRole("heading", { level: 1, name: /^payment confirmed$/i });
  });

  // JOB-102 (audit 12-03): a direct offer said "Live now. Nearby Helprs can see it." and offered "View applicants".
  // @mutate src/pages/post-job/PaymentSuccess.tsx | (directOffer ? wordInLang("pd.b.viewOffer", "View offer") : applicants | (false ? "View offer" : applicants
  // @mutate src/components/postjob/PaymentLifecycleSteps.tsx | (directOffer ? wordInLang("pd.s.offered", DIRECT_OFFER_CAPTION) : liveNowCaption(delayMinutes)) | liveNowCaption(delayMinutes)
  it("a paid direct offer to one Helpr is not 'live': it says the offer is sent and offers View offer", async () => {
    offerTargets = new Map([[JOB_ID, "h1"]]);
    jobsLookup = {
      data: { budget: 120, category: "cleaning", payment_status: "escrow", customer_id: POSTER, status: "open" },
      error: null,
    };
    renderAt();
    await screen.findByRole("heading", { level: 1, name: /^your offer is sent$/i });
    expect(screen.queryByText(/live now/i)).toBeNull();
    expect(screen.getByText(/sent to your helpr\. we'll tell you when they answer\./i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /view applicants/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^view offer$/i }));
    expect(navigateMock).toHaveBeenCalledWith(`/posts?job=${JOB_ID}`);
  });

  it.each(cases)("status %s marks %s and offers %s", async (status, step, primary) => {
    jobsLookup = {
      data: { budget: 120, category: "cleaning", payment_status: "escrow", customer_id: POSTER, status },
      error: null,
    };
    renderAt();
    // Board 56: "live" only while the job is still open; past that, the headline is about the money only
    // (lh-money-escrow review 2026-10-21).
    await screen.findByRole("heading", { level: 1, name: status === "open" ? /your job is live/i : /^payment confirmed$/i });
    // The one tracker (owner, 2026-10-21): the job's step on the same bar as every job surface. Owner pick 11-08
    // (item 3): the bar draws the six steps Hired..Done; a job not yet hired has no bar, only its next line.
    if (step === "Posted") expect(document.querySelector("[data-job-progress] [data-job-steps]")).toBeNull();
    else expect(screen.getByLabelText(step === "Done" ? /^Job progress: all 6 steps done/ : new RegExp(`^Job progress, step \\d of 6: ${step},`))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(primary, "i") })).toBeInTheDocument();
    if (primary !== "View Applicants") expect(screen.queryByRole("button", { name: /view applicants/i })).toBeNull();
  });

  it("the cases reach every one of the four steps", () => {
    expect(new Set(cases.map(([, step]) => step))).toEqual(new Set(["Posted", "Hired", "Working", "Done"]));
  });
});

// Proof this guard can fail: the screen may claim the money is held ONLY for a
// status that proves it is. Widening the held set to the two states that mean
// "we do not know" (unpaid: webhook not landed) and "taken then given back"
// (refunded) makes the page print "Payment authorized / held securely" over
// both — the exact claim this file exists to forbid.
// @mutate src/pages/post-job/PaymentSuccess.tsx |           if (status === "payout_pending") setPayingOut(true); |
// @mutate src/pages/post-job/PaymentSuccess.tsx | const HELD_STATUSES = new Set(["escrow", "payout_pending", "released"]); | const HELD_STATUSES = new Set(["escrow", "payout_pending", "released", "unpaid", "refunded"]);
// @mutate src/components/postjob/PaymentLifecycleSteps.tsx |   const at = Math.min(3, Math.max(0, current)); |   const at = 0;
// @mutate src/pages/post-job/PaymentSuccess.tsx |                 {lifecycleStep === 0 ? (directOffer ? wordInLang("pd.b.viewOffer", "View offer") : applicants === 0 ? t("postJob.ret.seeYourJob") : wordInLang("pd.b.applicants", "View applicants")) : wordInLang("pd.b.viewJob", "View job")} |                 View applicants

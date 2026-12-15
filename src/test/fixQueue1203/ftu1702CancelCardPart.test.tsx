/**
 * FTU-1702 (first-time-user audit 12-03, High): a poster who paid $120.00 and cancelled two days out saw "Back to you
 * $116.22" with nothing saying why, while the policy right below said "No charge for your Helpr's time". On a charged
 * card the refund is what was paid less the card network's part (void-cancelled-payments refundToPayerCents). The
 * dialog now says so beside the amount and in the policy line, in words only (owner 2026-10-25: no fee names or
 * numbers to members). A card only held, or a quote with no number, says nothing extra.
 *
 * @mutate src/components/CancellationDialog.tsx |   const cardPartKept = wasFunded && flatModel && quote?.charge_state === "captured" && backToYouCents !== null; |   const cardPartKept = false;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const invoke = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticSuccess: vi.fn(), hapticLight: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
          in: vi.fn(() => ({ limit: vi.fn(() => Promise.resolve({ data: [], error: null })) })),
        })),
      })),
    })),
    rpc: vi.fn(),
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
  },
}));

import { CancellationDialog } from "@/components/CancellationDialog";
import { CARD_PART_NOT_RETURNED } from "@/components/cancellationDialog/CancelDialogNotices";

const props = {
  jobId: "job-1", jobTitle: "Rake the yard", jobDate: new Date(Date.now() + 48 * 3600e3).toISOString().slice(0, 10),
  jobStartTime: null, jobBudget: 120, hasHelper: true, wasFunded: true, helperName: "Eli B.",
  feeStamp: { helper_fee_flat_cents: 70 }, posterFee: { poster_fee_flat_cents: null, customer_fee_amount: 0 },
  open: true, onClose: vi.fn(), onCancelled: vi.fn(),
};

const openPolicy = () => fireEvent.click(screen.getByText("Full cancellation policy"));

describe("FTU-1702: the cancel dialog says why a charged card gets back a little less", () => {
  beforeEach(() => invoke.mockReset());

  it("charged card, free window: the amount and the policy both say a small card part can't come back", async () => {
    invoke.mockResolvedValue({ data: { can_cancel: true, fee_cents: 0, fee_percent: 0, back_to_you_cents: 11622, unquoted_reason: null, charge_state: "captured" }, error: null });
    render(<CancellationDialog {...props} />);
    const box = await screen.findByTestId("cancel-back-to-you");
    await waitFor(() => expect(box).toHaveTextContent("$116.22"));
    expect(box.textContent).toContain(CARD_PART_NOT_RETURNED);
    openPolicy();
    expect(screen.getByText(/No charge for your Helpr's time\./).textContent).toContain(CARD_PART_NOT_RETURNED);
    expect(CARD_PART_NOT_RETURNED).not.toMatch(/fee|\$/i);
  });

  it("a card only held: nothing extra (the hold is released, nothing is kept)", async () => {
    invoke.mockResolvedValue({ data: { can_cancel: true, fee_cents: 0, fee_percent: 0, back_to_you_cents: 12000, unquoted_reason: null, charge_state: "hold" }, error: null });
    render(<CancellationDialog {...props} />);
    const box = await screen.findByTestId("cancel-back-to-you");
    await waitFor(() => expect(box).toHaveTextContent("$120"));
    expect(box.textContent).not.toContain(CARD_PART_NOT_RETURNED);
    openPolicy();
    expect(screen.getByText(/No charge for your Helpr's time\./).textContent).not.toContain(CARD_PART_NOT_RETURNED);
  });
});

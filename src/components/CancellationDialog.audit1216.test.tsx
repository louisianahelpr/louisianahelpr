/**
 * Jobs audit 12-03, lane job-10:
 * - JOB-435: a fee waived because the Helpr's ID check is outstanding (or their account is on hold) says that,
 *   visibly, not "the start is more than 24 hours away".
 * - JOB-440: the server's can_cancel=false (work_started) is said, and Confirm stays off.
 * - JOB-443: the tier line after the start says "After the start time".
 * - JOB-444: a crew's refund-in-the-notice is not worded like an error; no "escrow".
 * - JOB-445: the "told and paid" line never starts with "the Helpr" and is plural for a crew.
 * - JOB-446: an offer out to a named Helpr says their offer is taken back, under "Before Lexi accepts".
 * @mutate src/components/cancellationDialog/CancelDialogNotices.tsx | return "After the start time"; | return "Within 2 hours of the start";
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { CancellationDialog } from "./CancellationDialog";
import { cancelFeeTierLabel, CancelBackToYou, CancelHelprToldAndPaid } from "./cancellationDialog/CancelDialogNotices";
import type { PosterCancelQuote } from "@/lib/posterCancelQuote";

const q = vi.hoisted(() => ({ quote: null as PosterCancelQuote | null }));
vi.mock("@/lib/posterCancelQuote", () => ({ fetchPosterCancelQuote: vi.fn(async () => q.quote) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })) })) })),
    })),
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
afterEach(cleanup);

const dateIn = (h: number) => new Date(Date.now() + h * 3600_000).toISOString().slice(0, 10);
const props = (o: Record<string, unknown> = {}) => ({
  jobId: "job-1", jobTitle: "Fix the fence", jobDate: dateIn(48), jobStartTime: null, jobBudget: 100, hasHelper: true,
  wasFunded: true, helperName: "Marie", helperId: "h1", open: true, onClose: vi.fn(), onCancelled: vi.fn(), parentJobId: null,
  recurrenceDays: null, ...o,
});
const confirm = () => screen.getAllByRole("button").find((b) => /^Cancel/.test(b.textContent ?? "")) as HTMLButtonElement;

describe("cancel sheet, audit lane job-10", () => {
  it("JOB-440: can_cancel false says the Helpr started and keeps Confirm off", async () => {
    q.quote = { can_cancel: false, reason: "work_started" };
    render(<CancellationDialog {...props()} />);
    await waitFor(() => expect(screen.getByTestId("cancel-not-allowed").textContent).toContain("Your Helpr already started"));
    expect(confirm().disabled).toBe(true);
  });

  it("JOB-435: an ID-check waiver gives the real reason, visible before Confirm", async () => {
    q.quote = { can_cancel: true, fee_cents: 0, fee_percent: 0, back_to_you_cents: 10000, charge_state: "hold", waiver_reason: "id_pending" };
    render(<CancellationDialog {...props({ jobDate: dateIn(3) })} />);
    await waitFor(() => expect(screen.getByTestId("cancel-waiver").textContent).toBe("No charge and no strike: your Helpr hasn't finished their ID check."));
  });

  it("JOB-446: an offer out to a named Helpr says it is taken back", async () => {
    q.quote = { can_cancel: true, fee_cents: 0, back_to_you_cents: 10000, charge_state: "hold" };
    render(<CancellationDialog {...props({ hasHelper: false, helperName: "Lexi L." })} />);
    expect(await screen.findByTestId("cancel-offer-withdrawn")).toHaveTextContent("Lexi L.’s offer is taken back and they’re told.");
    expect(document.body.textContent).toContain("Before Lexi L. accepts");
    expect(document.body.textContent).not.toContain("Before a Helpr is selected");
  });

  it("JOB-443: the tier after the start, and 'the start' wording", () => {
    expect(cancelFeeTierLabel(50, -1)).toBe("After the start time");
    expect(cancelFeeTierLabel(50, 1)).toBe("Within 2 hours of the start");
    expect(cancelFeeTierLabel(25, 10)).toBe("Within 24 hours of the start");
  });

  it("JOB-444: a crew quote is not worded like a failure, and no 'escrow'", () => {
    const { container, rerender } = render(<CancelBackToYou quote={{ can_cancel: true, unquoted_reason: "crew" }} quoteLoading={false} backToYouCents={null} />);
    expect(container.textContent).toContain("Your refund depends on each crew member's share");
    expect(container.textContent).not.toContain("We couldn't work out");
    rerender(<CancelBackToYou quote={{ can_cancel: true, unquoted_reason: "not_in_escrow" }} quoteLoading={false} backToYouCents={null} />);
    expect(container.textContent).not.toMatch(/escrow/i);
    rerender(<CancelBackToYou quote={{ can_cancel: true, unquoted_reason: "fees_exceed_payment" }} quoteLoading={false} backToYouCents={null} />);
    expect(container.textContent).toContain("nothing comes back to your card");
  });

  it("JOB-445: never 'the Helpr is notified', and plural for a crew", () => {
    const { container, rerender } = render(<CancelHelprToldAndPaid helperName="the Helpr" />);
    expect(container.textContent).not.toContain("the Helpr is notified");
    rerender(<CancelHelprToldAndPaid crew />);
    expect(container.textContent).toContain("Your crew is told, and paid. Each Helpr is notified");
  });

  it("JOB-435: create-payment's cancel_quote returns why a ladder fee was waived", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("supabase/functions/create-payment/index.ts", "utf8");
    expect(src).toContain('if (ladderFeeCents > 0 && feeCents === 0) waiverReason = qIdWaits === true ? "id_pending" : "payee_frozen";');
    expect(src.match(/waiver_reason: waiverReason/g)?.length).toBe(3);
  });
});

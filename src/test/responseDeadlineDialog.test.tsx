/**
 * ResponseDeadlineDialog failure surfacing.
 *
 * Proven live 2026-08-28: the server award gate (trigger jobs_award_gate)
 * refused a helper with stale payout flags, confirmAcceptWithDeadline only
 * fired a toast (invisible behind the open dialog), and the poster tapped
 * "Send Offer" four times with no visible response. The contract now is:
 * onConfirm THROWS a human-readable Error on failure, and the dialog renders
 * it inline, stays open, and re-enables Send.
 *
 * Proven able to fail 2026-09-21: commenting out the one `setErrorMessage`
 * in the catch — i.e. going back to toast-only, the original defect — turns
 * both tests red. The mutation is registered in its COMMENT form because a
 * deleted line surviving as `// <original>` is this repo's commonest hollow
 * shape, and these assertions are on RENDERED output, so they see through it.
 *
 * NOT covered here: the mount. This renders the dialog directly, so deleting
 * <ResponseDeadlineDialog /> from ActivityDialogs.tsx leaves it green — the
 * onConfirm-throws contract on the other side lives in useOfferHandlers.
 */
// @mutate src/components/ResponseDeadlineDialog.tsx |       setErrorMessage(msg); |       // setErrorMessage(msg);
// @mutate src/components/ResponseDeadlineDialog.tsx |       setErrorMessage(msg);\n |       setErrorMessage(msg); (await import("sonner")).toast.error(msg);\n
import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { ResponseDeadlineDialog } from "@/components/ResponseDeadlineDialog";
import { toast } from "sonner";
import { posterAwardBlockMessage } from "@/lib/awardGate";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() }) }));

// jsdom lacks a few pointer APIs Radix dialogs touch.
beforeAll(() => {
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture ?? (() => false);
  Element.prototype.setPointerCapture = Element.prototype.setPointerCapture ?? (() => {});
  Element.prototype.releasePointerCapture = Element.prototype.releasePointerCapture ?? (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});

describe("ResponseDeadlineDialog", () => {
  it("shows an award-gate refusal inline and stays open with Hire re-enabled", async () => {
    const gateMessage = posterAwardBlockMessage("helper_payout_setup_incomplete", "Jane Doe");
    const onConfirm = vi.fn().mockRejectedValue(new Error(gateMessage));
    const onClose = vi.fn();

    render(
      <ResponseDeadlineDialog open helperName="Jane Doe" onConfirm={onConfirm} onClose={onClose} />,
    );

    const send = screen.getByRole("button", { name: /^hire jane$/i });
    fireEvent.click(send);

    // The refusal is rendered INSIDE the dialog, verbatim.
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(gateMessage);

    // Dialog stayed open (never closed itself) and Hire is usable again (A3-46: the button says Hire).
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^hire jane$/i })).toBeEnabled(),
    );

    // A retry clears the previous error while in flight and re-shows on
    // a second refusal.
    fireEvent.click(screen.getByRole("button", { name: /^hire jane$/i }));
    expect(onConfirm).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole("alert")).toHaveTextContent(gateMessage);
  });

  it("says a failed send once: inside the dialog, with no toast on top (audit 2026-10-30)", async () => {
    vi.mocked(toast.error).mockClear();
    const onConfirm = vi.fn().mockRejectedValue(new Error(""));
    render(
      <ResponseDeadlineDialog open helperName="Jane Doe" onConfirm={onConfirm} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^hire jane$/i }));
    await screen.findByRole("alert");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("falls back to generic copy when the failure carries no message", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error(""));
    render(
      <ResponseDeadlineDialog open helperName="Jane Doe" onConfirm={onConfirm} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^hire jane$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't send the offer. Please try again.", // JOB-178: the jp.hire.sendFailed words
    );
  });
});

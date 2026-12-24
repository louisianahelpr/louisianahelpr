/**
 * Audit ml lane ftu-06 (2026-12-16): FTU-0684 (the $2 fee has one name, payout setup one label) and FTU-0691 (the
 * not-hired note draws no box inside the Money tab's card).
 *
 * @mutate src/components/payouts/PayoutSetupPausedNotice.tsx | ${bare ? "" : "rounded-2xl px-4 py-3 "} | rounded-2xl px-4 py-3
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { enYourPage } from "@/lib/i18n/enYourPage";
import { setupFeeReceiptNote } from "@/lib/posterSpend";

vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => "needs_hire", usePayoutSetupPaused: () => true }));
const { PayoutSetupPausedNotice } = await import("@/components/payouts/PayoutSetupPausedNotice");

describe("FTU-0684: one fee name, one setup label", () => {
  it("the fee is 'one-time account setup fee' on Money and Spent", () => {
    expect(enMoneyPages["mny.feeDue"]).toBe("Your next payout is {amount} less: the one-time account setup fee.");
    expect(enMoneyPages["mny.s.includesSetup"]).toBe("includes {amount} one-time account setup fee");
    expect(setupFeeReceiptNote({ onboarding_fee_amount: 2 } as never, 0)).toBe(" · includes $2.00 one-time account setup fee");
  });

  it("setup is 'Add your bank' until an account is started, then 'Finish with Stripe'", () => {
    expect(enMoneyPages["mny.ps.addBank"]).toBe("Add your bank");
    expect(enMoneyPages["mny.ps.completeVerify"]).toBe("Finish with Stripe");
    expect(enYourPage["yp.payout.setupLead"]).toBe("Add your bank.");
    expect(enYourPage["yp.payout.setupRest"]).not.toMatch(/—/);
    const dialog = readFileSync("src/components/payouts/HiredPayoutSetupDialog.tsx", "utf8");
    expect(dialog).toContain('wordInLang("mny.hp.setUp", SET_UP_PAYOUTS_LABEL)');
  });
});

describe("FTU-0691: no box inside a box", () => {
  it("inside the payout card the not-hired note has no tinted box of its own", () => {
    const { container } = render(<PayoutSetupPausedNotice bare />);
    const note = container.querySelector("[data-payout-quiet-note]") as HTMLElement;
    expect(note.getAttribute("style")).toBeNull();
    expect(note.className).not.toMatch(/rounded-2xl/);
  });

  it("elsewhere it keeps its quiet card", () => {
    const { container } = render(<PayoutSetupPausedNotice />);
    expect((container.querySelector("[data-payout-quiet-note]") as HTMLElement).className).toMatch(/rounded-2xl/);
  });
});

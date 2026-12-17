/**
 * SHO-091 (Shops deep audit 12-03): the accept dialog says "you get $X", but the first payout has the one-time setup
 * fee taken out; the dialog names it once it is known to be due. SHO-084: a shop with no payout account is told where
 * to add it, and the dashboard's payout row names the waiting money instead of a generic "Finish setting up".
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const m = vi.hoisted(() => ({ due: false, cents: 200, prompt: { kind: "none" } as { kind: string }, block: null as string | null }));
vi.mock("@/hooks/useSellerSetupFeeDue", () => ({ useSellerSetupFeeDue: () => ({ due: m.due, cents: m.cents }) }));
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: m.prompt, refetchStatus: () => {} }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => m.block }));

import ShopAcceptMoneyNotes from "./ShopAcceptMoneyNotes";
import ShopPayoutRow from "./ShopPayoutRow";

describe("SHO-091: the accept dialog's money notes", () => {
  it("names the one-time setup fee when it is due, and nothing when it is not", () => {
    m.due = true;
    m.prompt = { kind: "none" };
    const { unmount } = render(<ShopAcceptMoneyNotes />);
    expect(screen.getByTestId("shop-accept-setup-fee").textContent).toMatch(/^Your first payout has the one-time \$2(\.00)? setup fee taken out\.$/);
    unmount();
    m.due = false;
    const { container } = render(<ShopAcceptMoneyNotes />);
    expect(container.textContent).toBe("");
  });

  it("SHO-084: tells a shop with no payout account where to add it (not while setup is paused)", () => {
    m.due = false;
    m.prompt = { kind: "setup" };
    m.block = "needs_hire";
    const { unmount } = render(<ShopAcceptMoneyNotes />);
    expect(screen.getByTestId("shop-accept-payout-setup").textContent).toBe("To get this money, add your payout account afterward. It's at the top of your Shop tab.");
    unmount();
    m.block = "paused";
    render(<ShopAcceptMoneyNotes />);
    expect(screen.queryByTestId("shop-accept-payout-setup")).toBeNull();
  });
});

describe("SHO-084: the dashboard's payout row", () => {
  it("names the waiting money, with no em dash", () => {
    m.prompt = { kind: "setup" };
    m.block = null;
    render(<MemoryRouter><ShopPayoutRow /></MemoryRouter>);
    const row = screen.getByRole("button");
    expect(row.textContent).toContain("Money from a sale is waiting.");
    expect(row.textContent).toContain("Add your payout account so we can send it.");
    expect(row.textContent).not.toMatch(/Finish setting up|—/);
  });
});

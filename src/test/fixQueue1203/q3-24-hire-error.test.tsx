/**
 * Fix queue 12-03, packet Q3-24, review of FTU-0324: when payout_setup_hire_allowed_for_me fails, the hired pop-up
 * must not stay stuck on a waiting "Finish payout setup" forever. The REAL hire hook runs here (src/test/setup.ts
 * mocks it for every other test): the RPC rejects, the answer settles as an error, and the button turns usable so
 * start() can go to stripe-connect, which decides on its own. The not-hired note never shows.
 *
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx |   const hireCatchingUp = block === "needs_hire" && !hireStatus.settled; |   const hireCatchingUp = block === "needs_hire";
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.unmock("@/hooks/usePayoutSetupHireAllowed");

const h = vi.hoisted(() => ({ rpc: vi.fn(), start: vi.fn() }));

vi.mock("@/hooks/useAuthReady", () => ({
  useAuthReady: () => ({ user: { id: "member-1" }, isReady: true, ready: true, session: null }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => h.rpc(...a) } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/hooks/useStartPayoutSetup", () => ({ useStartPayoutSetup: () => ({ start: h.start, loading: false }) }));

import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { FINISH_PAYOUT_SETUP_LABEL, HIRED_PAYOUT_TITLE } from "@/lib/payoutAfterHire";
import { PAYOUT_SETUP_NEEDS_HIRE_COPY } from "@/lib/payoutSetupPaused";

beforeEach(() => {
  h.rpc.mockReset();
  h.start.mockReset();
});

describe("Q3-24 review FTU-0324: hired pop-up when the hire read fails", () => {
  it("waits while the hire answer is loading, then enables 'Finish payout setup' once the RPC rejects; no not-hired note", async () => {
    let fail: (e: Error) => void = () => {};
    h.rpc.mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    // Retries on, with a long delay: the button must not wait out every retry either.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 60_000 } } });
    render(
      <QueryClientProvider client={qc}>
        <HiredPayoutSetupDialog open onOpenChange={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(HIRED_PAYOUT_TITLE)).toBeTruthy();
    const button = () => screen.getByRole("button", { name: new RegExp(FINISH_PAYOUT_SETUP_LABEL, "i") });
    expect(button().hasAttribute("disabled"), "waits while the answer is unsettled").toBe(true);
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText(PAYOUT_SETUP_NEEDS_HIRE_COPY)).toBeNull();

    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("payout_setup_hire_allowed_for_me"));
    fail(new Error("network down"));

    await waitFor(() => expect(button().hasAttribute("disabled")).toBe(false));
    expect(button().getAttribute("aria-busy")).toBeNull();
    expect(screen.queryByText(PAYOUT_SETUP_NEEDS_HIRE_COPY)).toBeNull();
    expect(screen.queryByRole("button", { name: "OK" })).toBeNull();
    fireEvent.click(button());
    expect(h.start).toHaveBeenCalledTimes(1);
    qc.clear();
  });
});

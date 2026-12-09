/*
 * GUARD (docs/OPEN.md Q429, bot PR #2148): the Money tab (was "Earnings & Payouts") skeleton is
 * DATA-AWARE (owner, 2026-10-03: "data-aware skeletons", the state known
 * before the data). A Helpr with no payout account gets PaymentTab's connect
 * card at the top of the page once Stripe answers (it sat above a view
 * switcher, with an activity card, until the one-page Earnings, Q1177); the skeleton
 * never drew them, so the page jumped +403px at 375 on both test accounts
 * (loading-states run 2026-10-02: rows 3->4, media 1->3 on earnings and
 * payment). The profile row says whether a Stripe account exists before any
 * query, so the skeleton draws that block exactly when it is coming.
 *
 * Measured after the fix (local, prod data, both test accounts): 0 breaches
 * by check-loading-state-shape's own rule at 375 light/dark and 1440
 * light/dark, on /profile?tab=earnings and /profile?tab=payment.
 */
// @mutate src/components/profile/earningsTab/EarningsPageSkeleton.tsx | const payoutSetup = withHeader && !profile?.stripe_account_id; | const payoutSetup = false;
// @mutate src/components/profile/EarningsTab.tsx | {!hasStripeAccount && (stripeLoading \|\| (showConnect && !connectSettled)) && <EarningsPayoutSetupSkeleton hireAllowed={payoutHireAllowed} />} | {false && <EarningsPayoutSetupSkeleton hireAllowed={payoutHireAllowed} />}
// @mutate src/components/profile/earningsTab/EarningsPageSkeleton.tsx |                   {JOBS_ONLY_PAYOUT_LINE} |                   Add a bank once. Every payout from Jobs, Declutter and your shop goes there.
// @mutate src/components/payouts/payoutSourcesLine.ts | payoutSourcesLine({ declutter: false, shops: false }) | payoutSourcesLine({ declutter: true, shops: true })
// @mutate src/components/profile/earningsTab/EarningsPageSkeleton.tsx | const wallet = !!profile?.stripe_account_id; | const wallet = false;
// Q2708 (11-05): the connect slot's bones take the not-hired-yet note's shape unless the server said this member may set
// up payouts (prod 11-05: 0 of the 323 profiles with no payout account may; lab CLS 0.1383 -> see the commit).
// @mutate src/components/profile/earningsTab/EarningsPageSkeleton.tsx |   if (!hireAllowed) { |   if (false) {
// @mutate src/components/profile/EarningsTab.tsx | <EarningsPayoutSetupSkeleton hireAllowed={payoutHireAllowed} /> | <EarningsPayoutSetupSkeleton hireAllowed />
import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let mockProfile: { stripe_account_id: string | null } | undefined;
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "user-1" }, profile: mockProfile, loading: false }),
}));

import { EarningsPageSkeleton, EarningsPayoutSetupSkeleton } from "@/components/profile/earningsTab/EarningsPageSkeleton";

const ROOT = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const renderSkeleton = (props: { withHeader?: boolean } = {}) =>
  render(
    <MemoryRouter>
      <EarningsPageSkeleton {...props} />
    </MemoryRouter>,
  );

describe("Earnings skeleton is data-aware (Q429)", () => {
  beforeEach(() => {
    mockProfile = undefined;
  });

  // Audit 2026-10-28 P4-1: the connect block named Jobs, Declutter and your shop
  // for every member while Declutter and Shops were hidden. A skeleton fetches
  // nothing (skeletonsReadAsLoading renders it with no QueryClient), so it reads
  // no switch: it draws the Jobs-only line, true for every member.
  it("draws the Jobs-only payout line on the connect block and reads no switch", () => {
    render(<MemoryRouter><EarningsPayoutSetupSkeleton hireAllowed /></MemoryRouter>);
    const block = (screen.getByTestId("earnings-payout-setup-skeleton").textContent ?? "").replace(/\s+/g, " ");
    expect(block).toContain("Add a bank once. Every payout from Jobs goes there.");
    expect(block).not.toMatch(/Declutter|your shop/);
    const skel = read("src/components/profile/earningsTab/EarningsPageSkeleton.tsx");
    expect(skel).not.toMatch(/useFeature|usePayoutSourcesLine/);
  });

  it("draws the connect block when the profile has no Stripe account", () => {
    mockProfile = { stripe_account_id: null };
    renderSkeleton();
    expect(screen.queryByTestId("earnings-payout-setup-skeleton")).not.toBeNull();
    expect(screen.queryByTestId("earnings-wallet-skeleton")).toBeNull();
  });

  // One page (Q1177): a connected Helpr's page opens on the WalletCard, so a
  // profile with a Stripe account holds that slot with the wallet's bones, in
  // the full-page skeleton and in the in-tab data wait alike.
  it("draws the wallet's bones for a profile with a Stripe account", () => {
    mockProfile = { stripe_account_id: "acct_123" };
    renderSkeleton();
    expect(screen.queryByTestId("earnings-wallet-skeleton")).not.toBeNull();
    cleanup();
    // The in-tab wait leaves the wallet to EarningsTab, which draws it (or
    // its bones) ABOVE the real switcher (owner, 2026-10-08).
    renderSkeleton({ withHeader: false });
    expect(screen.queryByTestId("earnings-wallet-skeleton")).toBeNull();
  });

  it("draws it while the profile is still loading (the typical case before launch)", () => {
    renderSkeleton();
    expect(screen.queryByTestId("earnings-payout-setup-skeleton")).not.toBeNull();
  });

  it("draws no connect block for a profile that already has a Stripe account", () => {
    mockProfile = { stripe_account_id: "acct_123" };
    renderSkeleton();
    expect(screen.queryByTestId("earnings-payout-setup-skeleton")).toBeNull();
  });

  it("leaves the in-tab data wait (no header) to EarningsTab's own slot", () => {
    mockProfile = { stripe_account_id: null };
    renderSkeleton({ withHeader: false });
    expect(screen.queryByTestId("earnings-payout-setup-skeleton")).toBeNull();
    expect(read("src/components/profile/EarningsTab.tsx")).toContain(
      "{!hasStripeAccount && (stripeLoading || (showConnect && !connectSettled)) && <EarningsPayoutSetupSkeleton hireAllowed={payoutHireAllowed} />}",
    );
  });
});

describe("the ghost copy is the real copy, so it wraps like the real lines", () => {
  const skel = read("src/components/profile/earningsTab/EarningsPageSkeleton.tsx");
  const ghosts = [...skel.matchAll(/<GhostLine[^>]*>\s*([^<]+?)\s*<\/GhostLine>/g)].map((m) => m[1].trim());

  it("every ghost line is printed verbatim by PayoutSetupForm or PaymentTab", () => {
    // 3: the connect card's title and body (the activity card's three lines
    // left with that card, Q1177), and the not-hired-yet note (Q2708).
    expect(ghosts.length).toBe(3);
    const form = read("src/components/PayoutSetupForm.tsx");
    const real = form + read("src/components/PaymentTab.tsx") + read("src/components/payouts/PayoutSetupPausedNotice.tsx");
    for (const g of ghosts) {
      // The body is the Jobs-only payout line (P4-1); the form prints the same
      // builder's line for the viewer, which is that line while no switch is on.
      if (g === "{JOBS_ONLY_PAYOUT_LINE}") {
        expect(form).toContain("{payoutSources}");
        expect(form).toContain("const payoutSources = usePayoutSourcesLine();");
        continue;
      }
      expect(real, g).toContain(g);
    }
  });
});

describe("the connect slot's bones are the shape that is coming (Q2708)", () => {
  it("a member not cleared to set up payouts (or not known yet) gets the not-hired-yet note's shape, not the connect card", () => {
    mockProfile = { stripe_account_id: null };
    renderSkeleton();
    const block = screen.getByTestId("earnings-payout-setup-skeleton");
    expect(block.getAttribute("data-shape")).toBe("needs-hire");
    const text = (block.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("When you're hired for a job or sell something, we'll ask for your bank account so you can get paid. Stripe, our payment company, handles the payments.");
    expect(text).not.toContain("Where should we send your money?");
    cleanup();
    render(<MemoryRouter><EarningsPayoutSetupSkeleton /></MemoryRouter>);
    expect(screen.getByTestId("earnings-payout-setup-skeleton").getAttribute("data-shape")).toBe("needs-hire");
  });

  it("a member the server cleared gets the connect card's shape", () => {
    render(<MemoryRouter><EarningsPayoutSetupSkeleton hireAllowed /></MemoryRouter>);
    const block = screen.getByTestId("earnings-payout-setup-skeleton");
    expect(block.getAttribute("data-shape")).toBe("connect");
    expect(block.textContent).toContain("Where should we send your money?");
  });

  it("EarningsTab feeds the slot the same hire answer PayoutSetupForm reads (no new read)", () => {
    const tab = read("src/components/profile/EarningsTab.tsx");
    expect(tab).toContain("const { allowed: payoutHireAllowed, settled: payoutHireSettled } = usePayoutSetupHireStatus();");
    expect(tab).toContain("<EarningsPayoutSetupSkeleton hireAllowed={payoutHireAllowed} />");
    const uses = [...tab.matchAll(/<EarningsPayoutSetupSkeleton\b/g)].length;
    expect(uses).toBeGreaterThan(0);
  });
});

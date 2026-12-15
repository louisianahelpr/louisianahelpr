import { describe, it, expect, vi, afterEach } from "vitest";
import { render as rtlRender, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

/**
 * Design audit area 10 #2 (11-18): the Declutter admin cards moved from the bottom of Settings to their own Queues
 * view, unchanged. Audit 1028 part 2, D2-4 still holds there: the review card's "Show test listings" also shows test
 * accounts' problems. The probes show what each card is given (the cards' own reads have their own tests).
 */
// @mutate src/components/admin/AdminDeclutter.tsx | <DeclutterProblemsCard includeTest={showTest} /> | <DeclutterProblemsCard />
// @mutate src/components/admin/AdminDeclutter.tsx | <DeclutterReviewCard showTest={showTest} /> | <DeclutterReviewCard />
// @mutate src/components/admin/AdminDeclutter.tsx |       <MeetupSpotsCard />\n |
// FTUD-209 / FTUD-218 (12-11): one page-level switch, a "Needs you" summary, and the cards ordered by urgency.
// @mutate src/components/admin/AdminDeclutter.tsx |       <DeclutterNeedsYou includeTest={showTest} />\n |
// @mutate src/components/admin/settings/DeclutterNeedsYou.tsx |             if (!n) return null; |             if (n === null) return null;
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("./settings/DeclutterReviewCard", () => ({
  DeclutterReviewCard: ({ showTest }: { showTest?: boolean }) => <p>Review include test: {String(showTest)}</p>,
}));
vi.mock("./settings/DeclutterProblemsCard", () => ({
  DeclutterProblemsCard: ({ includeTest }: { includeTest?: boolean }) => <p>Problems include test: {String(includeTest)}</p>,
}));
vi.mock("./settings/MeetupSpotsCard", () => ({ MeetupSpotsCard: () => <p>Meetup spots (probe)</p> }));
vi.mock("./settings/DeclutterShippingClaimsCard", () => ({
  DeclutterShippingClaimsCard: ({ includeTest }: { includeTest?: boolean }) => <p>Claims (probe) include test: {String(includeTest)}</p>,
}));
// FTUD-62 (batch): failed labels, missed ship-by times and parcels with no scan; it reads its own RPC, so it is a probe here.
vi.mock("./settings/DeclutterShippingTroubleCard", () => ({
  DeclutterShippingTroubleCard: ({ includeTest }: { includeTest?: boolean }) => <p>Shipping trouble include test: {String(includeTest)}</p>,
}));
vi.mock("./settings/DonationPartnersCard", () => ({ DonationPartnersCard: () => <p>Partners (probe)</p> }));
vi.mock("./settings/DeclutterFunnelCard", () => ({ DeclutterFunnelCard: () => <p>Funnel (probe)</p> }));
vi.mock("./settings/DeclutterPreviewCard", () => ({ DeclutterPreviewCard: () => <p>Preview (probe)</p> }));
// DEC-160 (fix queue 12-03 Q1-06 review): paid pickups past their time with no tap.
vi.mock("./settings/DeclutterWaitingOrdersCard", () => ({
  DeclutterWaitingOrdersCard: ({ includeTest }: { includeTest?: boolean }) => <p>Waiting orders include test: {String(includeTest)}</p>,
}));

// DEC-569 / DEC-570 (fix queue 12-03 Q1-05): sales waiting on a check, and the order lookup.
vi.mock("./settings/DeclutterFlaggedSalesCard", () => ({
  DeclutterFlaggedSalesCard: ({ includeTest }: { includeTest?: boolean }) => <p>Flagged sales include test: {String(includeTest)}</p>,
}));
vi.mock("./settings/DeclutterOrderLookupCard", () => ({
  DeclutterOrderLookupCard: ({ includeTest }: { includeTest?: boolean }) => <p>Order lookup include test: {String(includeTest)}</p>,
}));

// DEC-492: strike appeals.
vi.mock("./settings/DeclutterStrikeAppealsCard", () => ({
  DeclutterStrikeAppealsCard: ({ includeTest }: { includeTest?: boolean }) => <p>Strike appeals include test: {String(includeTest)}</p>,
}));

import AdminDeclutter from "./AdminDeclutter";

let client = new QueryClient();
const render = (ui: ReactElement) => rtlRender(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);

afterEach(() => { cleanup(); client = new QueryClient(); });

describe("AdminDeclutter", () => {
  it("renders every Declutter card", () => {
    render(<AdminDeclutter />);
    for (const t of ["Meetup spots (probe)", "Claims (probe) include test: false", "Shipping trouble include test: false", "Partners (probe)", "Funnel (probe)", "Preview (probe)", "Waiting orders include test: false", "Flagged sales include test: false", "Order lookup include test: false", "Strike appeals include test: false"]) {
      expect(screen.getByText(t)).toBeTruthy();
    }
  });

  it("D2-4 / FTUD-218: one page-level switch shows test accounts on every card", async () => {
    render(<AdminDeclutter />);
    expect(await screen.findByText("Problems include test: false")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "Show test accounts on this page" }));
    expect(await screen.findByText("Problems include test: true")).toBeTruthy();
    expect(screen.getByText("Review include test: true")).toBeTruthy();
    expect(screen.getByText("Waiting orders include test: true")).toBeTruthy();
    expect(screen.getByText("Flagged sales include test: true")).toBeTruthy();
    expect(screen.getByText("Order lookup include test: true")).toBeTruthy();
    expect(screen.getByText("Shipping trouble include test: true")).toBeTruthy();
    expect(screen.getByText("Claims (probe) include test: true")).toBeTruthy();
  });

  it("FTUD-209: Problems, then sales waiting on a check, then waiting orders, then Review", () => {
    const { container } = render(<AdminDeclutter />);
    const text = container.textContent ?? "";
    const at = (t: string) => text.indexOf(t);
    expect(at("Needs you")).toBeGreaterThan(-1);
    expect(at("Needs you")).toBeLessThan(at("Problems include test"));
    expect(at("Problems include test")).toBeLessThan(at("Flagged sales include test"));
    expect(at("Flagged sales include test")).toBeLessThan(at("Waiting orders include test"));
    expect(at("Waiting orders include test")).toBeLessThan(at("Review include test"));
    expect(at("Review include test")).toBeLessThan(at("Meetup spots (probe)"));
  });

  it("FTUD-209: Needs you counts what each card loaded, and leaves out what has nothing", async () => {
    client.setQueryData(["declutter", "admin-problems", "real-only"], [{}, {}]);
    client.setQueryData(["declutter", "admin-flagged-sales", "real-only"], [{}]);
    client.setQueryData(["declutter", "admin-waiting-orders", "real-only"], []);
    client.setQueryData(["declutter", "admin-pending", "real-only"], null);
    render(<AdminDeclutter />);
    expect(await screen.findByRole("button", { name: "2 problems to decide" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "1 sale waiting on a check" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /waiting order/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /to review/ })).toBeNull();
  });

  it("FTUD-209: says nothing needs you when every card is empty", async () => {
    for (const k of ["admin-problems", "admin-flagged-sales", "admin-waiting-orders", "admin-pending"]) client.setQueryData(["declutter", k, "real-only"], []);
    render(<AdminDeclutter />);
    expect(await screen.findByText("Nothing needs you right now.")).toBeTruthy();
  });
});

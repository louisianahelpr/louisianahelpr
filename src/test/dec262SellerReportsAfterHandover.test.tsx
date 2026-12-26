/**
 * DEC-262 (deep audit 12-03, Declutter; owner 2026-12-15 Q17 "A": "Let the seller report too, for safety or other
 * problems, during that window. It goes to the team only, with no money change."). The Terms say "either of you can
 * report a problem until the sale is final", but the seller's handed-over card had no way to. Now, in the buyer's
 * 24 hours, the seller gets "Report a problem": the shared member report on the buyer, into the admin Reports queue.
 * It opens no order problem (declutter_report_problem is unchanged), so no money moves or waits because of it.
 *
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |           {(order.side === "seller" \|\| items === 0) && <MemberReportWindow orderId={order.orderId} personId={otherId} side={order.side} open={problemOpen} onOpenChange={setProblemOpen} />}\n |
 * @mutate src/components/declutter/BuyerCheckWindow.tsx |  reportedType="user" reportedId={personId} /> |  reportedType="user" reportedId={orderId} />
 * @mutate src/components/declutter/BuyerCheckWindow.tsx |   if (!endsAt \|\| !personId) return null; |   if (!personId) return null;
 */
import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";

const state = vi.hoisted(() => ({ confirmedAt: null as string | null, inserts: [] as unknown[] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()),
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, status: "handed_over", side: "seller", confirmed_at: state.confirmedAt, picked_up_at: null }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "seller-1" } } }) },
    from: (table: string) => ({
      insert: (row: unknown) => {
        state.inserts.push({ table, row });
        return { select: () => ({ single: async () => ({ data: { id: "abcd1234-0000-0000-0000-000000000000" }, error: null }) }) };
      },
    }),
  },
}));

import { useState } from "react";
import { MemberReportWindow } from "@/components/declutter/BuyerCheckWindow";

/** The order card holds the open state (its "Something wrong?" opens the same report on a free or traded order). */
function Window({ side = "seller" as "buyer" | "seller" }) {
  const [open, setOpen] = useState(false);
  return <MemberReportWindow orderId="o1" personId="buyer-1" side={side} open={open} onOpenChange={setOpen} />;
}

const show = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Window /></QueryClientProvider></MemoryRouter>);

describe("DEC-262: the seller can report a problem after the handover, until the sale is final", () => {
  it("in the 24 hours: Report a problem files a member report on the buyer (team only), never an order problem", async () => {
    state.confirmedAt = new Date(Date.now() - 60 * 60_000).toISOString();
    state.inserts = [];
    show();
    expect(await screen.findByText(/doesn't change the sale or your payout/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
    fireEvent.click(await screen.findByText("Unsafe or threatening behavior"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "He came back to my door and shouted." } });
    const send = screen.getAllByRole("button").find((b) => /submit|send/i.test(b.textContent ?? ""));
    expect(send).toBeTruthy();
    fireEvent.click(send!);
    await screen.findByText(/HLP-ABCD1234/);
    expect(state.inserts).toEqual([{ table: "reports", row: expect.objectContaining({ reporter_id: "seller-1", reported_type: "user", reported_id: "buyer-1", reason: "Unsafe or threatening behavior" }) }]);
  });

  it("nothing shows once the 24 hours are over", async () => {
    state.confirmedAt = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    const { container } = show();
    await new Promise((r) => setTimeout(r, 30));
    expect(container.querySelector("[data-seller-report-window]")).toBeNull();
  });

  it("the seller's handed-over card mounts it, and an order problem stays the buyer's after the handover (no money change)", () => {
    const card = blankComments(readFileSync("src/components/declutter/DeclutterHandoverViews.tsx", "utf8"));
    expect(card).toContain('{(order.side === "seller" || items === 0) && <MemberReportWindow orderId={order.orderId} personId={otherId} side={order.side} open={problemOpen} onOpenChange={setProblemOpen} />}');
    expect(newestFunction("declutter_report_problem").body).toMatch(/IF v_side <> 'buyer' OR NOT public\.declutter_problem_window_open\(o\.id\) THEN/);
    expect(readFileSync("src/pages/info/legal/TermsSection.tsx", "utf8")).toMatch(/either of you can report a problem until the sale is final/);
  });
});

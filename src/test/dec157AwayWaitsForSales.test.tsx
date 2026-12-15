/**
 * GUARD (Declutter deep audit 12-03, DEC-157; owner pick Q5 A, 12-15): away mode waits until every paid sale is handed
 * over. The Go away sheet says how many and links to them, and Pause is not offered while any is waiting; the server
 * refuses with finish_sales_first anyway (declutter_go_away, 20261215205013). Backstop (B): while the seller is away no
 * pickup time before the back day is open, so it can't be booked and the 7-day sweep never strikes the buyer for it
 * (declutter_order_slot_in_windows). Behaviour on a real database: src/test/pglite/dec157AwayWaitsForSales.pglite.mjs
 * (NEW_MIGRATION=skip turned 7 checks red on 2026-12-15).
 *
 * @mutate src/components/declutter/AwayMode.tsx | confirmDisabled={!backOn \|\| handOver > 0} | confirmDisabled={!backOn}
 * @mutate supabase/migrations/20261215205013_dec157_away_waits_for_sales.sql |   IF v_to_hand_over > 0 THEN | IF false THEN
 * @mutate supabase/migrations/20261215205013_dec157_away_waits_for_sales.sql |                 AND v_local::date < a.back_on) THEN |                 AND false) THEN
 * @mutate src/lib/declutter/errors.ts |   finish_sales_first: "Hand over the sales you already made before you turn on away mode.", |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { resolve } from "node:path";

const st = vi.hoisted(() => ({ cart: [] as Record<string, unknown>[], rpc: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async (name: string) => { st.rpc.push(name); return { data: 0, error: null }; }, auth: { getSession: async () => ({ data: { session: null } }) } },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyAway: async () => null,
  fetchMyCart: async () => st.cart,
}));
vi.mock("@/components/declutter/useOpenProblems", () => ({ useOpenProblems: () => new Set<string>() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { AwayCard } from "@/components/declutter/AwayMode";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { declutterErrorMessage } from "@/lib/declutter/errors";

const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><AwayCard userId="u1" /></MemoryRouter></QueryClientProvider>);
const paid = (id: string, handover: string) => ({ line_id: `l${id}`, item_id: id, my_side: "seller", status: "paid", order_id: `o${id}`, order_status: "paid", handover });

beforeEach(() => { st.cart = []; st.rpc = []; });

describe("DEC-157: away mode waits for the sales already made", () => {
  it("with a sale to hand over, the sheet says so, links to it, and Pause is off", async () => {
    st.cart = [paid("a", "porch"), paid("b", "pickup_home")];
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: enDeclTop5["dt5.away.go"] }));
    expect(await screen.findByText(enDeclTop5["dt5.away.warnHandoverN"].replace("{n}", "2"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: enDeclTop5["dt5.away.warnLinkHandover"] })).toHaveAttribute("href", "/declutter?tab=selling&status=sold");
    const pause = screen.getByRole("button", { name: enDeclTop5["dt5.away.confirm"] });
    expect(pause).toBeDisabled();
    fireEvent.click(pause);
    expect(st.rpc).not.toContain("declutter_go_away");
  });

  it("with nothing to hand over (a Helpr delivery is not the seller's handover), Pause goes away", async () => {
    st.cart = [paid("c", "delivery")];
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: enDeclTop5["dt5.away.go"] }));
    const pause = await screen.findByRole("button", { name: enDeclTop5["dt5.away.confirm"] });
    expect(pause).not.toBeDisabled();
    fireEvent.click(pause);
    await vi.waitFor(() => expect(st.rpc).toContain("declutter_go_away"));
  });

  it("the words say away waits, and the server's refusal reads plainly", () => {
    expect(enDeclTop5["dt5.away.warnHandover1"]).toMatch(/before you go/);
    expect(enDeclTop5["dt5.away.warnHandover1"]).not.toMatch(/doesn't pause/);
    expect(declutterErrorMessage({ message: "finish_sales_first" })).toBe("Hand over the sales you already made before you turn on away mode.");
  });

  it("server: go_away refuses while a paid sale waits; away days are not open pickup times", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
    const go = blankSqlComments(defs.get("declutter_go_away")?.stmt ?? "");
    expect(go).toMatch(/o\.status = 'paid'\s+AND o\.handover <> 'delivery'/);
    expect(go).toMatch(/IF v_to_hand_over > 0 THEN\s+RAISE EXCEPTION 'finish_sales_first'/);
    expect(go.indexOf("'finish_sales_first'")).toBeLessThan(go.indexOf("declutter_pause_listing"));
    const slot = blankSqlComments(defs.get("declutter_order_slot_in_windows")?.stmt ?? "");
    expect(slot).toMatch(/FROM public\.declutter_seller_away a\s+WHERE a\.seller_id = p_seller\s+AND p_start >= a\.started_at\s+AND v_local::date < a\.back_on\) THEN\s+RETURN false;/);
  });
});

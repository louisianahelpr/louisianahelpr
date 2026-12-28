/**
 * Audit 12-25, Declutter orders (declutter-shops.json). The real Buying and Selling views on the admin preview's sample
 * orders, so each finding is read off the screen it was found on.
 *
 *   SELL-01  the seller's To do counts a sale only while the next step is theirs, and Home and the badges agree.
 *   SELL-02  an item got free or by trade never says "Ask for a refund"; "Something wrong?" opens a report.
 *   SELL-07  a trade that fell through is a Trade in the seller's history, not a giveaway.
 *   SELL-08  the buyer's trade card names what they gave, not its own title twice.
 *   SELL-09  a booked meetup shows its place on the closed card.
 *   SELL-17  a time that ends with a period never makes "p.m..".
 *
 * @mutate src/components/declutter/useSalesToHandOver.ts |  && sellerMove(l) === "handOver") | )
 * @mutate src/lib/declutter/tabs.ts |   if (l.pickup_booked === false) return null; |   if (false) return null;
 * @mutate src/lib/declutter/tabs.ts |       return s.set_out_at \|\| s.picked_up_at ? null : "handOver"; |       return "handOver";
 * @mutate src/lib/declutter/tabs.ts |       return s.delivered_at \|\| (s.needs_time && !s.move_asked) ? null : "handOver"; |       return "handOver";
 * @mutate src/lib/declutter/declutterTodos.ts |     if (seller && !move) continue; |
 * @mutate src/components/declutter/AwayMode.tsx | useOpenSales() ?? 0 | 0
 * @mutate src/components/declutter/BuyingOrders.tsx | f.free \|\| f.trade ? "dbuy.nx.checkItFree" : "dbuy.nx.checkIt" | "dbuy.nx.checkIt"
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |  : items === 0 && otherId ? () => { setOpen(true); setProblemOpen(true); } : undefined} |  : undefined}
 * @mutate src/components/declutter/DeclutterEndedSales.tsx |   if (l.source === "swap") { |   if (false) {
 * @mutate src/components/declutter/OrderCardHead.tsx | trade && order.side === "buyer" ? gave.get(mine) ?? null : null | null
 * @mutate src/components/declutter/BuyingOrders.tsx |  \|\| view.facts.handover === "meetup") && view.facts.booked | ) && view.facts.booked
 * @mutate src/lib/i18n/language.ts |     return dot && v.endsWith(".") ? v : v + dot; |     return v + dot;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import type { CartLine, SellerState } from "@/lib/declutter/api";
import { sellerMove } from "@/lib/declutter/tabs";
import { declutterTodos } from "@/lib/declutter/declutterTodos";
import { openSaleIds, salesToHandOver } from "@/components/declutter/useSalesToHandOver";
import { blankComments } from "./helpers/blankNonCode";
import { fill, setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const ADMIN = "00000000-0000-4000-a000-000000000001";
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({ ...(await orig<object>()), fetchBundleRequests: async () => [] }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: ADMIN }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: ADMIN }, isReady: true }) }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
// The shared member report (its own tests: dec262SellerReportsAfterHandover): here, only that it opens on the right person.
vi.mock("@/components/ReportDialog", () => ({
  default: ({ reportedType, reportedId }: { reportedType: string; reportedId: string }) => <div data-report-open="">{reportedType}:{reportedId}</div>,
}));

import DeclutterPreviewPage from "@/pages/admin/preview/DeclutterPreviewPage";

const realFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = vi.fn(async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
});
afterEach(async () => {
  cleanup();
  await new Promise((r) => setTimeout(r, 100)); // a lazy read started just before cleanup lands on the stand-in
  globalThis.fetch = realFetch;
  __resetLangForTests();
});

async function stage(key: string, side: "buyer" | "seller") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/admin/preview/declutter?stage=${key}&side=${side}`]}>
        <Routes><Route path="/admin/preview/declutter" element={<DeclutterPreviewPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return waitFor(() => {
    const el = document.querySelector<HTMLElement>(`[data-preview-view="${key}:${side}"]`);
    expect(el).not.toBeNull();
    return el!;
  });
}

const NOW = Date.UTC(2026, 11, 26, 18, 0, 0);
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const NONE: SellerState = {
  set_out_at: null, picked_up_at: null, confirmed_at: null, seller_confirmed_at: null, no_show_reported_at: null, no_show_answer_by: null,
  buyer_no_show_reported_at: null, needs_time: false, move_asked: false, delivered_at: null, shipped_at: null, problem_open: false,
};
const sale = (over: Partial<CartLine>, s: Partial<SellerState> | null = {}): CartLine => ({
  line_id: "l1", item_id: "i1", item_title: "Oak chair", my_side: "seller", seller_id: "me", price_cents: 4000, status: "paid", checkout_by: at(-20),
  order_id: "o1", order_status: "paid", handover: "pickup_home", premium_cents: null, total_cents: 4270, porch_ok: true,
  pickup_booked: true, pickup_at: at(20), ...(s === null ? {} : { seller_state: { ...NONE, ...s } }), ...over,
}) as CartLine;

/** Every handover kind, at every step, and whose move it is on the seller's card (DeclutterPorchHandover standing). */
const STEPS: [string, CartLine, "handOver" | "answer" | null][] = [
  ["door: no time booked", sale({ pickup_booked: false, pickup_at: null }), null],
  ["door: booked", sale({}), "handOver"],
  ["door: the seller tapped Picked up", sale({}, { seller_confirmed_at: at(-1) }), null],
  ["door: the buyer says the seller didn't show", sale({}, { no_show_reported_at: at(-1), no_show_answer_by: at(23) }), "answer"],
  ["door: the buyer missed it twice, their 24 hours", sale({}, { buyer_no_show_reported_at: at(-1) }), null],
  ["porch: no day picked", sale({ handover: "porch", pickup_booked: false }), null],
  ["porch: the photo is owed", sale({ handover: "porch" }), "handOver"],
  ["porch: it's out", sale({ handover: "porch" }, { set_out_at: at(-1) }), null],
  ["meetup: booked", sale({ handover: "meetup" }), "handOver"],
  ["seller delivers: booked", sale({ handover: "seller_delivery", pickup_booked: null }), "handOver"],
  ["seller delivers: the buyer picks a time", sale({ handover: "seller_delivery", pickup_booked: null }, { needs_time: true }), null],
  ["seller delivers: the buyer asked for a new time", sale({ handover: "seller_delivery", pickup_booked: null }, { needs_time: true, move_asked: true }), "handOver"],
  ["seller delivers: delivered", sale({ handover: "seller_delivery", pickup_booked: null }, { delivered_at: at(-1) }), null],
  ["shipped: not dropped off", sale({ handover: "ship", pickup_booked: null }), "handOver"],
  ["shipped: the carrier has it", sale({ handover: "ship", pickup_booked: null }, { shipped_at: at(-1) }), null],
  ["on hold for a problem", sale({}, { problem_open: true }), null],
  ["a server without the facts, booked", sale({}, null), "handOver"],
  ["a server without the facts, not booked", sale({ pickup_booked: false }, null), null],
];

describe("SELL-01: a sale is the seller's to-do only while the next step is theirs", () => {
  it("one rule for every handover and step, and Home's to-dos read it too", () => {
    expect(STEPS.length).toBeGreaterThan(15);
    for (const [name, l, want] of STEPS) {
      expect(sellerMove(l), name).toBe(want);
      expect(salesToHandOver([l], new Set<string>()), name).toBe(want === "handOver" ? 1 : 0);
      const home = declutterTodos([l], [], NOW);
      expect(home.length, name).toBe(want ? 1 : 0);
      if (want === "answer") expect(home[0].item.title).toBe("The buyer says you didn't show for Oak chair");
      if (want === "handOver") expect(home[0].item.title).toBe("Hand over Oak chair");
    }
  });

  it("away mode still waits for every open sale, as the server does, whoever's move it is", () => {
    const lines = STEPS.map(([, l], i) => ({ ...l, order_id: `o${i}` }));
    expect(openSaleIds(lines, new Set<string>()).size).toBe(STEPS.length);
    expect(blankComments(readFileSync("src/components/declutter/AwayMode.tsx", "utf8"))).toContain("const handOver = useOpenSales() ?? 0;");
  });

  it.each([["paid", 0], ["booked", 1], ["porch", 1], ["porch_set_out", 0], ["delivered", 0], ["seller_delivery", 1]] as const)(
    "the Selling tab at %s: %i to hand over",
    async (key, n) => {
      const view = await stage(key, "seller");
      // The sold cards are their own chunk: the first case loads it, which takes over a second on a busy machine.
      expect(await screen.findAllByText(/Oak rocking chair \(sample\)/, {}, { timeout: 15_000 })).not.toHaveLength(0);
      await new Promise((r) => setTimeout(r, 80));
      const todo = view.querySelector('[data-selling-todo="handover"]');
      if (n) await waitFor(() => expect(view.querySelector('[data-selling-todo="handover"]')?.textContent).toContain("Hand over 1 item"));
      else expect(todo).toBeNull();
      // The sale itself stays in the list, its card saying who it waits on.
      expect(view.querySelector("[data-paid-orders-grid] article")).not.toBeNull();
    },
  );
});

describe("SELL-02 / SELL-08: an item got by trade", () => {
  it("never asks for a refund, names what was given, and Something wrong? opens a report on the other person", async () => {
    const view = await stage("trade_completed", "buyer");
    await waitFor(() => expect(view.textContent).toMatch(/You have it\. Something wrong\? Tell us by /));
    expect(view.textContent).not.toMatch(/Ask for a refund/);
    await waitFor(() => expect(view.querySelector("[data-order-trade-gave]")?.textContent).toBe("You gave: Brass floor lamp (sample)"));
    expect(view.querySelector("[data-order-trade]")).toBeNull();
    const wrong = await waitFor(() => { const b = view.querySelector<HTMLElement>("[data-order-something-wrong]"); expect(b).not.toBeNull(); return b!; });
    fireEvent.click(wrong);
    await waitFor(() => expect(document.querySelector("[data-report-open]")?.textContent).toMatch(/^user:0000/));
    expect(view.querySelector("[data-free-report-window]")?.textContent).toMatch(/nothing to refund/);
  });

  it("a paid order keeps its refund words", async () => {
    const view = await stage("handed_over", "buyer");
    await waitFor(() => expect(view.textContent).toMatch(/Ask for a refund by /));
  });
});

describe("SELL-07: a trade that fell through", () => {
  it("is a Trade in the seller's history, never a free giveaway", async () => {
    const view = await stage("trade_lapsed", "seller");
    const row = await waitFor(() => { const r = view.querySelector("[data-ended-sale-row]"); expect(r).not.toBeNull(); return r!; });
    expect(row.textContent).toContain("A pickup wasn't chosen, so the trade closed. Your item is back up.");
    expect(row.textContent).toMatch(/Trade$/);
    expect(row.textContent).not.toMatch(/Free|person you picked/);
  });
});

describe("SELL-09: a booked meetup", () => {
  it("shows the place under the time without opening Pickup details", async () => {
    const view = await stage("meetup", "buyer");
    await waitFor(() => expect(view.querySelector("[data-order-head-place]")?.textContent).toBe("BRPD 1st District lobby (sample), 3255 Choctaw Dr, Baton Rouge"));
    expect(view.querySelector("[data-order-body]")).toBeNull();
  });
});

describe("SELL-17: a value that ends with a period", () => {
  it("takes the sentence's own period with it, in every dictionary line", () => {
    expect(fill("Pida un reembolso antes de {when}. Después, la venta es final.", { when: "10:40 p.m." })).toBe("Pida un reembolso antes de 10:40 p.m. Después, la venta es final.");
    expect(fill("by {when}. After", { when: "10:40 PM" })).toBe("by 10:40 PM. After");
    expect(fill("{name}...", { name: "J." })).toBe("J....");
    expect(fill("{missing}.", { when: "x" })).toBe("{missing}.");
  });
  it("on the order itself, in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    const view = await stage("handed_over", "buyer");
    await waitFor(() => expect(view.textContent).toMatch(/Pida un reembolso antes de /));
    expect(view.textContent).not.toMatch(/[^.]\.\.(?!\.)/);
  });
});

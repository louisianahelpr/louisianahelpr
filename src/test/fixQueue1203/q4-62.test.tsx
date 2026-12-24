/**
 * Fix queue 12-03, packet Q4-62 (Declutter: Helpr delivery and seller delivers, part 2). One test per finding, each
 * named by its id. FTU-1163, FTU-1272, FTU-1273 and FTU-1278 were fixed with Q4-11 (src/test/fixQueue1203/q4-11.test.tsx).
 *
 * FTU-1274: the buyer and the seller read "damaged on the way" for every delivery the server closed as 'failed'. The
 * backend half (helpr_task_view end_reason) is proven in src/test/pglite/taskViewEndReason.pglite.mjs.
 * V-204: a guest who followed a Wanted link saw only the for-sale grid with no word why.
 *
 * @mutate src/lib/declutter/deliveryCustomerEndLine.ts |         ? wordInLang("ddw.q462.endBackBuyer", |         ? damaged \|\| wordInLang("ddw.q462.endBackBuyer",
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |     line = customerEndLine(v, side, who, |     line = customerEndLine({ end_reason: "damaged" }, side, who,
 * @mutate src/lib/declutter/deliveryHeadStep.ts | customerEndLine(task, "buyer", who, | customerEndLine({ end_reason: "damaged" }, "buyer", who,
 * @mutate supabase/migrations/20261209210500_task_view_end_reason.sql |       CASE WHEN t.status = 'failed' AND t.close_note = 'Damaged in delivery' THEN 'damaged' |       CASE WHEN t.status = 'failed' THEN 'damaged'
 * @mutate src/components/declutter/DeclutterGuest.tsx |         <h2 className="text-base font-semibold">{gw("g.q462.wantedHead")}</h2>\n |
 * @mutate src/components/declutter/DeclutterGuest.tsx |         <h2 data-guest-for-sale="" className="text-base font-semibold mt-3">{gw("g.q462.forSaleHead")}</h2>\n |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const state = vi.hoisted(() => ({ view: null as unknown }));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/lib/declutter/noHelpr", () => ({ fetchHelprNoShowReport: async () => null, fetchNoHelprChoice: async () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const read = { select: () => read, eq: () => read, maybeSingle: async () => ({ data: null, error: null }) };
  return { supabase: { rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => read } };
});
vi.mock("@/lib/helprTasks/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/helprTasks/api")>("@/lib/helprTasks/api");
  return { ...real, fetchTaskView: async () => state.view, taskPhotoUrl: async (p: string) => `https://signed.test/${p}` };
});
vi.mock("@/lib/declutter/deliveryRaise", () => ({ fetchDeliveryRaiseStatus: async () => null, startDeliveryRaise: vi.fn() }));
vi.mock("@/lib/declutter/deliveryTip", () => ({ fetchMyPaidDeliveryTips: async () => [], fetchTipsOnMyDeliveries: async () => new Map(), startDeliveryTip: vi.fn() }));

import { OrderDeliveryPanel } from "@/components/declutter/DeclutterDeliveryViews";
import { DeclutterGuestBrowseJoin } from "@/components/declutter/DeclutterGuest";
import { deliveryHeadStep } from "@/lib/declutter/deliveryHeadStep";
import type { TaskView } from "@/lib/helprTasks/api";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { enGuest } from "@/lib/i18n/enGuest";
import { esGuest } from "@/lib/i18n/esGuest";

const VIEW = {
  task_id: "t1", source_kind: "declutter_delivery", source_id: "o1", role: "customer", status: "failed", size: "small",
  title: "Lamp", pickup_area: "Mid-City", dropoff_area: "Baker, LA", trip_miles: 9,
  take_home_cents: null, pay_cents: null, fee_cents: null, open_until: "2099-10-18T15:00:00Z", latest_pickup_at: "2099-10-23T15:00:00Z",
  pickup_slot_start: null, accepted_at: "2099-10-17T15:00:00Z", picked_up_at: "2099-10-17T16:00:00Z", delivered_at: null, confirmed_at: null, confirmed_by: null,
  helpr_first_name: "Hank", pickup_address: null, pickup_lat: null, pickup_lng: null, dropoff_address: null, dropoff_lat: null,
  dropoff_lng: null, pickup_photo_path: null, dropoff_photo_path: null, problem_open: false, handed_over_at: null,
};

function show(el: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{el}</QueryClientProvider>);
}

const DAMAGED_BUYER = "Our team found the item was damaged during delivery. What happens to your money shows on this order.";
const DAMAGED_SELLER = "Our team found the item was damaged during delivery.";

beforeEach(() => { state.view = null; });
afterEach(cleanup);

describe("Q4-62: Helpr delivery and seller delivers (part 2)", () => {
  it("FTU-1274: the buyer's and the seller's delivery panel say how a failed delivery ended, damaged only when it was", async () => {
    const cases: Array<[string | null, string, string]> = [
      ["damaged", DAMAGED_BUYER, DAMAGED_SELLER],
      ["back_with_seller", "The delivery couldn't be finished and the item went back to the seller. What happens to your money shows on this order.", "The delivery couldn't be finished, so the item came back to you."],
      ["buyer_collected", "You collected it from Hank.", "The buyer collected it from Hank."],
      ["helpr_fault", "Louisiana Helpr looked into this delivery and found Hank at fault. What happens to your money shows on this order.", "Louisiana Helpr looked into this delivery and found Hank at fault."],
      [null, "This delivery was closed before it got to you. What happens to your money shows on this order.", "This delivery was closed before it got to the buyer."],
    ];
    for (const [reason, buyer, seller] of cases) {
      state.view = { ...VIEW, end_reason: reason };
      const a = show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
      expect(await screen.findByText(buyer), `buyer ${reason}`).toBeInTheDocument();
      if (reason !== "damaged") expect(screen.queryByText(/damaged/)).toBeNull();
      a.unmount();
      const b = show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" />);
      expect(await screen.findByText(seller), `seller ${reason}`).toBeInTheDocument();
      if (reason !== "damaged") expect(screen.queryByText(/damaged/)).toBeNull();
      b.unmount();
    }
  });

  it("FTU-1274: the buyer's order card head says the same ending, damaged only when it was", () => {
    const tv = (over: Record<string, unknown>) => ({ ...VIEW, ...over }) as unknown as TaskView;
    expect(deliveryHeadStep(tv({ end_reason: "damaged" }))?.text).toBe(enDeclBuy["dbuy.q4.dDamaged"]);
    expect(deliveryHeadStep(tv({ end_reason: "buyer_collected" }))?.text).toBe("You collected it from Hank.");
    expect(deliveryHeadStep(tv({ end_reason: "back_with_seller" }))?.text).toBe(enDeclDeliver["ddw.q462.endBackBuyer"]);
    expect(deliveryHeadStep(tv({ end_reason: "helpr_fault" }))?.text).toBe("Louisiana Helpr looked into this delivery and found Hank at fault. What happens to your money shows on this order.");
    expect(deliveryHeadStep(tv({ end_reason: null }))?.text).toBe(enDeclDeliver["ddw.q462.endClosedBuyer"]);
  });

  it("FTU-1274: helpr_task_view's newest definition names the ending by helpr_my_tasks' close_note rule", () => {
    const dir = resolve(process.cwd(), "supabase/migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const newest = files.filter((f) => /CREATE OR REPLACE FUNCTION public\.helpr_task_view\(/.test(readFileSync(resolve(dir, f), "utf8"))).pop();
    expect(newest).toMatch(/_task_view_end_reason\.sql$/);
    const sql = readFileSync(resolve(dir, newest as string), "utf8");
    for (const [note, reason] of [["Damaged in delivery", "damaged"], ["Decided as the Helpr''s fault", "helpr_fault"],
      ["The buyer collected it from the Helpr", "buyer_collected"], ["The Helpr could not finish", "back_with_seller"]]) {
      expect(sql).toContain(`WHEN t.status = 'failed' AND t.close_note = '${note}' THEN '${reason}'`);
    }
    expect(sql).toContain("'end_reason', CASE WHEN v_role <> 'candidate' THEN");
  });

  it("V-204: a guest on a Wanted link is told Wanted posts are for members, and the grid below is named 'For sale near you'", () => {
    render(<MemoryRouter initialEntries={["/declutter?tab=wanted"]}><DeclutterGuestBrowseJoin /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "What neighbors are looking for" })).toBeInTheDocument();
    expect(screen.getByText("Wanted posts are only for members, so you need to log in to see them.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Looking for something? Join free to post what you want" })).toHaveAttribute("href", "/signup?redirect=" + encodeURIComponent("/declutter?tab=wanted&post=1"));
    expect(screen.getByRole("heading", { name: "For sale near you" })).toBeInTheDocument();
    // Still no second sign-up (owner 11-27): the header's Join / Log in covers it.
    expect(screen.queryByRole("link", { name: "Join free" })).toBeNull();
    cleanup();
    render(<MemoryRouter initialEntries={["/declutter"]}><DeclutterGuestBrowseJoin /></MemoryRouter>);
    expect(screen.queryByRole("heading", { name: "What neighbors are looking for" })).toBeNull();
  });

  it("FTU-1274 + V-204: every new string has its Spanish twin and reads plainly", () => {
    const pairs: Array<[Record<string, string>, Record<string, string>, string]> = [
      [enDeclDeliver, esDeclDeliver, "ddw.q462."],
      [enGuest, esGuest, "g.q462."],
    ];
    const read: string[] = [];
    for (const [en, es, prefix] of pairs) {
      for (const k of Object.keys(en).filter((x) => x.startsWith(prefix))) {
        read.push(k);
        expect(es[k], k).toBeTruthy();
        expect(es[k], k).not.toBe(en[k]);
        expect(`${en[k]} ${es[k]}`, k).not.toMatch(/—|!|seamless|effortless/i);
        expect((en[k].match(/\{\w+\}/g) ?? []).sort(), k).toEqual((es[k].match(/\{\w+\}/g) ?? []).sort());
      }
    }
    expect(read.length).toBeGreaterThan(10);
  });
});

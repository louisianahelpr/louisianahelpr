/**
 * Fix queue 12-03, packet Q1-16 (Declutter deep audit 12-03, item page). One test per finding, each named by its id.
 * Page-level proofs (the item page as a member, a guest and the seller) are in
 * src/components/declutter/declutterItemPage.test.tsx under "fix queue Q1-16".
 * Already on the train before this packet, so only checked here, not rebuilt:
 *   DEC-043 part 3 (the saver's drop notice): 20261203181503 (FTU-1760, Q1-05), with Q1-05's PGlite proof.
 *   DEC-045's guest line (DeclutterGuestJoin footer = deliveredLine): Q4-17 (V-213).
 *   DEC-044 (guests read the questions): Q4-17 (V-213), declutter_guest_item_questions (20261204054627).
 *
 * @mutate src/components/declutter/DeclutterPriceDrop.tsx | price: mine ? formatPrice(lowestCents) : oneItemTotalDollars(lowestCents), | price: formatPrice(lowestCents),
 * @mutate src/components/declutter/DeclutterPriceDrop.tsx | {t(mine ? "dp.dropRuleMine" : "dp.dropRuleBuyer", { pct })} | {t(mine ? "dp.dropRuleMine" : "dp.dropRule", { pct })}
 * @mutate src/lib/declutter/priceHint.ts |   const show = (cents: number) => formatPrice(buyer ? buyNowTotalCents(cents) : cents); |   const show = (cents: number) => formatPrice(cents);
 * @mutate supabase/functions/declutter-ai-reply/reply.ts |     buyer_price_dollars: listing.priceCents === null ? null : buyerPriceCents(listing.priceCents) / 100, |     buyer_price_dollars: listing.priceCents === null ? null : listing.priceCents / 100,
 * @mutate src/lib/declutter/priceDrop.ts |   const lowestCents = Math.max(MIN_PRICED_CENTS, dropStepCents(item.current_price_cents, pct)); |   const lowestCents = dropStepCents(item.current_price_cents, pct);
 * @mutate src/components/declutter/problemReasons.ts | ["damaged", "It's damaged"], ["safety", "I felt unsafe"], ["other", "Something else"]],\n  },\n  seller | ["damaged", "It's damaged"], ["other", "Something else"]],\n  },\n  seller
 * @mutate src/components/declutter/ItemPickupBlock.tsx |   const noWays = ticked !== null && ticked.length === 0 && free; |   const noWays = ticked !== null && ticked.length === 0;
 * @mutate src/components/declutter/DeclutterItemView.tsx |       {!isSeller && (\n        <div id="declutter-more-from-seller" |       {!isSeller && afterPaint && (\n        <div id="declutter-more-from-seller"
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | It's only in their data download if they ask for one. | It stays with us.
 */
import { describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const api = vi.hoisted(() => ({ handovers: [] as string[] }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn(async () => ({ data: [], error: null })), from: vi.fn(), auth: { getUser: vi.fn(async () => ({ data: { user: null }, error: null })) } },
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/handover")>()), reportProblem: vi.fn(), setProblemWants: vi.fn() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchItemHandovers: async () => api.handovers,
  fetchItemPickupPlaces: async () => [],
  fetchItemPickupWindows: async () => [],
}));

import { PriceDropBanner } from "@/components/declutter/DeclutterPriceDrop";
import { priceHintWords } from "@/lib/declutter/priceHint";
import { buyNowTotalCents } from "@/lib/declutter/money";
import { nextPriceDrop } from "@/lib/declutter/priceDrop";
import { buyerPriceCents, replyUserText, REPLY_SYSTEM_PROMPT } from "../../../supabase/functions/declutter-ai-reply/reply";
import { PROBLEM_REASONS, type ProblemStage } from "@/components/declutter/problemReasons";
import { ProblemForm } from "@/components/declutter/DeclutterProblemForm";
import { DeclutterGuestJoin } from "@/components/declutter/DeclutterGuest";
import { ItemPickupBlock } from "@/components/declutter/ItemPickupBlock";
import { BundleSaveBox } from "@/components/declutter/DeclutterBundleRow";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { readFileSync } from "node:fs";

const wrap = (ui: ReactNode) =>
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);
const DEFS = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
const fnBody = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("Q1-16: Declutter item page", () => {
  it("DEC-043: a buyer reads every price on the item page fee included ($25 item: $26.95; drop to $23: $24.85)", () => {
    // (1) The price-drop line: the buyer's one price; the seller keeps their own item price.
    const at = new Date(Date.now() + 2 * 86_400_000);
    const buyer = render(<PriceDropBanner lowestCents={2300} at={at} pct={5} />);
    expect(buyer.container.textContent).toMatch(/^Price may drop to \$24\.85 /);
    // "rounded down to a whole dollar" is true only of the seller's price.
    expect(buyer.container.textContent).not.toMatch(/rounded down|whole dollar/);
    buyer.unmount();
    const seller = render(<PriceDropBanner lowestCents={2300} at={at} pct={5} mine />);
    expect(seller.container.textContent).toMatch(/^Price may drop to \$23 /);
    seller.unmount();
    expect(esDeclPanels["dp.dropRuleBuyer"]).toBeTruthy();
    expect(enDeclPanels["dp.dropRuleBuyer"]).not.toMatch(/whole dollar/);

    // (2) The fair-price hint: a buyer's range is converted the same way; the seller's (sell flow) is not.
    const hint = { low_cents: 2000, high_cents: 2500, sales: 20 };
    expect(priceHintWords(hint, "this_area", true)?.headline).toBe("Most items like this sold for $21.70–$26.95 in this area");
    expect(priceHintWords(hint, "near_you")?.headline).toBe("Most items like this sold for $20–$25 near you");

    // (3) The AI's suggested public answer is handed the buyer's price, never the bare item price.
    const text = replyUserText("How much?", { title: "Lamp", description: "Brass.", category: "decor", conditionStars: 4, priceCents: 2500 });
    expect(text).toContain('"buyer_price_dollars":26.95');
    expect(text).not.toMatch(/"price_dollars":25\b/);
    expect(REPLY_SYSTEM_PROMPT).toMatch(/buyer_price_dollars/);
    for (let p = 1; p <= 200_000; p++) {
      if (buyerPriceCents(p) !== buyNowTotalCents(p)) throw new Error(`reply.ts buyerPriceCents(${p}) = ${buyerPriceCents(p)}, app ${buyNowTotalCents(p)}`);
    }
    expect(buyerPriceCents(0)).toBe(0);

    // (4) The saver's notice: the newest declutter_price_drop_alert (20261203181503, FTU-1760) names the buyer's figure,
    // built from the server's own fee rule (declutter_buyer_fee_cents), never a restated formula. This packet adds no
    // second definition on top of it.
    // FTUD (20261212100000, free notices) restated it; the buyer's figure below is read from that newest body.
    expect(DEFS.get("declutter_price_drop_alert")?.file).toContain("20261212100000");
    const alert = fnBody("declutter_price_drop_alert");
    expect(alert.length).toBeGreaterThan(800);
    expect(alert).toContain("format('\"%s\" dropped to %s.', NEW.title, public.declutter_price_text(NEW.current_price_cents + public.declutter_buyer_fee_cents(NEW.current_price_cents)))");
    expect(alert).not.toMatch(/0\.05|\+ 70/);
  });

  it("DEC-043 (review): a $1.00 to $1.05 item never shows a drop under $1, since a priced item can't go under $1", () => {
    const live = { status: "live", sale_mode: "offers", live_at: "2026-10-10T12:00:00Z", last_price_drop_on: "2026-10-19" };
    const now = new Date("2026-10-20T15:00:00Z");
    // $1.05 at 5%: the step is $0, but the sweep's floor is at least $1 (declutter_items_current_price_cap), so the
    // lowest it can reach is $1.00 ($1.75 to a buyer), never "Price may drop to $0".
    expect(nextPriceDrop({ ...live, current_price_cents: 105 }, now)?.lowestCents).toBe(100);
    const banner = render(<PriceDropBanner lowestCents={100} at={new Date(now.getTime() + 86_400_000)} pct={5} />);
    expect(banner.container.textContent).toMatch(/^Price may drop to \$1\.75 /);
    banner.unmount();
    // $1.00 can't drop at all: no line.
    expect(nextPriceDrop({ ...live, current_price_cents: 100 }, now)).toBeNull();
    // Every priced item from $1 to $30: the line never names less than $1, and never the price itself.
    let checked = 0;
    for (let c = 100; c <= 3000; c++) {
      for (const pct of [5, 10, 15, 20]) {
        const d = nextPriceDrop({ ...live, current_price_cents: c, drop_pct: pct }, now);
        if (d && (d.lowestCents < 100 || d.lowestCents >= c)) throw new Error(`$${c / 100} at ${pct}%: ${d.lowestCents}`);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(11_000);
  });

  it("DEC-231: a buyer getting a delivery at home can say they felt unsafe, which shows call 911 and Get help now", () => {
    expect(PROBLEM_REASONS.buyer.delivery.map(([r]) => r)).toContain("safety");
    // The class: every stage of both sides offers safety.
    let stages = 0;
    for (const side of ["buyer", "seller"] as const) {
      for (const [stage, reasons] of Object.entries(PROBLEM_REASONS[side]) as [ProblemStage, [string, string][]][]) {
        expect(reasons.map(([r]) => r), `${side}/${stage}`).toContain("safety");
        stages++;
      }
    }
    expect(stages).toBe(8); // DBU-02 added porchOut (the item is out on the porch) to both sides
    wrap(<ProblemForm orderId="o1" side="buyer" stage="delivery" open onOpenChange={() => undefined} />);
    fireEvent.click(screen.getByRole("radio", { name: "I felt unsafe" }));
    const help = document.querySelector("[data-problem-safety]");
    expect(help?.textContent).toMatch(/If you're in danger right now, call 911\./);
  });

  it("DEC-042: See <name>'s items scrolls to the rows' mount (the page now draws it from the first paint)", () => {
    // The page-level proof (the mount exists before the rows load, for a member and a guest) is in
    // declutterItemPage.test.tsx; here the button itself reaches a real element.
    const mount = document.createElement("div");
    mount.id = "declutter-more-from-seller";
    document.body.appendChild(mount);
    const scrolled: Element[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
    try {
      wrap(<BundleSaveBox summary={{ count: 3, capped: false, firstName: "Marie", free: false, pickup: true, offer: "Buy 2+, get 10% off" }} />);
      fireEvent.click(screen.getByRole("button", { name: "See Marie's items" }));
    } finally {
      Element.prototype.scrollIntoView = before;
      mount.remove();
    }
    expect(scrolled).toEqual([mount]);
    const view = readFileSync(resolve(__dirname, "../../components/declutter/DeclutterItemView.tsx"), "utf8");
    const rows = readFileSync(resolve(__dirname, "../../components/declutter/DeclutterItemRows.tsx"), "utf8");
    expect(view).toMatch(/\{!isSeller && \(\s*<div id="declutter-more-from-seller"/);
    expect(rows).not.toContain('id="declutter-more-from-seller"');
  });

  it("DEC-045: a paid item with no ticks lists Helpr delivery in the pickup block (guests too), and the guest panel keeps the delivery line", async () => {
    wrap(<DeclutterGuestJoin free={false} footer={<div data-item-delivered="">Or a local Helpr delivers it</div>} />);
    expect(document.querySelector("[data-guest-join] [data-item-delivered]")).not.toBeNull();
    // The pickup block: "The seller hasn't said how" only for a free item; a paid item always has Helpr delivery (DC-4).
    api.handovers = [];
    const paid = wrap(<ItemPickupBlock itemId="i1" sellerId="s1" guest porchOk={false} areaLabel="Lafayette" free={false} isSeller={false} showAddressNote readTimes={false} />);
    await waitFor(() => expect(document.querySelector("[data-pickup-way='delivery']")).not.toBeNull());
    expect(paid.container.textContent).not.toContain("hasn't said how");
    paid.unmount();
    wrap(<ItemPickupBlock itemId="i2" sellerId="s1" guest porchOk={false} areaLabel="Lafayette" free isSeller={false} showAddressNote readTimes={false} />);
    expect(await screen.findByText("The seller hasn't said how buyers can get it yet.")).toBeInTheDocument();
  });

  it("DEC-229: the admin's decision note says what really happens to it (not sent, but in both sides' data download), and is a real (bordered) field", () => {
    const card = readFileSync(resolve(__dirname, "../../components/admin/settings/DeclutterProblemsCard.tsx"), "utf8");
    expect(card).not.toContain("both sides see it");
    expect(card).not.toContain("it isn't sent to the buyer or seller)");
    // FTUD-295: the label is short; the data-download fact is the hint right under the box.
    expect(card).toMatch(/<label htmlFor=\{id\("note"\)\}[^>]*>Private note \(not sent to either side\)<\/label>\s*<Textarea id=\{id\("note"\)\}/);
    expect(card).toContain("It's only in their data download if they ask for one.");
    // The label's "in their data download" is true only while the newest export_my_data keeps admin_note
    // in both declutter_problems copies. If a later migration strips it (like category_suggestions does),
    // this fails and the label must change with it.
    const exp = fnBody("export_my_data");
    const reported = exp.match(/'declutter_problems', \(SELECT coalesce\(jsonb_agg\((.*?)\), '\[\]'::jsonb\)/)?.[1];
    const aboutMe = exp.match(/'declutter_problems_about_me', \(SELECT coalesce\(jsonb_agg\((.*?)\), '\[\]'::jsonb\)/)?.[1];
    expect(reported).toMatch(/^to_jsonb\(t\) - 'decided_by'$/);
    expect(aboutMe).toMatch(/^to_jsonb\(t\) - 'decided_by' - 'reporter_id' - 'photo_paths'$/);
    expect(reported).not.toContain("admin_note");
    expect(aboutMe).not.toContain("admin_note");
    expect(exp).toMatch(/'category_suggestions', \(SELECT coalesce\(jsonb_agg\(to_jsonb\(t\) - 'reviewed_by' - 'admin_note'\)/);
    // The note stays internal: no decide function puts it in a member notice, and the member read never returns it.
    expect(fnBody("declutter_order_problem")).not.toContain("admin_note");
  });
});

/**
 * Fix queue 12-03, packet Q1-16 (Declutter deep audit 12-03, item page). One test per finding, each named by its id.
 * Page-level proofs (the item page as a member, a guest and the seller) are in
 * src/components/declutter/declutterItemPage.test.tsx under "fix queue Q1-16". SQL proofs in PGlite:
 *   DEC-043 (the saver's notice): src/test/pglite/declutterPriceDropBuyerPrice.pglite.mjs (BEFORE=1 -> 4 FAIL)
 *   DEC-044 (the guests' read): src/test/pglite/declutterPublicItemQuestions.pglite.mjs (BEFORE=1 -> FAIL)
 *
 * @mutate src/components/declutter/DeclutterPriceDrop.tsx | price: mine ? formatPrice(lowestCents) : oneItemTotalDollars(lowestCents), | price: formatPrice(lowestCents),
 * @mutate src/lib/declutter/priceHint.ts |   const show = (cents: number) => formatPrice(buyer ? buyNowTotalCents(cents) : cents); |   const show = (cents: number) => formatPrice(cents);
 * @mutate supabase/functions/declutter-ai-reply/reply.ts |     buyer_price_dollars: listing.priceCents === null ? null : buyerPriceCents(listing.priceCents) / 100, |     buyer_price_dollars: listing.priceCents === null ? null : listing.priceCents / 100,
 * @mutate supabase/migrations/20261203231450_declutter_price_drop_buyer_price.sql | public.declutter_buyer_price_text(NEW.current_price_cents)) END; | public.declutter_price_text(NEW.current_price_cents)) END;
 * @mutate src/components/declutter/problemReasons.ts | ["damaged", "It's damaged"], ["safety", "I felt unsafe"], ["other", "Something else"]],\n  },\n  seller | ["damaged", "It's damaged"], ["other", "Something else"]],\n  },\n  seller
 * @mutate src/components/declutter/DeclutterGuest.tsx |       {footer}\n    </section> |     </section>
 * @mutate src/components/declutter/ItemPickupBlock.tsx |   const noWays = ticked !== null && ticked.length === 0 && free; |   const noWays = ticked !== null && ticked.length === 0;
 * @mutate src/components/declutter/DeclutterQuestions.tsx |     queryFn: () => (guest ? fetchPublicQuestions(itemId) : fetchQuestions(itemId)), |     queryFn: () => fetchQuestions(itemId),
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | Note for our records (only admins see it) | Note (both sides see it)
 */
import { describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const api = vi.hoisted(() => ({ questions: [] as unknown[], memberReads: 0, publicReads: 0, sellerReads: 0, handovers: [] as string[] }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn(async () => ({ data: [], error: null })), from: vi.fn(), auth: { getUser: vi.fn(async () => ({ data: { user: null }, error: null })) } },
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/handover")>()), reportProblem: vi.fn(), setProblemWants: vi.fn() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchQuestions: async () => { api.memberReads++; return api.questions; },
  fetchPublicQuestions: async () => { api.publicReads++; return api.questions; },
  fetchMyQuestionIds: async () => new Set<string>(),
  fetchSellerCard: async () => { api.sellerReads++; return { name: "Marie Landry", avatarUrl: null, joinedAt: null }; },
  fetchItemHandovers: async () => api.handovers,
  fetchItemPickupPlaces: async () => [],
  fetchItemPickupWindows: async () => [],
}));

import { PriceDropBanner } from "@/components/declutter/DeclutterPriceDrop";
import { priceHintWords } from "@/lib/declutter/priceHint";
import { buyNowTotalCents } from "@/lib/declutter/money";
import { buyerPriceCents, replyUserText, REPLY_SYSTEM_PROMPT } from "../../../supabase/functions/declutter-ai-reply/reply";
import { PROBLEM_REASONS, type ProblemStage } from "@/components/declutter/problemReasons";
import { ProblemForm } from "@/components/declutter/DeclutterProblemForm";
import { DeclutterGuestJoin } from "@/components/declutter/DeclutterGuest";
import { ItemPickupBlock } from "@/components/declutter/ItemPickupBlock";
import { DeclutterQuestions } from "@/components/declutter/DeclutterQuestions";
import { BundleSaveBox } from "@/components/declutter/DeclutterBundleRow";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enQuestions } from "@/lib/i18n/enQuestions";
import { esQuestions } from "@/lib/i18n/esQuestions";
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
    expect(buyer.container.textContent).toMatch(/^Next possible drop: \$24\.85, /);
    // "rounded down to a whole dollar" is true only of the seller's price.
    expect(buyer.container.textContent).not.toMatch(/rounded down|whole dollar/);
    buyer.unmount();
    const seller = render(<PriceDropBanner lowestCents={2300} at={at} pct={5} mine />);
    expect(seller.container.textContent).toMatch(/^Next possible drop: \$23, /);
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

    // (4) The saver's notice: the newest declutter_price_drop_alert names the buyer's figure, built from the server's
    // own fee rule (declutter_buyer_fee_cents), never a restated formula. Behaviour: the PGlite proof above.
    const alert = fnBody("declutter_price_drop_alert");
    expect(alert.length).toBeGreaterThan(800);
    expect(alert).toContain("format('\"%s\" dropped to %s.', NEW.title, public.declutter_buyer_price_text(NEW.current_price_cents))");
    expect(alert).not.toContain("public.declutter_price_text(NEW.current_price_cents)");
    const helper = fnBody("declutter_buyer_price_text");
    expect(helper).toContain("public.declutter_buyer_fee_cents(p_price_cents)");
    expect(helper).not.toMatch(/0\.05|\+ 70/);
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
    expect(stages).toBe(6);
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

  it("DEC-045: a guest's buy panel carries the Helpr delivery line, and a paid item with no ticks lists Helpr delivery", async () => {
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

  it("DEC-044: a guest reads the public questions and answers, with no seller name, no Report and no Ask box", async () => {
    const TODAY = new Date().toISOString();
    api.questions = [
      { id: "q1", item_id: "i1", question: "Does it come with the cushions?", answer: "Yes, both.", created_at: TODAY, answered_at: TODAY },
    ];
    api.memberReads = api.publicReads = api.sellerReads = 0;
    wrap(<DeclutterQuestions itemId="i1" sellerId="s1" isSeller={false} canAsk guest />);
    expect(await screen.findByText("Does it come with the cushions?")).toBeInTheDocument();
    expect((document.querySelector("[data-answer]") as HTMLElement).textContent).toBe("Yes, both.");
    expect(api.publicReads).toBe(1);
    expect(api.memberReads).toBe(0);
    expect(api.sellerReads).toBe(0);
    expect(document.querySelector("[data-report]")).toBeNull();
    expect(document.querySelector("#declutter-question")).toBeNull();
    expect(screen.getByRole("link", { name: "Sign up to ask the seller a question." }).getAttribute("href")).toMatch(/^\/signup\?redirect=/);
    expect(esQuestions["dq.guestSignUp"]).toBeTruthy();
    expect(enQuestions["dq.guestSignUp"]).toBe("Sign up to ask the seller a question.");
    // The server read: anon only, only for an item a guest may read, never the asker.
    const read = fnBody("declutter_public_item_questions");
    expect(read).toContain("AND public.declutter_open_to_guests() AND public.declutter_item_link_visible(p_item_id)");
    expect(read).toContain("AND q.removed_at IS NULL");
    expect(read).not.toMatch(/asker_id|seller_id/);
    const mig = readFileSync(resolve(__dirname, "../../../supabase/migrations/20261203231451_declutter_public_item_questions.sql"), "utf8");
    expect(mig).toContain("GRANT EXECUTE ON FUNCTION public.declutter_public_item_questions(uuid) TO anon, service_role;");
  });

  it("DEC-229: the admin's decision note no longer claims both sides see it, and is a real (bordered) field", () => {
    const card = readFileSync(resolve(__dirname, "../../components/admin/settings/DeclutterProblemsCard.tsx"), "utf8");
    expect(card).not.toContain("both sides see it");
    expect(card).toMatch(/<label htmlFor=\{id\("note"\)\}[^>]*>Note for our records \(only admins see it\)<\/label>\s*<Textarea id=\{id\("note"\)\}/);
    // The note stays internal: no decide function puts it in a member notice, and the member read never returns it.
    expect(fnBody("declutter_order_problem")).not.toContain("admin_note");
  });
});

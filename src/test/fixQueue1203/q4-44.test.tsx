/**
 * Fix queue 1203 Q4-44 (Declutter item page: pickup block, guest view, question notices, freshness). One test per
 * finding, named with its id. Backend proof for DEC-048: src/test/pglite/declutterQuestionNoticeAnchor.pglite.mjs.
 *
 * @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql |         '/declutter/item/' \|\| v_item.id::text \|\| '#declutter-questions', NEW.asker_id); |         '/declutter/item/' \|\| v_item.id::text, NEW.asker_id);
 * @mutate src/lib/nativePush.ts |     return url.pathname + (url.search \|\| "") + (url.hash \|\| ""); |     return url.pathname + (url.search \|\| "");
 * @mutate src/components/declutter/DeclutterQuestions.tsx | toast(t("dq.questionPostedTold")); | toast(t("dq.questionPosted"));
 * @mutate src/components/declutter/DeclutterGuest.tsx |   if (viewWant) return gw(viewWant); |
 * @mutate src/components/declutter/DeclutterGuest.tsx |   if (view === "deliver" \|\| q.get("tab") === "deliver") return gw("g.want.deliver"); |
 * @mutate src/components/declutter/DeclutterGuest.tsx |   if (reserved) { |   if (false) {
 * @mutate src/components/declutter/DeclutterItemView.tsx |  reserved={it.status === "reserved"} trades= |  trades=
 * @mutate src/components/declutter/DeclutterGuest.tsx | gw(free ? "g.reservedFreeTitle" : "g.reservedTitle")}>{gw(free ? "g.reservedFreeBody" : "g.reservedBody")} | gw("g.reservedTitle")}>{gw("g.reservedBody")}
 * @mutate src/components/declutter/ItemHeaderPrice.tsx |   if (heldCents !== null) { |   if (false) {
 * @mutate src/components/declutter/DeclutterItemView.tsx | <ItemHeaderPrice it={it} isSeller={isSeller} dropped={dropped} signedIn={!!user} /> | <span data-item-base-price="">{buyerPriceLabel(it.current_price_cents)}</span>
 * @mutate src/components/declutter/DeclutterYourOffer.tsx |       {!free && !trade && line.price_cents > 0 && ( |       {false && (
 * @mutate src/components/declutter/ItemPickupBlock.tsx |   if (ways.isPending \|\| ways.isError) { |   if (false) {
 * @mutate src/components/declutter/ItemPickupBlock.tsx |   if (deliveryAlways && !free && !rows.some((r) => r.way === "delivery")) |   if (false)
 * @mutate src/components/declutter/DeclutterItemView.tsx |             deliveryAlways={canAct && !free} |             deliveryAlways={false}
 * @mutate src/lib/declutter/orderFreshness.ts |     qc.setQueryDefaults(["declutter", head], { staleTime: ITEM_PAGE_STALE_MS, refetchOnMount: true }); |     void head;
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |     onError: (err) => { rereadIfItemChanged(err); toast.error(declutterErrorMessage(err)); }, |     onError: (err) => { toast.error(declutterErrorMessage(err)); },
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  ways: ["porch"] as string[] | null,
  waysMode: "ok" as "ok" | "pending" | "error",
  cart: [] as unknown[],
}));

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchItemHandovers: () =>
    h.waysMode === "pending" ? new Promise(() => {}) : h.waysMode === "error" ? Promise.reject(new Error("boom")) : Promise.resolve(h.ways),
  fetchItemPickupPlaces: async () => [],
  fetchMyCart: async () => h.cart,
  fetchSellerCard: async () => ({ name: "Dana R" }),
  fetchGuestSellerFirstName: async () => "Dana",
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({ ...(await orig<object>()), fetchItemPickupWindows: async () => [] }));

import { newestFunction } from "@/test/helpers/parityReaders";
import { blankComments } from "@/test/helpers/blankNonCode";
import { appendRef } from "@/lib/nativePush";
import { DeclutterGuestBrowseJoin, DeclutterGuestJoin } from "@/components/declutter/DeclutterGuest";
import { ReservedForYou } from "@/components/declutter/DeclutterYourOffer";
import { ItemHeaderPrice } from "@/components/declutter/ItemHeaderPrice";
import type { DeclutterItem } from "@/lib/declutter/api";
import { ItemPickupBlock } from "@/components/declutter/ItemPickupBlock";
import { OLD_DECLUTTER_VIEWS } from "@/lib/declutter/tabs";
import { ITEM_PAGE_QUERY_HEADS, ITEM_PAGE_STALE_MS, keepOrderReadsFresh } from "@/lib/declutter/orderFreshness";
import { refusedForItemState } from "@/lib/declutter/itemStateRefusal";
import type { CartLine } from "@/lib/declutter/api";
import { enQuestions } from "@/lib/i18n/enQuestions";
import { esQuestions } from "@/lib/i18n/esQuestions";
import { enGuest } from "@/lib/i18n/enGuest";
import { esGuest } from "@/lib/i18n/esGuest";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

const SRC = join(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(join(SRC, rel), "utf8"));
const wrap = (ui: ReactNode, url = "/declutter/item/i1") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}>{ui}</MemoryRouter>
  </QueryClientProvider>,
);

afterEach(() => { cleanup(); h.ways = ["porch"]; h.waysMode = "ok"; h.cart = []; });

const block = (over: Partial<Parameters<typeof ItemPickupBlock>[0]> = {}) => (
  <ItemPickupBlock itemId="i1" sellerId="s1" guest={false} porchOk={false} areaLabel="Lafayette" free={false} isSeller={false}
    showAddressNote readTimes={false} {...over} />
);

describe("Q4-44", () => {
  it("DEC-048 / FTU-1059: both question notices open the item at the questions, a push tap keeps the hash, and the toast says they'll be told", () => {
    const def = newestFunction("declutter_question_notice");
    expect(def.file).toBe("20261213071506_dec_notices_clear_reopen_words_nudge_title.sql"); // DEC-460 restated it (the notice carries the question)
    const links = [...def.body.matchAll(/'\/declutter\/item\/'\s*\|\|\s*v_item\.id::text([^,]*),/g)].map((m) => m[1].trim());
    expect(links.length).toBe(2);
    for (const l of links) expect(l).toBe("|| '#declutter-questions'");
    // The push tap's ?ref=notif keeps the hash, so DeclutterQuestions scrolls to the question.
    expect(appendRef(`/declutter/item/abc#declutter-questions`, "notif")).toBe("/declutter/item/abc?ref=notif#declutter-questions");
    expect(appendRef(`/home?job=j1`, "notif")).toBe("/home?job=j1&ref=notif");
    expect(code("src/components/declutter/DeclutterQuestions.tsx")).toContain('toast(t("dq.questionPostedTold"))');
    expect(enQuestions["dq.questionPostedTold"]).toBe("Question posted. We'll let you know when the seller answers.");
    expect(esQuestions["dq.questionPostedTold"]).toBe("Pregunta publicada. Le avisaremos cuando el vendedor responda.");
  });

  it("DEC-012: every old ?view= link and ?tab=deliver shows a signed-out member the log-in card for it", () => {
    const want: Record<string, string> = {
      // FTUD-237: the Buying tab says what you're buying, not "your order".
      cart: "Log in to see what you’re buying", bought: "Log in to see what you’re buying", buying: "Log in to see what you’re buying",
      sales: "Log in to see your sales", mine: "Log in to see your sales", selling: "Log in to see your sales",
      offers: "Log in to see your offer", deliver: "Log in to see your deliveries",
    };
    const views = [...OLD_DECLUTTER_VIEWS, "buying", "selling", "deliver"];
    expect(views.length).toBeGreaterThan(7);
    for (const v of views) {
      wrap(<DeclutterGuestBrowseJoin />, `/declutter?view=${v}`);
      expect(screen.getByText(want[v]), v).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login?redirect=" + encodeURIComponent(`/declutter?view=${v}`));
      cleanup();
    }
    wrap(<DeclutterGuestBrowseJoin />, "/declutter?tab=deliver");
    expect(screen.getByText("Log in to see your deliveries")).toBeInTheDocument();
    cleanup();
    // A plain visit still gets no card (owner 11-27).
    wrap(<DeclutterGuestBrowseJoin />, "/declutter");
    expect(document.querySelector("[data-guest-join]")).toBeNull();
    expect(esGuest["g.want.deliver"]).toBe("Inicie sesión para ver sus entregas");
    expect(enGuest["g.want.deliver"]).toBe("Log in to see your deliveries");
  });

  it("DEC-054: a guest on a reserved item gets the members' 'Someone is buying' notice and one Sign up, no Buy or Offer", () => {
    wrap(<DeclutterGuestJoin free={false} reserved footer={<div data-item-delivered="" />} />);
    expect(document.querySelector("[data-guest-buy]")).toBeNull();
    expect(document.querySelector("[data-guest-offer]")).toBeNull();
    expect(screen.getByText("Someone is buying this item.")).toBeInTheDocument();
    expect(screen.getByText("If they don’t check out in time, it goes back up for sale. Sign up free to save it and hear if it does.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign up free" })).toHaveAttribute("href", "/signup?reason=save_item&redirect=" + encodeURIComponent("/declutter/item/i1?save=1"));
    cleanup();
    // A live item keeps the real buttons.
    wrap(<DeclutterGuestJoin free={false} />);
    expect(document.querySelector("[data-guest-buy]")).not.toBeNull();
    expect(code("src/components/declutter/DeclutterItemView.tsx")).toContain('reserved={it.status === "reserved"} trades=');
    expect(esGuest["g.reservedTitle"]).toBe("Alguien está comprando este artículo.");
  });

  it("DEC-054 follow-up: a guest on a free item the giver picked someone for reads the members' free words, never 'buying'", () => {
    wrap(<DeclutterGuestJoin free reserved />);
    expect(screen.getByText("The giver picked someone for this item.")).toBeInTheDocument();
    expect(screen.getByText("If they don’t choose a pickup in time, it’s free again. Sign up free to save it and hear if it does.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/buying/i);
    expect(screen.getByRole("link", { name: "Sign up free" })).toBeInTheDocument();
    expect(document.querySelector("[data-guest-buy]")).toBeNull();
    expect(esGuest["g.reservedFreeTitle"]).toBe("Quien lo regala ya eligió a alguien para este artículo.");
    expect(esGuest["g.reservedFreeBody"]).toMatch(/^Si esa persona no elige una hora de recogida a tiempo, vuelve a estar gratis\. /);
    expect(enGuest["g.reservedFreeTitle"]).toBe("The giver picked someone for this item.");
  });

  it("DEC-051: the item page header shows the held price (an accepted $20 offer on a $25 item is $21.70), the list price struck", async () => {
    const item = { id: "i1", status: "reserved", current_price_cents: 2500, price_cents: 2500 } as unknown as DeclutterItem;
    h.cart = [{ item_id: "i1", seller_id: "s1", my_side: "buyer", status: "in_cart", price_cents: 2000, source: "offer" }];
    wrap(<ItemHeaderPrice it={item} isSeller={false} dropped={false} signedIn />);
    await waitFor(() => expect(document.querySelector("[data-item-held-price]")).not.toBeNull());
    const head = document.querySelector("[data-item-base-price]");
    expect(head?.firstChild?.textContent).toBe("$21.70");
    const struck = head?.querySelector("s");
    expect(struck?.textContent).toBe("$26.95");
    expect(struck?.closest("span")?.textContent).toContain(enDeclutter["decl.item.heldListPrice"]);
    expect(esDeclutter["decl.item.heldListPrice"]).toBe("Precio de lista ");
    cleanup();
    // Someone else's hold (no line of mine) or the full price keeps the plain list price.
    h.cart = [{ item_id: "i1", seller_id: "s1", my_side: "buyer", status: "in_cart", price_cents: 2500, source: "buy" }];
    wrap(<ItemHeaderPrice it={item} isSeller={false} dropped={false} signedIn />);
    await waitFor(() => expect(document.querySelector("[data-item-base-price]")?.textContent).toBe("$26.95"));
    expect(document.querySelector("[data-item-held-price]")).toBeNull();
    expect(code("src/components/declutter/DeclutterItemView.tsx")).toContain("<ItemHeaderPrice it={it} isSeller={isSeller} dropped={dropped} signedIn={!!user} />");
  });

  it("DEC-051: Reserved for you shows the agreed price (an accepted $20 offer is $21.70), never on a free item", () => {
    const line = { item_id: "i1", seller_id: "s1", my_side: "buyer", status: "in_cart", price_cents: 2000, checkout_by: new Date(Date.now() + 3_600_000).toISOString(), source: "offer" } as unknown as CartLine;
    wrap(<ReservedForYou line={line} free={false} />);
    expect(document.querySelector("[data-reserved-price]")?.textContent).toBe("Your price: $21.70");
    cleanup();
    wrap(<ReservedForYou line={{ ...line, price_cents: 0 }} free />);
    expect(document.querySelector("[data-reserved-price]")).toBeNull();
    expect(esDeclOffers["dof.yo.yourPrice"]).toBe("Su precio: {amount}");
    expect(enDeclOffers["dof.yo.yourPrice"]).toBe("Your price: {amount}");
  });

  it("DEC-055: each way says what it means under its title (already fixed by d1df6f15, confirmed)", async () => {
    h.ways = ["porch", "meetup"];
    wrap(block());
    await waitFor(() => expect(document.querySelector('[data-item-pickup-words="porch"]')).not.toBeNull());
    expect(document.querySelector('[data-item-pickup-words="porch"]')?.textContent).toBe(enDeclPanels["pb.words.porch"]);
    expect(document.querySelector('[data-item-pickup-words="meetup"]')?.textContent?.length).toBeGreaterThan(10);
  });

  it("DEC-060: while the ways are read, and after a failed read, the block never shows the seller's home; a failure offers a retry", async () => {
    h.waysMode = "pending";
    wrap(block({ porchOk: false }));
    expect(document.querySelector('[data-pickup-ways-state="loading"]')).not.toBeNull();
    expect(document.querySelector('[data-pickup-way="pickup_home"]')).toBeNull();
    expect(screen.queryByText(/seller's home/)).toBeNull();
    cleanup();
    h.waysMode = "error";
    wrap(block({ porchOk: false }));
    await waitFor(() => expect(screen.getByText("We couldn't load how you can get it.")).toBeInTheDocument());
    expect(document.querySelector('[data-pickup-way="pickup_home"]')).toBeNull();
    h.waysMode = "ok";
    h.ways = ["meetup"];
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(document.querySelector('[data-pickup-way="meetup"]')).not.toBeNull());
    expect(document.querySelector('[data-pickup-way="pickup_home"]')).toBeNull();
    expect(esDeclPanels["pb.waysError"]).toBe("No pudimos cargar cómo puede recibirlo.");
  });

  it("FTU-1053: a paid item the viewer can buy lists Helpr delivery in the pickup block, and the price line reads on its own", async () => {
    h.ways = ["porch"];
    wrap(block({ deliveryAlways: true }));
    await waitFor(() => expect(document.querySelector('[data-pickup-way="delivery"]')).not.toBeNull());
    // FTUD-65: the line names the flat price itself, under "Ways to get it"; no "Best for big items", no hours line.
    // @mutate src/components/declutter/ItemPickupBlock.tsx | const heading = rows.some((r) => r.way === "delivery" \|\| r.way === "ship") ? t("pb.waysToGet") : plainHeading; | const heading = plainHeading;
    expect(document.querySelector('[data-pickup-way="delivery"] p')?.textContent).toBe("Helpr delivery: $5 to your door ($50 for large items)");
    expect(document.querySelector("#declutter-pickup")?.textContent).toBe("Ways to get it");
    expect(document.querySelector('[data-item-pickup-hours="delivery"]')).toBeNull();
    expect(document.querySelector("[data-item-pickup-block]")?.textContent).not.toMatch(/Best for big items|at any distance/);
    cleanup();
    // Not for the seller's own view or a free item (no deliveryAlways), and never twice.
    wrap(block({ deliveryAlways: false }));
    await waitFor(() => expect(document.querySelector('[data-pickup-way="porch"]')).not.toBeNull());
    expect(document.querySelector('[data-pickup-way="delivery"]')).toBeNull();
    cleanup();
    h.ways = ["porch", "delivery"];
    wrap(block({ deliveryAlways: true }));
    await waitFor(() => expect(document.querySelector('[data-pickup-way="porch"]')).not.toBeNull());
    expect(document.querySelectorAll('[data-pickup-way="delivery"]').length).toBe(1);
    const view = code("src/components/declutter/DeclutterItemView.tsx");
    expect(view).toContain("deliveryAlways={canAct && !free}");
    // V-215 (2026-12-11): the line and its price are DeliveryEstimateLine's now.
    expect(view).toContain("<DeliveryEstimateLine ");
    expect(code("src/components/declutter/DeliveryEstimateLine.tsx")).toContain('"decl.item.deliveredAlone"');
    expect(enDeclutter["decl.item.deliveredAlone"]).toBe("Want it delivered? A local driver can bring it to you for {price}.");
    expect(esDeclutter["decl.item.deliveredAlone"]).toBeTruthy();
    expect(esDeclPanels["pb.deliveryPriced"]).toBeTruthy();
  });

  it("DEC-062: the item, its photos and its questions are read again on mount once 5 s old, and a refused buy or offer re-reads the item", () => {
    const qc = new QueryClient();
    keepOrderReadsFresh(qc);
    expect([...ITEM_PAGE_QUERY_HEADS]).toEqual(["item", "item-photos", "questions"]);
    for (const head of ITEM_PAGE_QUERY_HEADS) {
      const d = qc.getQueryDefaults(["declutter", head, "i1"]);
      expect(d.staleTime, head).toBe(ITEM_PAGE_STALE_MS);
      expect(d.refetchOnMount, head).toBe(true);
    }
    expect(ITEM_PAGE_STALE_MS).toBeLessThan(60_000);
    // A sibling key is not caught by the "item" defaults.
    expect(qc.getQueryDefaults(["declutter", "item-handovers", "i1"]).staleTime).toBeUndefined();
    expect(refusedForItemState(Object.assign(new Error("item_not_found"), { designedCode: "item_not_found" }))).toBe(true);
    expect(refusedForItemState(new Error("price_changed"))).toBe(true);
    expect(refusedForItemState(new Error("item_not_available"))).toBe(true);
    expect(refusedForItemState(new Error("offers_off"))).toBe(false);
    expect(refusedForItemState(null)).toBe(false);
    const panel = code("src/components/declutter/DeclutterOfferPanel.tsx");
    expect(panel).toContain('if (refusedForItemState(err)) void qc.invalidateQueries({ queryKey: ["declutter", "item", item.id] });');
    expect(panel.match(/onError: \(err\) => \{ rereadIfItemChanged\(err\);/g)?.length).toBe(2);
  });
});

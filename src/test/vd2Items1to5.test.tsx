/**
 * Vinted vs Declutter part 2, items 1-5 (owner 12-12 ~12:15 AM "Build all 17"; ranked list
 * ~/.lh-shots/vinted-vs-declutter-1211-ranked-2.md). One describe per item.
 *
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx |           <ConditionMeanings />\n |
 * @mutate src/components/declutter/SellSummaryCard.tsx |           <ConditionMeanings />{ |           {
 * @mutate src/components/declutter/ConditionMeanings.tsx | {t(`vd2.condWhat.${n}` as MsgKey)} | {""}
 * @mutate src/components/declutter/DeclutterWatching.tsx |   return status === "sold" \|\| status === "completed" \|\| status === "sold_elsewhere" ? "sold" : "ended"; |   return "ended";
 * @mutate src/components/declutter/DeclutterWatching.tsx |                 {end && (\n                  <Link to={seeSimilarHref(item.category)} |                 {false && (\n                  <Link to={seeSimilarHref(item.category)}
 * @mutate src/lib/declutter/money.ts | export const OFFERS_PER_ITEM_PER_DAY = 3; | export const OFFERS_PER_ITEM_PER_DAY = 5;
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | {t("vd2.offer.dailyLimit", { n: OFFERS_PER_ITEM_PER_DAY })} | {t("offer.help")}
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx |             <OrderTalkSafetyNote userId={me} />\n |
 * @mutate src/components/declutter/OrderTalkSafetyNote.tsx |       window.localStorage.setItem(key, "1"); |       void key;
 * @mutate src/components/declutter/DeclutterMemberIntro.tsx | <Link to={DECLUTTER_HOW_IT_WORKS_PATH} | <Link to="/help#faq-declutter"
 * @mutate src/pages/declutter/DeclutterHowItWorks.tsx | { pct: DECLUTTER_BUYER_FEE_PERCENT, cents: DECLUTTER_BUYER_FEE_FIXED_CENTS } | { pct: 10, cents: DECLUTTER_BUYER_FEE_FIXED_CENTS }
 * @mutate src/App.tsx |       <Route path="/declutter/how-it-works" |       <Route path="/declutter/how-it-works-old"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { enDeclVd2 } from "@/lib/i18n/enDeclVd2";
import { esItemPage } from "@/lib/i18n/esItemPage";
import { esDeclVd2 } from "@/lib/i18n/esDeclVd2";
import { es } from "@/lib/i18n/es";
import { en } from "@/lib/i18n/en";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";

const api = vi.hoisted(() => ({
  fetchWatching: vi.fn(async () => ["i-live", "i-sold", "i-gone"]),
  fetchWatchedItems: vi.fn(async () => [
    { id: "i-live", title: "Lamp", status: "live", current_price_cents: 1000, category: "home_decor" },
    { id: "i-sold", title: "Rocking chair", status: "sold", current_price_cents: 4000, category: "furniture" },
  ]),
  fetchMyCart: vi.fn(async () => []),
  fetchPhotos: vi.fn(async () => [{ id: "p1", item_id: "i-sold", storage_path: "u/chair.jpg", position: 0 }]),
  // land/ftud-1211's gone-rows read (declutter_my_watch_gone): none here, so the plain "no longer listed" line shows.
  fetchWatchGone: vi.fn(async () => []),
}));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u-1" }, loading: false }) }));

const read = (p: string) => blankComments(readFileSync(p, "utf8"));

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

const VD2_KEYS = Object.keys(enDeclVd2) as (keyof typeof enDeclVd2)[];

describe("VD2 words: English and Spanish together, plain", () => {
  it("every key is in both languages, Spanish is not English, no em dashes", () => {
    expect(VD2_KEYS.length).toBeGreaterThan(20);
    for (const k of VD2_KEYS) {
      expect((en as Record<string, string>)[k], k).toBe(enDeclVd2[k]);
      expect((es as Record<string, string>)[k], k).toBe(esDeclVd2[k]);
      expect(esDeclVd2[k], `${k} still English`).not.toBe(enDeclVd2[k]);
      expect(enDeclVd2[k] + esDeclVd2[k], k).not.toMatch(/—/);
      expect([...esDeclVd2[k].matchAll(/\{\w+\}/g)].map((m) => m[0]).sort(), k).toEqual([...enDeclVd2[k].matchAll(/\{\w+\}/g)].map((m) => m[0]).sort());
    }
  });
});

describe("item 1: what each condition means", () => {
  it("ConditionMeanings shows one line per condition, name then meaning", async () => {
    const { ConditionMeanings } = await import("@/components/declutter/ConditionMeanings");
    render(<ConditionMeanings />);
    const rows = document.querySelectorAll("[data-condition-meaning]");
    expect(rows.length).toBe(5);
    for (const n of [5, 4, 3, 2, 1]) {
      const row = document.querySelector(`[data-condition-meaning="${n}"]`);
      expect(row?.textContent).toBe(`${(en as Record<string, string>)[`decl.cond.${n}`]}: ${(enDeclVd2 as Record<string, string>)[`vd2.condWhat.${n}`]}`);
    }
  });

  it("the Filters sheet, the sell form and Edit listing draw it under their condition chips", () => {
    for (const f of [
      "src/components/declutter/DeclutterFilterPanel.tsx",
      "src/components/declutter/SellSummaryCard.tsx",
      "src/components/declutter/DeclutterEditListing.tsx",
    ]) {
      const src = read(f);
      const chips = src.search(/decl\.cond\.\$\{n\}/);
      const meanings = src.indexOf("<ConditionMeanings />");
      expect(chips, f).toBeGreaterThan(0);
      expect(meanings, `${f} has no <ConditionMeanings />`).toBeGreaterThan(chips);
      // Right under the chips: nothing but the chip markup's close in between.
      expect(meanings - chips, f).toBeLessThan(700);
    }
  });
});

describe("item 2: saved items that sold keep their row", () => {
  beforeEach(() => vi.clearAllMocks());

  it("savedEndKind and seeSimilarHref", async () => {
    const { savedEndKind, seeSimilarHref } = await import("@/components/declutter/DeclutterWatching");
    expect(savedEndKind("live")).toBeNull();
    expect(savedEndKind("reserved")).toBeNull();
    for (const s of ["sold", "completed", "sold_elsewhere"]) expect(savedEndKind(s), s).toBe("sold");
    for (const s of ["ended", "withdrawn", "removed", "paused"]) expect(savedEndKind(s), s).toBe("ended");
    expect(seeSimilarHref("furniture")).toBe("/declutter?cat=furniture");
    expect(seeSimilarHref(null)).toBe("/declutter");
  });

  it("a sold heart shows its photo, a Sold band and See similar; the live one has none", async () => {
    const { WatchingList } = await import("@/components/declutter/DeclutterWatching");
    wrap(<WatchingList />);
    const sold = (await screen.findByText("Rocking chair")).closest("li") as HTMLElement;
    expect(sold.getAttribute("data-watching-end")).toBe("sold");
    expect(within(sold).getByText("Sold").getAttribute("data-watching-band")).toBe("sold");
    expect(sold.querySelector("img, [data-listing-thumb], span")).not.toBeNull();
    const similar = within(sold).getByRole("link", { name: "See items like Rocking chair" });
    expect(similar.getAttribute("href")).toBe("/declutter?cat=furniture");
    const live = screen.getByText("Lamp").closest("li") as HTMLElement;
    expect(live.querySelector("[data-watching-band]")).toBeNull();
    expect(live.querySelector("[data-watching-similar]")).toBeNull();
    // The heart we can no longer read still gets a way on.
    expect(document.querySelector("[data-watching-gone-similar]")?.getAttribute("href")).toBe("/declutter");
  });
});

describe("item 3: the offer sheet says the daily limit up front", () => {
  it("OFFERS_PER_ITEM_PER_DAY is the server's B27 number in the live declutter_make_offer", async () => {
    const { OFFERS_PER_ITEM_PER_DAY } = await import("@/lib/declutter/money");
    const sql = blankSqlComments(effectiveDefs("supabase/migrations").get("declutter_make_offer")?.stmt ?? "");
    expect(sql.length).toBeGreaterThan(1000);
    const m = sql.match(/interval '24 hours'\)\s*>=\s*(\d+)\s+THEN\s+RAISE EXCEPTION 'offer_rate_limited'/);
    expect(m, "B27 rule not found in declutter_make_offer").not.toBeNull();
    expect(OFFERS_PER_ITEM_PER_DAY).toBe(Number(m![1]));
  });

  it("the sheet shows the line from that constant, in both languages", () => {
    const src = read("src/components/declutter/DeclutterOfferPanel.tsx");
    expect(src).toContain('t("vd2.offer.dailyLimit", { n: OFFERS_PER_ITEM_PER_DAY })');
    expect((en as Record<string, string>)["vd2.offer.dailyLimit"].replace("{n}", "3")).toBe("You can make 3 offers a day on this item.");
    expect(esItemPage["vd2.offer.dailyLimit"]).toContain("{n}"); // in the item page's strings, off enDeclOffers (Q178)
  });
});

describe("item 4: the order chat's closable safety line", () => {
  beforeEach(() => localStorage.clear());

  it("shows above the box, closes, and stays closed for that member only", async () => {
    const { OrderTalkSafetyNote, orderTalkSafetyKey } = await import("@/components/declutter/OrderTalkSafetyNote");
    const v = render(<OrderTalkSafetyNote userId="u-1" />);
    expect(screen.getByText(enDeclVd2["vd2.ot.safety"])).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en["msg.dismissSafety"] }));
    expect(screen.queryByText(enDeclVd2["vd2.ot.safety"])).toBeNull();
    v.unmount();
    render(<OrderTalkSafetyNote userId="u-1" />);
    expect(screen.queryByText(enDeclVd2["vd2.ot.safety"])).toBeNull();
    expect(localStorage.getItem(orderTalkSafetyKey("u-1")!)).toBe("1");
    render(<OrderTalkSafetyNote userId="u-2" />);
    expect(screen.getByText(enDeclVd2["vd2.ot.safety"])).toBeInTheDocument();
  });

  it("the order chat renders it inside the composer, before the message box", () => {
    const src = read("src/components/declutter/DeclutterOrderTalk.tsx");
    const form = src.indexOf("data-order-talk-composer");
    const note = src.indexOf("<OrderTalkSafetyNote userId={me} />");
    const box = src.indexOf("<Textarea id={`order-talk-");
    expect(form).toBeGreaterThan(0);
    expect(note).toBeGreaterThan(form);
    expect(box).toBeGreaterThan(note);
  });
});

describe("item 5: the How Declutter works page", () => {
  it("fees match the live rule: seller $0, buyer 5% + 70 cents", async () => {
    const { DECLUTTER_BUYER_FEE_PERCENT, DECLUTTER_BUYER_FEE_FIXED_CENTS } = await import("@/lib/declutter/money");
    expect(DECLUTTER_BUYER_FEE_PERCENT).toBe(5);
    expect(DECLUTTER_BUYER_FEE_FIXED_CENTS).toBe(70);
    // SELL-11 (12-26): the protection line named a "Report a problem" button the order card does not have after the
    // handover. It quotes the card's own button ("Something wrong?"), in both languages, and the payout rule in full.
    // @mutate src/lib/i18n/enDeclVd2.ts | Something wrong? | Report a problem
    // @mutate src/lib/i18n/esDeclVd2.ts | ¿Algo no está bien? | Reportar un problema
    expect(enDeclVd2["vd2.hiw.protect3"]).toContain(`"${enDeclBuy["dbuy.order.somethingWrong"]}"`);
    expect(esDeclVd2["vd2.hiw.protect3"]).toContain(`"${esDeclPanels["dbuy.order.somethingWrong"]}"`);
    expect(enDeclVd2["vd2.hiw.step3"]).toBe("You’re paid about a day after the buyer says they got it, or two days after the handover if they don’t answer.");
    expect(enDeclVd2["vd2.hiw.sellerFee"]).toMatch(/^No seller fees\. The seller pays \$0/);
    const src = read("src/pages/declutter/DeclutterHowItWorks.tsx");
    expect(src).toContain('t("vd2.hiw.buyerFee", { pct: DECLUTTER_BUYER_FEE_PERCENT, cents: DECLUTTER_BUYER_FEE_FIXED_CENTS })');
    // List, hand over, get paid; then buyer protection.
    for (const k of ["vd2.hiw.step1Title", "vd2.hiw.step2Title", "vd2.hiw.step3Title", "vd2.hiw.sellerFee", "vd2.hiw.protectTitle"]) expect(src, k).toContain(`"${k}"`);
    expect(src.indexOf('"vd2.hiw.step3Title"')).toBeLessThan(src.indexOf('"vd2.hiw.protectTitle"'));
    // The head served before JavaScript (publicPageMeta.mjs) says the same fee.
    const { PUBLIC_PAGE_META } = await import("@/lib/publicPageMeta.mjs");
    expect(PUBLIC_PAGE_META["/declutter/how-it-works"].description).toContain(`No seller fees. The buyer pays ${DECLUTTER_BUYER_FEE_PERCENT}% plus ${DECLUTTER_BUYER_FEE_FIXED_CENTS} cents per checkout`);
  });

  it("Browse's How it works link opens it, and the app has the route", async () => {
    const { DeclutterMemberIntro, MEMBER_INTRO_SEEN_KEY } = await import("@/components/declutter/DeclutterMemberIntro");
    localStorage.removeItem(MEMBER_INTRO_SEEN_KEY);
    wrap(<DeclutterMemberIntro />);
    expect(screen.getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("/declutter/how-it-works");
    const app = read("src/App.tsx");
    expect(app).toMatch(/<Route path="\/declutter\/how-it-works" element=\{[^\n]*<DeclutterHowItWorks \/>/);
  });
});

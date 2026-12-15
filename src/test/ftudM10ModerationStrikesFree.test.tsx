/**
 * FTUD-168..175, 179, 181, 182 (Declutter first-time-user audit 12-11): moderation, strikes and free giveaways.
 *  - 168: each strike reason names its item.
 *  - 169: a held listing (pending_review) says why and how long, and offers Take it down.
 *  - 170: the "may not be allowed" line is short, says nothing is deleted, and shows the photo check's own reason.
 *  - 171: "What you can't sell" is always on the first Sell screen.
 *  - 172: a seller whose listings are hidden is told, and that paid sales still need handing over.
 *  - 173: "Declutter strike" vs "delivery strike", with one line saying they're separate counts.
 *  - 175: the owed card says what happens with no more sales, and has "Question this?".
 *  - 179: the free-miss rule is right (one new time, then 30 days).
 *  - 181: the giver's row says "pick by ... or the first ask ends".
 *  - 182: notification settings no longer promise the retired "still available?" checks.
 * The SQL half (180, 183, 184) is proved in src/test/pglite/ftudFreeNotices.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterTabHeads.tsx | {r.item_title ? <> {t("dsl.strike.item", { title: r.item_title })}</> : null} |
 * @mutate src/components/declutter/DeclutterTabHeads.tsx |   if (hidden.data !== true) return null; |   return null;
 * @mutate src/components/money/FeesOwedLine.tsx | ? <Link to="/support" className="font-semibold underline underline-offset-2" data-fees-owed-question=""> | ? <Link to="/support" className="hidden" data-x="">
 * @mutate src/lib/declutter/bunch.ts | flagReason: it.flagged !== false ? it.flagReason ?? null : null, | flagReason: null,
 * @mutate src/components/declutter/DeclutterSellChooser.tsx |  data-sell-not-allowed=""> |  data-x="">
 * @mutate src/components/declutter/DeclutterItemView.tsx |                   <div className="mt-2"><HeldTakeDownButton itemId={it.id} /></div> |
 */
import { readFileSync } from "node:fs";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const state = vi.hoisted(() => ({
  n: 1,
  hidden: false,
  reasons: [{ reason: "missed_checkout", expires_at: "2027-11-02T12:00:00Z", item_title: "Oak dresser" as string | null }],
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyActiveStrikes: async () => state.n,
  fetchMyActiveStrikeReasons: async () => state.reasons,
}));
vi.mock("@/lib/declutter/strikes", async (orig) => ({
  ...(await orig<object>()),
  fetchMyListingsHidden: async () => state.hidden,
}));
vi.mock("@/components/money/payoutProblems", async (orig) => ({
  ...(await orig<object>()),
  useFeesOwed: () => ({ data: [{ id: "d1", kind: "seller", cents: 87 }] }),
}));
vi.mock("@/components/money/feeDebtNames", async (orig) => ({
  ...(await orig<object>()),
  useFeeDebtNames: () => ({ data: { d1: { items: "Oak dresser", kind: "refund" } } }),
}));

import { SellerHiddenNotice, StrikeReasons } from "@/components/declutter/DeclutterTabHeads";
import { FeesOwedLine } from "@/components/money/FeesOwedLine";
import { itemsFromAnswer } from "@/lib/declutter/bunch";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
// The batch moved the Sell tab words (strikes, sales waiting, free rows) to enDeclSellTabs.
import { enDeclSellTabs } from "@/lib/i18n/enDeclSellTabs";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enFree } from "@/lib/i18n/enFree";
import { esFree } from "@/lib/i18n/esFree";
import { enFreeAsk } from "@/lib/i18n/enFreeAsk";
import { enAiDraft } from "@/lib/i18n/enAiDraft";
import { esAiDraft } from "@/lib/i18n/esAiDraft";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const show = (ui: React.ReactNode) =>
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);
const en = (d: object) => d as Record<string, string>;

beforeEach(() => {
  state.n = 1;
  state.hidden = false;
  state.reasons = [{ reason: "missed_checkout", expires_at: "2027-11-02T12:00:00Z", item_title: "Oak dresser" }];
});

describe("FTUD-168: strike reasons name the item", () => {
  it("shows the item's title after the reason", async () => {
    show(<StrikeReasons userId="u1" />);
    expect(await screen.findByText(/Item: Oak dresser\./)).toBeInTheDocument();
  });
  it("says nothing extra when the item can't be read", async () => {
    state.reasons = [{ reason: "missed_checkout", expires_at: "2027-11-02T12:00:00Z", item_title: null }];
    const { container } = show(<StrikeReasons userId="u1" />);
    await waitFor(() => expect(container.querySelector("[data-strike-reasons]")).not.toBeNull());
    expect(container.textContent).not.toMatch(/Item:/);
  });
  it("the read embeds the item title", () => {
    expect(src("src/lib/declutter/strikes.ts")).toContain('.select("id, reason, expires_at, appealed_at, appeal_decision, item:declutter_items(title)")' /* + DEC-492's appeal state */);
  });
});

describe("FTUD-172: hidden sellers are told", () => {
  it("paused (not by strikes): says so, offers Contact us, and that paid sales still need handing over", async () => {
    state.hidden = true;
    show(<SellerHiddenNotice userId="u1" />);
    expect(await screen.findByText("Your listings are paused, so buyers can't see them.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Contact us to find out why." }).getAttribute("href")).toBe("/support");
    expect(screen.getByText(/Sales already paid for still need handing over\./)).toBeInTheDocument();
  });
  it("at 3 strikes it points at the strike notice's date instead of Contact us", async () => {
    state.hidden = true;
    state.n = 3;
    show(<SellerHiddenNotice userId="u1" />);
    expect(await screen.findByText("Your listings are hidden from buyers until Declutter opens again for you.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Contact us/ })).toBeNull();
  });
  it("nothing when no listing is hidden", async () => {
    const { container } = show(<SellerHiddenNotice userId="u1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-seller-hidden]")).toBeNull();
  });
  it("is on Selling, Sell and the paused Sell page", () => {
    expect([src("src/components/declutter/DeclutterHomeView.tsx"), src("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n")).toContain('{view === "selling" && <SellerHiddenNotice userId={user.id} />}');
    expect(src("src/components/declutter/DeclutterSellChooser.tsx")).toContain("<SellerHiddenNotice userId={user.id} />");
    expect(src("src/components/declutter/SellStrikesGate.tsx")).toContain("<SellerHiddenNotice userId={userId} />");
  });
});

describe("FTUD-175: the owed card", () => {
  it("names the sale, says what happens with no more sales, and has Question this?", async () => {
    show(<FeesOwedLine />);
    expect(await screen.findByText("You owe Louisiana Helpr")).toBeInTheDocument();
    expect(screen.getByText(/From the refund on Oak dresser/)).toBeInTheDocument();
    expect(screen.getByText(/If you don't sell again, it stays on your account/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Question this?" }).getAttribute("href")).toBe("/support");
    expect(esMoneyPages["mny.x.owedQuestion"]).toBeTruthy();
    expect(esMoneyPages["mny.x.owedNoSale"]).toBeTruthy();
    expect(enMoneyPages["mny.x.owedNoSale"]).not.toMatch(/—/);
  });
});

describe("FTUD-170: the flag names its reason", () => {
  it("a bunch item keeps the photo check's reason only when flagged", () => {
    const f = (flagged: boolean) => itemsFromAnswer({ items: [{ photos: [0], title: "Pen", description: "", category: "other", deliverySize: "small", conditionStars: 3, flagged, flagReason: "Looks like a vape pen" }], leftover: [] },
      [{ key: "p0", file: new File(["x"], "a.jpg") }]);
    expect(f(true)[0].flagReason).toBe("Looks like a vape pen");
    expect(f(false)[0].flagReason ?? null).toBeNull();
  });
  it("the line is short and says nothing is deleted, in both languages; the reason is shown", () => {
    expect(en(enAiDraft)["aid.flagged"]).toContain("Nothing is deleted.");
    expect(en(enAiDraft)["aid.flagged"]).not.toMatch(/take it down/);
    expect(en(esAiDraft)["aid.flagged"]).toContain("No se borra nada.");
    expect(en(enAiDraft)["aid.flagWhy"]).toContain("{reason}");
    expect(src("src/components/declutter/SellAiDraft.tsx")).toContain('t("aid.flagWhy", { reason: d.flagReason })');
    expect(src("src/components/declutter/DeclutterBunchCard.tsx")).toContain('t("lp.bc.flagWhy", { reason: item.flagReason })');
    expect(src("supabase/functions/declutter-ai-draft/index.ts")).toContain("flagReason: draft.flagged ? draft.flagReason : null");
  });
});

describe("FTUD-169 / 171: held listings and the not-allowed link", () => {
  it("a held listing says why and how long, and can be taken down", () => {
    const view = [src("src/components/declutter/DeclutterItemView.tsx"), src("src/components/declutter/declutterItemLazy.tsx"), src("src/components/declutter/useItemSellerReads.ts")].join("\n");
    expect(view).toContain('item.data?.status === "pending_review"),');
    expect(view).toContain('t(review.data.ai_flagged ? "decl.held.flagged" : "decl.held.unfinished")');
    expect(view).toContain("<HeldTakeDownButton itemId={it.id} />");
    for (const d of [en(enDeclutter), en(esDeclutter)]) for (const k of ["decl.held.flagged", "decl.held.unfinished", "decl.held.change", "decl.held.takeDown"]) expect(d[k], k).toBeTruthy();
    expect(en(enDeclutter)["decl.held.flagged"]).toContain("usually within a day");
  });
  it("'What you can't sell' is on the first Sell screen", () => {
    expect(src("src/components/declutter/DeclutterSellChooser.tsx")).toContain('<Link to={NOT_ALLOWED_HELP_PATH} className="font-semibold text-foreground underline underline-offset-2" data-sell-not-allowed="">{t("dsc.notAllowed")}</Link>');
    expect(en(esDeclSell)["dsc.notAllowed"]).toBe("Lo que no puede vender");
  });
});

describe("FTUD-173: Declutter strike vs delivery strike", () => {
  it("names each kind and says they're separate counts", () => {
    expect(en(enDeclSellTabs)["dsl.sw.strikesNow"]).toBe("You have {n} of 3 Declutter strikes.");
    expect(en(enDeclSellTabs)["dsl.strike.each"]).toContain("Delivery strikes are a separate count.");
    expect(en(esDeclSell)["dsl.strike.each"]).toContain("Las faltas de entrega se cuentan aparte.");
    expect(en(enDeclSell)["ddv.strikeLadder"]).toMatch(/^Delivery strikes are separate from Declutter strikes/);
  });
});

describe("FTUD-179 / 181 / 182: free copy", () => {
  it("179: miss once = one new time; miss again = 30 days", () => {
    for (const w of [en(enFree)["free.step4"], en(enFreeAsk)["fask.noteTail"], en(enFree)["free.rulesLine"]]) {
      expect(w).toMatch(/you get one new time\. Miss again and free asks pause for 30 days\./i);
    }
    expect(en(esFree)["free.step4"]).toContain("le damos una nueva hora");
  });
  it("181: the giver's row says pick by, or the first ask ends", () => {
    expect(en(enDeclSellTabs)["dsl.free.firstPickup"]).toBe("pick by {time} or the first ask ends");
    expect(en(enFree)["free.askEndsGiver"]).toMatch(/^Pick by then or the first ask ends\./);
  });
  it("182: no retired 'still available?' promise in settings", () => {
    expect(en(enNotifPrefs)["np.d.declutter_listings"]).not.toMatch(/still available/i);
    expect(en(esNotifPrefs)["np.d.declutter_listings"]).not.toMatch(/sigue disponible/i);
    expect(src("src/components/notificationPreferences/constants.tsx")).not.toMatch(/still available\?/);
  });
});

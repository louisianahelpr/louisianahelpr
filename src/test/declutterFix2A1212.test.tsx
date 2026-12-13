/**
 * Declutter fix round 2, lane dfix2-a-1212 (packets R1-R4). One guard per finding, named with its id.
 *
 * @mutate src/lib/i18n/enSellForm.ts | "sf.showItOff": "Photos", | "sf.showItOff": "Show it off",
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx | title={t("sf.ph.makeCover")} className="absolute top-0 left-0 [&_svg]:size-4"> | title={t("sf.ph.makeCover")} className="w-full">{t("sf.ph.makeCover")}
 * @mutate src/lib/declutter/errors.ts |   offer_not_open: "This offer closed. If someone else is paying for the item now, it opens again if they don't pay.", |   offer_not_open: "This offer is already closed.",
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | {o.my_side === "seller" && <p className="text-ds-12 text-muted-foreground tabular-nums" data-offer-they-pay=""> | {false && <p className="text-ds-12 text-muted-foreground tabular-nums" data-offer-they-pay="">
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | const noShow = booking?.slot_start && !problem && !tookBack | const noShow = booking?.slot_start && !problem
 * @mutate src/components/declutter/useOrderProblemRow.ts |   const tookBack = !problem && row?.status === "withdrawn" && row.reporter_side === side; |   const tookBack = !problem && row?.status === "withdrawn";
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   const canReport = v.can_report && !tookBack; |   const canReport = v.can_report;
 * @mutate src/lib/declutter/conditionLabels.ts |   return /\b(used\|worn\| |   return /\b(xused\|worn\|
 * @mutate src/components/declutter/SellSummaryCard.tsx | {conditionKnown && form.conditionStars === 5 && titleSaysWorn(form.title) && | {false && titleSaysWorn(form.title) &&
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "./helpers/blankNonCode";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enOfferCards } from "@/lib/i18n/enOfferCards";
import { esOfferCards } from "@/lib/i18n/esOfferCards";
import { enSellSummary } from "@/lib/i18n/enSellSummary";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { titleSaysWorn } from "@/lib/declutter/conditionLabels";
import { SellPhotos } from "@/components/declutter/DeclutterSellPhotos";
import { useOrderProblemRow } from "@/components/declutter/useOrderProblemRow";

const row = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/declutter/handover", async (orig) => ({ ...(await orig<object>()), fetchOrderProblem: async () => row.current }));

const ROOT = resolve(__dirname, "..", "..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));
const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });

describe("R1 / R4 sell screen", () => {
  it("V-232: the photo step is headed Photos, not Show it off", () => {
    expect(enSellForm["sf.showItOff"]).toBe("Photos");
    expect(esSellForm["sf.showItOff"]).toBe("Fotos");
  });

  it("FTU-1258: Make cover is a star on the tile, not a button row under every photo", () => {
    let n = 0;
    URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
    URL.revokeObjectURL = vi.fn();
    const { container } = render(<SellPhotos uploaded={[]} held={[jpg("a.jpg"), jpg("b.jpg"), jpg("c.jpg")]} aiPanel={null} onFiles={() => {}} onRemoveUploaded={() => {}} onRemoveHeld={() => {}} uploading={0} onMakeCover={() => {}} />);
    const star = screen.getByRole("button", { name: "Make photo 2 the cover" });
    // On the photo itself (the same positioned box as the X), so no tile grows a row under it.
    expect(star.className).toContain("absolute");
    expect(star.parentElement!.className).toContain("relative");
    expect(star.textContent).toBe("");
    expect(container.textContent).not.toContain("Make cover");
  });

  it("FTU-1253 / V-233: the other ways out sit under Post, and More ways is a card row with what it covers", () => {
    const src = code("src/components/declutter/SellOneScreen.tsx");
    const post = src.indexOf('tr("sf.postIt")');
    const more = src.indexOf('data-sell-more-ways=""');
    const forMe = src.indexOf("<SellItForMeEntry />");
    const form = src.indexOf("<SellSummaryCard");
    expect(post).toBeGreaterThan(form);
    expect(more).toBeGreaterThan(post);
    expect(forMe).toBeGreaterThan(post);
    expect(src).toMatch(/<ListRowLink to=\{SELL_CHOOSER_PATH\} data-sell-more-ways=""/);
    expect(enSellForm["sf.moreWays"]).toBe("More ways to sell");
    expect(enSellForm["sf.moreWaysSub"]).toBe("Several things, moving out, or giving it away");
    expect(esSellForm["sf.moreWaysSub"]).toBeTruthy();
    expect(esSellForm["sf.moreWaysFreeSub"]).toBeTruthy();
  });

  it("V-206: a title that says used or broken with Like new picked gets a check line", () => {
    expect(titleSaysWorn("Cast Iron Exhaust Manifold, Used Engine Part")).toBe(true);
    expect(titleSaysWorn("Broken lamp")).toBe(true);
    expect(titleSaysWorn("Silla usada")).toBe(true);
    expect(titleSaysWorn("Blue lamp")).toBe(false);
    expect(titleSaysWorn("Refused-proof jar")).toBe(false);
    expect(code("src/components/declutter/SellSummaryCard.tsx")).toMatch(/\{conditionKnown && form\.conditionStars === 5 && titleSaysWorn\(form\.title\) && <p[^>]*data-sell-cond-clash=""[^>]*>\{t\("sell\.condClash"\)\}/);
    expect(enSellSummary["sell.condClash"]).not.toMatch(/—/);
  });
});

describe("R3 offers and problems", () => {
  it("DEC-114: a closed offer says why, and that it can open again", () => {
    expect(DECLUTTER_ERROR_COPY.offer_not_open).toBe("This offer closed. If someone else is paying for the item now, it opens again if they don't pay.");
  });

  it("DEC-106: the seller's offer card says what the buyer would pay with the fee", () => {
    expect(enOfferCards["dof.theyPay"]).toBe("They'd pay {amount} with the fee");
    expect(esOfferCards["dof.theyPay"]).toContain("{amount}");
    expect(code("src/components/declutter/DeclutterOffersSection.tsx")).toMatch(/\{o\.my_side === "seller" && <p[^>]*data-offer-they-pay="">\{t\("dof\.theyPay", \{ amount: oneItemTotalDollars\(o\.amount_cents\) \}\)\}/);
  });

  it("DEC-259: after taking back their report, a member is not offered Report, They didn't show or Ask us", () => {
    const card = code("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(card).toContain("const { otherSideAdded, tookBack } = useOrderProblemRow(order.orderId, order.side, problem);");
    expect(code("src/components/declutter/useOrderProblemRow.ts")).toContain('const tookBack = !problem && row?.status === "withdrawn" && row.reporter_side === side;');
    expect(card).toContain("const noShow = booking?.slot_start && !problem && !tookBack");
    expect(card).toContain("const report = !problem && !tookBack ? <ProblemForm");
    expect(card).toContain("problemOpen={!!problem} tookBack={tookBack} />");
    const refund = code("src/components/declutter/DeclutterRefundRequest.tsx");
    expect(refund).toContain("const canReport = v.can_report && !tookBack;");
    expect(refund).not.toMatch(/\{v\.can_report &&/);
  });

  it("DEC-259: the problem row says took back only for the member who took it back", async () => {
    const wrap = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient() }, children);
    row.current = { id: "p1", reporter_side: "buyer", status: "withdrawn" };
    const buyer = renderHook(() => useOrderProblemRow("o1", "buyer", null), { wrapper: wrap });
    await waitFor(() => expect(buyer.result.current.tookBack).toBe(true));
    const seller = renderHook(() => useOrderProblemRow("o1", "seller", null), { wrapper: wrap });
    await new Promise((r) => setTimeout(r, 20));
    expect(seller.result.current.tookBack).toBe(false);
    row.current = { id: "p1", reporter_side: "buyer", status: "decided" };
    const decided = renderHook(() => useOrderProblemRow("o2", "buyer", null), { wrapper: wrap });
    await new Promise((r) => setTimeout(r, 20));
    expect(decided.result.current.tookBack).toBe(false);
  });
});

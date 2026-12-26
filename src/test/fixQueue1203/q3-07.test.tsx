/**
 * Fix queue 12-03, packet Q3-07 (Declutter sell screen and selling settings).
 *
 * The sell screen is the real SellOneScreen + SellSummaryCard over a stubbed flow state (useSellFlowState), so the AI's
 * state and the "answered" flags can be set per test. The settings fields are the real ListingChoiceFields.
 *
 * @mutate src/components/declutter/SellOneScreen.tsx |       if (!aiDone) return;\n      setCheckWritten(true); |       postNow.current();\n      if (!aiDone) return;\n      setCheckWritten(true);
 * @mutate src/components/declutter/SellOneScreen.tsx |   if (!writing && !s.categoryKnown) unanswered.push | if (false) unanswered.push
 * @mutate src/components/declutter/SellOneScreen.tsx |   if (!writing && !s.conditionKnown) unanswered.push | if (false) unanswered.push
 * @mutate src/components/declutter/SellSummaryCard.tsx | empty={!categoryKnown} | empty={false}
 * @mutate src/components/declutter/SellSummaryCard.tsx | empty={!conditionKnown}> | empty={false}>
 * @mutate src/components/declutter/SellSummaryCard.tsx |             {!form.free && <SellHowPaid />} |
 * @mutate src/components/declutter/SellSummaryCard.tsx | title={t("sell.detailsOptional")} | title={t("sell.details")}
 * @mutate src/components/declutter/DeclutterListingDefaults.tsx |           <p className="text-ds-13 text-muted-foreground" data-drop-example=""> |           <p hidden className="text-ds-13 text-muted-foreground" data-drop-example="">
 * @mutate src/lib/declutter/api.ts |   offerPushAfterAction("offered"); |   offerPushAfterAction();
 * @mutate src/lib/savedSearches.ts |   offerPushAfterAction(d.section === "declutter" ? "search" : undefined); |   offerPushAfterAction();
 * @mutate src/components/declutter/SellPorchPlaces.tsx | <p className="rounded-[14px] bg-muted px-3 py-2.5 text-ds-13 text-foreground" data-pickup-now=""> | <p className="rounded-[14px] border border-border bg-background px-3 py-2.5 text-ds-13 text-foreground" data-pickup-now="">
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { blankComments } from "../helpers/blankNonCode";

const st = vi.hoisted(() => ({
  ai: "idle" as "idle" | "busy" | "done" | "error",
  categoryKnown: true,
  conditionKnown: true,
  onPublish: null as null | ReturnType<typeof import("vitest").vi.fn>,
}));

vi.mock("@/components/declutter/useSellFlowState", () => ({
  useSellFlowState: () => ({
    user: { id: "seller-1" }, underAge: false, isGuest: false, item: null, itemId: null,
    photos: { data: [] }, held: [], setHeld: () => {}, uploading: 0, photoTotal: 1, photoCount: 1, failedHeld: 0,
    form: { title: "SEED oak rocking chair", description: "", category: "other", conditionStars: 3, deliverySize: "small", price: "20", floor: "", drops: false, dropPct: 5, free: false, areaLabel: "Lafayette", pickupAddress: "12 Oak St, Lafayette, LA" },
    set: () => {}, setForm: () => {}, priceCents: 2000, floorCents: null, hintAt: null,
    aiAsk: null, ai: { state: st.ai === "done" ? { status: "done", draft: null } : { status: st.ai }, run: () => {}, memory: { current: null } },
    savedWays: ["porch"], windows: [], autoFreeWanted: null, keepUpWanted: true, attested: true, setAttested: () => {}, tax: { attested: true, setAttested: () => {}, askBox: true, checking: false, confirm: async () => true },
    sizeKnown: true, sizePicked: false, setSizePicked: () => {},
    categoryKnown: st.categoryKnown, setCategoryKnown: () => {}, conditionKnown: st.conditionKnown, setConditionKnown: () => {},
    keptWork: { restored: false, nothingKept: false, note: null, finish: async () => {}, saveNow: async () => {} },
    freeChoice: null, answer: null, publishing: false, saving: false, postStep: null, postStage: null,
    onPublish: st.onPublish, onFiles: () => {}, onRemovePhoto: () => {}, makeCover: () => {}, reorderHeld: () => {}, coverUndo: null, undoCover: () => {},
  }),
}));
vi.mock("@/components/declutter/FirstSalePickup", () => ({
  useFirstSale: () => ({ settled: true, failed: false, needs: null, reload: () => {}, timesProblem: null, save: async () => {} }),
  FirstSalePickup: () => null, firstSaleProblem: () => "",
}));
vi.mock("@/components/declutter/DeclutterSellPhotos", () => ({ MAX_PHOTOS: 12, SellPhotos: () => null }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/components/declutter/SellItForMe", () => ({ SellItForMeEntry: () => null }));
vi.mock("@/components/declutter/SellAiDraft", () => ({ SellAiDraftPanel: () => null, AiPriceLine: () => null }));
vi.mock("@/components/declutter/SellTradesRow", () => ({ SellTradesRow: () => null }));
vi.mock("@/components/declutter/SellGuestSignup", () => ({ SellGuestSignup: () => null }));
vi.mock("@/components/declutter/SellingSettingsRows", () => ({ SellingSettingsRows: () => null, SellDropsLine: () => null, dropsValue: () => null, makeFreeValue: () => null, usePickupLines: () => [] }));
vi.mock("@/components/declutter/SellFormParts", async (orig) => ({ ...(await orig<object>()), SellTaxBox: () => null, SellOffersToggle: () => null, SellFreeNote: () => null }));
vi.mock("@/lib/declutter/bunchSaved", async (orig) => ({ ...(await orig<object>()), savedSellWork: async () => null }));

import { SellOneScreen } from "@/components/declutter/SellOneScreen";
import { ListingChoiceFields } from "@/components/declutter/DeclutterListingDefaults";
import { SELLER_DEFAULTS } from "@/lib/declutter/sellerDefaults";
import { pushAskWords } from "@/lib/pushAskWords";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enPushAsk } from "@/lib/i18n/enPushAsk";
import { esPushAsk } from "@/lib/i18n/esPushAsk";

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function screenTree() {
  return (
    <QueryClientProvider client={qc()}>
      <MemoryRouter initialEntries={["/declutter/sell"]}>
        <SellOneScreen />
      </MemoryRouter>
    </QueryClientProvider>
  );
}
const postButton = () => screen.getByRole("button", { name: "Post it" });
const row = (field: string) => document.querySelector(`[data-summary-row="${field}"]`) as HTMLElement;
const src = (p: string) => blankComments(readFileSync(p, "utf8"));

beforeEach(() => {
  st.ai = "idle";
  st.categoryKnown = true;
  st.conditionKnown = true;
  st.onPublish = vi.fn(async () => {});
});

describe("Q3-07 sell screen", () => {
  it("FTU-0838: Post tapped while the AI writes never posts by itself; the seller checks it and taps Post it again", async () => {
    st.ai = "busy";
    const view = render(screenTree());
    await act(async () => { fireEvent.click(postButton()); });
    expect(screen.getByText(enSellForm["sf.stillWriting"])).toBeTruthy();
    expect(enSellForm["sf.stillWriting"]).not.toMatch(/posts when/i);
    st.ai = "done";
    view.rerender(screenTree());
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    expect(st.onPublish).not.toHaveBeenCalled();
    expect(document.querySelector("[data-check-written]")?.textContent).toBe(enSellForm["sf.checkWritten"]);
    expect(postButton()).not.toBeDisabled();
    await act(async () => { fireEvent.click(postButton()); });
    expect(st.onPublish).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-check-written]")).toBeNull();
  });

  it("FTU-0839 V-230: category and condition start empty ('Add ...') and block Post in their rows until answered", async () => {
    st.categoryKnown = false;
    st.conditionKnown = false;
    render(screenTree());
    expect(within(row("category")).getByText("Add a category")).toBeTruthy();
    expect(within(row("condition")).getByText("Add a condition")).toBeTruthy();
    expect(within(row("category")).queryByText("Other")).toBeNull();
    await act(async () => { fireEvent.click(postButton()); });
    expect(st.onPublish).not.toHaveBeenCalled();
    expect(row("category").querySelector('[data-problem-at="category"]')?.textContent).toBe("Pick a category.");
    expect(row("condition").querySelector('[data-problem-at="condition"]')?.textContent).toBe("Pick the condition, so buyers know what to expect.");
  });

  it("FTU-0839: answered by the AI or the seller, the rows show the values and Post goes through", async () => {
    render(screenTree());
    expect(within(row("category")).getByText("Other")).toBeTruthy();
    expect(within(row("condition")).queryByText("Add a condition")).toBeNull();
    await act(async () => { fireEvent.click(postButton()); });
    expect(st.onPublish).toHaveBeenCalledTimes(1);
  });

  it("FTU-0839: the flags are kept with the listing on the device and set by the AI's answer and the seller's pick", () => {
    const flow = src("src/components/declutter/useSellFlowState.ts");
    expect(flow).toMatch(/setCategoryKnown\(true\);\s*setConditionKnown\(true\);/);
    expect(flow).toContain("setCategoryKnown(back.categoryKnown ??");
    const card = src("src/components/declutter/SellSummaryCard.tsx");
    expect(card).toContain("setCategoryKnown(true)");
    expect(card).toContain("setConditionKnown(true)");
    expect(src("src/components/declutter/useSellSaved.ts")).toContain("categoryKnown: saved.categoryKnown");
  });

  it("V-230: Details says it is optional (English and Spanish)", () => {
    render(screenTree());
    expect(within(row("description")).getByText("Details (optional)")).toBeTruthy();
    expect(esDeclPanels["sell.detailsOptional"]).toBe("Detalles (opcional)");
  });

  it("FTU-0845 FTU-1241 V-226: the price row says listing is free, the seller keeps the price, and how the money comes", () => {
    render(screenTree());
    const line = row("price").querySelector("[data-sell-how-paid]");
    expect(line?.textContent).toBe(enSellForm["sf.howPaid"]);
    expect(enSellForm["sf.howPaid"]).toMatch(/^Free to list/);
    expect(enSellForm["sf.howPaid"]).toMatch(/If your bank isn't set up yet, we ask for it after your first sale[.:]/);
    // Returning sellers with a bank see this too, so it never says everyone still has to add one.
    expect(enSellForm["sf.howPaid"]).not.toMatch(/You add your bank/);
    expect(enSellForm["sf.howPaid"]).toMatch(/We send your money 24 hours after the buyer taps I got it, or about 48 hours after the handover if they don't\.$/); // SELL-03 (12-26): both ways it really goes out
    expect(esSellForm["sf.howPaid"]).toMatch(/24 horas después de que el comprador toque Lo recibí, o unas 48 horas después de la entrega si no lo toca\.$/);
    expect(esSellForm["sf.howPaid"]).toMatch(/Si todavía no agregó su banco, se lo pedimos después de su primera venta[.:]/);
    expect(esSellForm["sf.howPaid"]).not.toMatch(/Usted agrega su banco/);
    // F328: no fee named on the sell form.
    expect(enSellForm["sf.howPaid"]).not.toMatch(/fee|%/i);
    expect(esSellForm["sf.howPaid"]).toMatch(/^Publicar es gratis/);
  });

  it("V-231: Sell it for me says who comes and who sets the pay, with a camera icon", () => {
    expect(enSellForm["sf.sifm.sub"]).toBe("A local Helpr comes over and helps take the photos and write the listings. You set what you pay them.");
    expect(esSellForm["sf.sifm.sub"]).toMatch(/^Un Helpr local viene/);
    const entry = src("src/components/declutter/SellItForMe.tsx");
    expect(entry).toContain("<Camera ");
    expect(entry).not.toContain("<HandHelping ");
  });
});

describe("Q3-07 selling settings", () => {
  it("V-248: the lowest-price label says what it is a part of, and a dollar example follows the choices", () => {
    const tree = (dropPct: number, floorPct: number) => <ListingChoiceFields draft={{ ...SELLER_DEFAULTS, drops: true, dropPct, floorPct }} change={() => {}} />;
    const view = render(tree(5, 50));
    expect(screen.getByText("Lowest price (part of your asking price)")).toBeTruthy();
    expect(document.querySelector("[data-drop-example]")?.textContent).toBe("Example: a $20 item goes to $19 the first evening and never goes below $10.");
    view.rerender(tree(20, 75));
    expect(document.querySelector("[data-drop-example]")?.textContent).toBe("Example: a $20 item goes to $16 the first evening and never goes below $15.");
    expect(esListingParts["lp.ld.dropExample"]).toContain("{first}");
  });

  it("V-243 V-245 V-246: plain pickup note, bundle discount says it differs from the defaults, delivery says where its price is set", () => {
    expect(enListingParts["lp.pp.nowEach"]).toBe("Right now, buyers pick up at the address on each listing, {hours}.");
    expect(enListingParts["lp.pp.addToChange"]).toBe("Add a pickup address to set other days or hours.");
    expect(esListingParts["lp.pp.nowEach"]).toMatch(/^Por ahora/);
    const places = src("src/components/declutter/SellPorchPlaces.tsx");
    const note = places.match(/<p className="([^"]*)" data-pickup-now="">/)?.[1] ?? "";
    expect(note).toContain("bg-muted");
    expect(note).not.toMatch(/\bborder\b/);
    expect(enDeclutter["decl.bundle.applies"]).toMatch(/even ones already up/);
    expect(esDeclutter["decl.bundle.applies"]).toMatch(/ya están a la venta/);
    expect(enListingParts["lp.deliverOnSettings"]).toBe("You bring it to the buyer at a time they pick. You set your delivery price when you turn this on.");
    expect(esListingParts["lp.deliverOnSettings"]).toMatch(/cuando active esto/);
  });

  it("FTU-1161: the booking rule says what a strike does, and the seller's no-show line names the strike", () => {
    expect(enDeclBuy["dbk.remind"]).toMatch(/3 Declutter strikes pause Declutter for you, and each one goes away after a year\./);
    // The money half: the existing rule (dhs.ns.secondPaid), told before the buyer books. No fee is named.
    expect(enDeclBuy["dbk.remind"]).toMatch(/Miss that too and the sale is cancelled: you get the item price back and a Declutter strike\./);
    expect(enDeclBuy["dbk.remind"]).not.toMatch(/\$|fee/i);
    expect(esDeclPanels["dbk.remind"]).toMatch(/se cancela la venta: recibe de vuelta el precio del artículo y una falta de Declutter\./);
    expect(enDeclBuy["dhs.ns.againstSeller"]).toBe("If the seller missed it, the strike goes to them, not you.");
    expect(esDeclPanels["dbk.remind"]).toMatch(/Con 3 faltas se pausa Declutter/);
  });
});

describe("Q3-07 notifications ask", () => {
  it("FTU-1573: Declutter buyer actions raise the ask with their own words, never the jobs ones", () => {
    for (const c of ["asked", "offered", "bought", "freeAsk", "wanted", "search"]) {
      const w = pushAskWords(c);
      expect(w, c).not.toBeNull();
      expect(w!.title + w!.body, c).not.toMatch(/\bjobs?\b/i);
      expect(esPushAsk[`pushAsk.${c}.title` as keyof typeof esPushAsk], c).toBeTruthy();
    }
    expect(enPushAsk["pushAsk.offered.title"]).toBe("Want a ping when the seller answers your offer?");
    const api = src("src/lib/declutter/api.ts");
    for (const c of ["asked", "offered", "freeAsk", "bought"]) expect(api).toContain(`offerPushAfterAction("${c}")`);
    expect(api).not.toMatch(/offerPushAfterAction\(\)/);
    expect(src("src/lib/declutter/wanted.ts")).toContain('offerPushAfterAction("wanted")');
  });

  it("FTU-1573: a saved Declutter search raises the ask with the search words; a jobs search keeps the general ask", async () => {
    expect(enPushAsk["pushAsk.search.title"]).toBe("Want a ping when something new matches?");
    expect(esPushAsk["pushAsk.search.title"]).toMatch(/^¿Quiere un aviso/);
    vi.resetModules();
    const offer = vi.fn();
    vi.doMock("@/hooks/useNotificationPermissionPrompt", () => ({ offerPushAfterAction: offer }));
    const insert = () => ({ select: async () => ({ data: [{ id: "s1" }], error: null }) });
    vi.doMock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ insert }) } }));
    const { createSavedSearch } = await import("@/lib/savedSearches");
    const base = { query: "rocker", category: null, minDollars: null, maxDollars: null, radiusMiles: null, origin: null, extras: undefined };
    await createSavedSearch("u1", { ...base, section: "declutter" } as unknown as Parameters<typeof createSavedSearch>[1], true);
    expect(offer).toHaveBeenLastCalledWith("search");
    await createSavedSearch("u1", { ...base, section: "jobs" } as unknown as Parameters<typeof createSavedSearch>[1], true);
    expect(offer).toHaveBeenLastCalledWith(undefined);
    vi.doUnmock("@/hooks/useNotificationPermissionPrompt");
    vi.doUnmock("@/integrations/supabase/client");
  });
});

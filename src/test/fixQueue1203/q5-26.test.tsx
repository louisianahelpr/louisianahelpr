/**
 * Q5-26 (Declutter: listing an item). DEC-335 + FTU-0857 (one name per feature), DEC-324 (saved draft preview shows the
 * buyer's price), DEC-325 (loading / gone / taken-down draft), DEC-336 (range said once), DEC-338 + FTU-1255 (heading sizes).
 *
 * @mutate src/components/declutter/SellSummaryCard.tsx | font-moment text-ds-20 font-semibold | font-moment text-ds-24 font-semibold
 * @mutate src/components/declutter/SellOneScreen.tsx | <BuyerPreviewCard src | <p data-x src
 * @mutate src/components/declutter/SellAiDraft.tsx | !(hideGroundedReason && GROUNDED_REASON.test(draft.priceReason)) | true
 * @mutate src/components/declutter/SellOneScreen.tsx | if (item.isLoading \|\| priv.isLoading) return <DeclutterSellSkeleton />; | 
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { en } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enListingParts";
import "@/lib/i18n/enSellForm";
import "@/lib/i18n/enListForSeller";

vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));

const st = vi.hoisted(() => ({
  item: { data: { status: "draft", area_lat: 0, area_lng: 0 } as { status: string } | null, isLoading: false, isSuccess: true },
  priv: { data: {} as object | null, isLoading: false, isSuccess: true },
  free: false,
}));
vi.mock("@/components/declutter/useSellFlowState", () => ({
  useSellFlowState: () => ({
    user: { id: "u" }, underAge: false, item: st.item, priv: st.priv, photos: { data: [] },
    form: { title: "Lamp", description: "", category: "home", conditionStars: 4, deliverySize: "small", price: "25", floor: "", drops: false, dropPct: 5, free: st.free, areaLabel: "Lafayette", pickupAddress: "1 Oak" },
    set: vi.fn(), saving: false, uploading: false, held: [], setHeld: vi.fn(), aiAsk: null, ai: { state: { status: "idle" }, run: vi.fn(), memory: { current: null } },
    keepUp: { on: true, set: vi.fn(), busy: false }, savedWays: ["porch"], windows: [{ weekday: 6, starts: "09:00", ends: "12:00" }],
    photoCount: 1, photoTotal: 1, priceCents: 2500, floorCents: null, hintAt: null,
    isGuest: false, newListing: false, categoryKnown: true, conditionKnown: true, sizePicked: true, sizeKnown: true, failedHeld: 0, photoFailure: null,
    freeChoice: null, answer: null, keptWork: { restored: false, nothingKept: false, note: null, finish: vi.fn(), saveNow: vi.fn() }, reorderUploaded: vi.fn(),
    saveDetails: vi.fn(), onPublish: vi.fn(), publishing: false, setWindows: vi.fn(), tax: { askBox: false },
  }),
}));
vi.mock("@/components/declutter/FirstSalePickup", () => ({ useFirstSale: () => ({ settled: true, failed: false, needs: { pickup: true, times: true, defaults: true }, reload: vi.fn() }) }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [] }));
vi.mock("@/components/declutter/DeclutterSellPhotos", () => ({ MAX_PHOTOS: 12, SellPhotos: () => null }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));

import SellFlow from "@/components/declutter/DeclutterSellView";

const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
    <MemoryRouter initialEntries={["/declutter/sell?item=d1"]}><SellFlow /></MemoryRouter>
  </QueryClientProvider>,
);
const src = (f: string) => readFileSync(`src/${f}`, "utf8");

describe("Q5-26", () => {
  it("DEC-335 FTU-0857: one name each for the bunch, the moving sale, post and approval", () => {
    const m = en as Record<string, string>;
    expect(m["dsc.bunch"]).toBe("Sell a bunch");
    expect(m["dsc.kept.move"]).toBe("Moving sale");
    expect(m["lp.bv.moveTitle"]).toBe("Moving sale");
    expect(m["sf.continueBunch"]).toBe("Continue your items from last time"); // Q5-28 DEC-342: one name per way to sell
    expect(m["decl.hv.ways"]).toBe("Sell a bunch, give away free, or get help selling");
    expect(m["decl.hv.otherWays"]).toBe("Sell a bunch, give away, or a moving sale?");
    expect(m["dsc.kept.oneLine"]).toBe("Your one item."); // Q5-28
    expect(m["sf.postIt"]).toBe("Post it");
    expect(m["lp.b.listN"]).toBe("Post {n} items");
    expect(m["lfs.ap.title"]).toBe("Waiting for your approval");
    for (const k of ["dsc.bunch", "dsc.kept.moveLine", "decl.hv.waysMoving"]) expect(m[k]).not.toMatch(/several at once|moving out|a bunch at once/i);
  });

  it("DEC-324: a saved draft shows the buyer's price card, not the seller's price", () => {
    const v = src("components/declutter/SellOneScreen.tsx");
    expect(v).toContain("<BuyerPreviewCard");
    expect(v).not.toContain("itemPriceLabel");
  });

  it("DEC-325: a loading draft shows the skeleton, a missing one says so, a taken-down one is not 'already listed'", () => {
    st.item = { data: null, isLoading: true, isSuccess: false };
    const a = mount();
    expect(screen.queryByText(en["sf.ds.draftGone"])).toBeNull();
    a.unmount();
    st.item = { data: null, isLoading: false, isSuccess: true };
    const b = mount();
    expect(screen.getByText(en["sf.ds.draftGone"])).toBeTruthy();
    expect(document.querySelector('a[href="/declutter?tab=selling"]')).toBeTruthy();
    b.unmount();
    st.item = { data: { status: "withdrawn" }, isLoading: false, isSuccess: true };
    mount();
    expect(screen.getByText(en["sf.ds.takenDown"])).toBeTruthy();
    expect(screen.queryByText(en["sf.ds.alreadyListed"])).toBeNull();
  });

  it("DEC-336: the server's range sentence is not drawn beside PriceHint's own", () => {
    const s = src("components/declutter/SellAiDraft.tsx");
    expect(s).toMatch(/GROUNDED_REASON = \/\^Items like this sold for /);
    expect(s).toContain("!(hideGroundedReason && GROUNDED_REASON.test(draft.priceReason))");
    expect(src("components/declutter/SellSummaryCard.tsx")).toContain("<AiPriceLine draft={draft} hideGroundedReason />");
    expect(src("pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx")).toContain("<AiPriceLine draft={ai.state.draft} />");
  });

  it("DEC-338 FTU-1255: Your listing is 20px like StepHead; the pickup head matches the tax head", () => {
    expect(src("components/declutter/SellSummaryCard.tsx")).toMatch(/id="sell-summary-head" className="[^"]*text-ds-20/);
    expect(src("components/declutter/SellSummaryCard.tsx")).not.toMatch(/id="sell-summary-head"[^>]*text-ds-24/);
    expect(src("components/declutter/FirstSalePickup.tsx")).toMatch(/id="first-sale-head" className="text-ds-15 font-semibold/);
  });
});

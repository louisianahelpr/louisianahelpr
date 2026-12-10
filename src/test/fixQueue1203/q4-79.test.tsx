/**
 * Fix queue 12-03, packet Q4-79 (Declutter: Listing an item (Sell)).
 *
 * DEC-309: a seller at 3 strikes filled the whole listing (photos up at once) and was refused at Post. Every sell route
 *   now sits behind SellStrikesGate, which shows the paused notice instead of any sell flow.
 * DEC-328 / FTU-1239: Sell a bunch said "Nothing is saved ... until you list" while photos go up as they are sorted.
 * DEC-307: saved-search and Wanted alerts went out before the listing's photo check. Backend proof:
 *   src/test/pglite/q479AlertsWaitForCheck.pglite.mjs (3x green; 5 FAIL with NEW_MIGRATION=skip).
 *
 * @mutate src/components/declutter/SellStrikesGate.tsx |   if ((strikes.data ?? 0) < 3) return <>{children}</>; |   if ((strikes.data ?? 0) < 4) return <>{children}</>;
 * @mutate src/pages/declutter/DeclutterSellPage.tsx |       <SellStrikesGate skeleton={<DeclutterSellSkeleton />}>\n |       <>\n
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql |     IF v_ai_checked IS NULL AND COALESCE(v_item.live_at, now()) > now() - interval '30 minutes' THEN |     IF false THEN
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql |         IF g.ai_flag_reason IS NOT NULL THEN |         IF false THEN
 *
 * DEC-308: a draft Claude flagged still goes up (LEAD-POST-SLOW) and the photo check takes it down in seconds, so the
 *   What next sheet and Sell a bunch's results never offer to share it.
 * @mutate src/components/declutter/ListedWhatNext.tsx |   const shareable = live && it.status === "live" && !listed.flagged; |   const shareable = live && it.status === "live";
 * @mutate src/components/declutter/DeclutterBunchResults.tsx |   const shareable = listed.some((r) => r.status === "live" && !r.flagged); |   const shareable = live > 0;
 * @mutate src/components/declutter/useSellFlowState.ts |       if (flaggedAtPost) { |       if (false) {
 * @mutate src/lib/declutter/bunch.ts | ...(items[p.at]?.flagged ? { flagged: true } : {}), ...(p.tradesFailed | ...(p.tradesFailed
 * DEC-331: Sell a bunch's item card uses the one-item form's controls (CategoryDrillDown, the card-look Input).
 * @mutate src/components/declutter/DeclutterBunchCard.tsx |           <Input look="card" id={`title-${id}`} |           <input id={`title-${id}`}
 * @mutate src/components/declutter/DeclutterBunchCard.tsx |               <Input look="card" id={`price-${id}`} |               <input id={`price-${id}`}
 * @mutate src/components/declutter/DeclutterBunchCard.tsx |           <CategoryDrillDown label={t("lp.bc.category")} labelHidden | <TwoStepCategoryPicker label={t("lp.bc.category")} labelHidden
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { CARD_FIELD_CLS } from "@/components/ui/input";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

const h = vi.hoisted(() => ({ strikes: 0, user: { id: "u1" } as { id: string } | null }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: h.user, isReady: true }) }));
const LAMP = vi.hoisted(() => ({ id: "a", title: "Mid-century lamp", status: "live", sale_mode: "auction", category: "home", area_label: "Delcambre", current_price_cents: 4000, live_at: new Date().toISOString() }));
vi.mock("@/lib/declutter/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/declutter/api")>()),
  fetchMyActiveStrikes: async () => h.strikes,
  fetchItem: async () => LAMP,
  fetchItemDropState: async () => ({ sale_mode: "auction", last_price_drop_on: null }),
  fetchPhotos: async () => [],
}));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/components/declutter/DeclutterTabHeads", () => ({
  StrikeCount: ({ userId }: { userId: string }) => <div data-strike-card={userId}>strikes</div>,
}));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
import { SellStrikesGate } from "@/components/declutter/SellStrikesGate";
import { ListedWhatNext } from "@/components/declutter/ListedWhatNext";
import { BunchResults } from "@/components/declutter/DeclutterBunchResults";
import { BunchCard } from "@/components/declutter/DeclutterBunchCard";
import { blankItem, type BunchOutcome } from "@/lib/declutter/bunch";

const REPO = resolve(__dirname, "../../..");

const renderGate = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SellStrikesGate skeleton={<p data-skeleton="">loading</p>}><p data-sell-form="">the sell form</p></SellStrikesGate>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("Q4-79: Declutter sell screens", () => {
  beforeEach(() => { h.strikes = 0; h.user = { id: "u1" }; });

  it("DEC-309: at 3 strikes the sell route shows the paused notice (reasons and reopen day) and no sell form", async () => {
    h.strikes = 3;
    renderGate();
    await waitFor(() => expect(document.querySelector("[data-sell-paused]")).not.toBeNull());
    expect(document.querySelector("[data-sell-form]")).toBeNull();
    expect(document.querySelector("[data-strike-card='u1']")).not.toBeNull();
    expect(screen.getByText(enDeclSell["dsl.strike.cantSell"])).toBeTruthy();
    expect(screen.getByRole("link", { name: enDeclSell["dsl.strike.toSelling"] }).getAttribute("href")).toBe("/declutter?tab=selling");
  });

  it("DEC-309: under 3 strikes (and for a guest) the sell form opens as before; nothing shows the form before the count is known", async () => {
    h.strikes = 2;
    renderGate();
    expect(document.querySelector("[data-skeleton]")).not.toBeNull();
    expect(document.querySelector("[data-sell-form]")).toBeNull();
    await waitFor(() => expect(document.querySelector("[data-sell-form]")).not.toBeNull());
    expect(document.querySelector("[data-sell-paused]")).toBeNull();
    h.user = null;
    renderGate();
    expect(document.querySelectorAll("[data-sell-form]").length).toBe(2);
  });

  it("DEC-309: every sell route (chooser, Sell a bunch / moving, one item) sits inside the strikes gate", () => {
    const page = blankComments(readFileSync(resolve(REPO, "src/pages/declutter/DeclutterSellPage.tsx"), "utf8"));
    const open = page.indexOf("<SellStrikesGate");
    const close = page.indexOf("</SellStrikesGate>");
    expect(open).toBeGreaterThan(0);
    for (const flow of ["<SellChooser />", "<BunchFlow ", "<SellFlow />"]) {
      const at = page.indexOf(flow);
      expect(at, flow).toBeGreaterThan(open);
      expect(at, flow).toBeLessThan(close);
    }
    // New words in both languages.
    for (const k of ["dsl.strike.sellTitle", "dsl.strike.cantSell", "dsl.strike.toSelling"] as const) {
      expect(enDeclSell[k], k).toBeTruthy();
      expect((esDeclSell as Record<string, string>)[k], k).toBeTruthy();
    }
  });

  it("DEC-328 FTU-1239: Sell a bunch's privacy line says photos start uploading while sorting, never that nothing is saved", () => {
    expect(enListingParts["lp.bv.privacy"]).toBe(
      "Smaller copies, with location data removed, are sent to sort them and write your listings. Your photos start uploading while you check them, so listing is quick. Buyers see nothing until you list.",
    );
    expect(enListingParts["lp.bv.privacy"]).not.toMatch(/nothing is saved/i);
    const es = (esListingParts as Record<string, string>)["lp.bv.privacy"];
    expect(es).toMatch(/Sus fotos empiezan a subirse mientras las revisa/);
    expect(es).not.toMatch(/Nada se guarda/);
    for (const s of [enListingParts["lp.bv.privacy"], es]) expect(s).not.toMatch(/—/);
  });

  const renderListed = (justListed: Record<string, unknown>) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[{ pathname: "/declutter", search: "?tab=selling", state: { justListed } }]}>
          <ListedWhatNext />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it("DEC-308: a listing Claude flagged at Post is never offered for sharing on the What next sheet", async () => {
    renderListed({ itemId: "a", status: "live", flagged: true });
    await screen.findByTestId("what-next-sheet");
    expect(document.querySelector("[data-listed-share]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Share to Facebook" })).toBeNull();
    // The same live listing, not flagged, keeps its Share block: the check above is not vacuous.
    cleanup();
    renderListed({ itemId: "a", status: "live" });
    await waitFor(() => expect(document.querySelector("[data-listed-share]")).not.toBeNull());
  });

  it("DEC-308: Post hands the flag to the What next sheet, and Sell a bunch hides Share when only flagged items went live", () => {
    const flow = blankComments(readFileSync(resolve(REPO, "src/components/declutter/useSellFlowState.ts"), "utf8"));
    expect(flow).toContain('const flaggedAtPost = ai.state.status === "done" && ai.state.draft.flagged === true;');
    expect(flow).toMatch(/if \(flaggedAtPost\) \{\s*const sellingTab = "\/declutter\?tab=selling";\s*navigate\(sellingTab, \{ state: \{ justListed: \{ itemId: id, status, flagged: true \} \} \}\);\s*return;/);
    expect(flow).toContain("...(answerOffer.flagged ? { flagged: true } : {})");
    expect(blankComments(readFileSync(resolve(REPO, "src/lib/declutter/bunch.ts"), "utf8"))).toContain("...(items[p.at]?.flagged ? { flagged: true } : {})");
    const results = (out: BunchOutcome[]) =>
      render(<MemoryRouter><BunchResults results={out} userId="u1" inSale={false} onFix={() => {}} onListMore={() => {}} /></MemoryRouter>);
    results([{ key: "k1", title: "Knife set", status: "live", flagged: true, id: "i1" }]);
    expect(document.querySelector("[data-bunch-share]")).toBeNull();
    cleanup();
    results([{ key: "k1", title: "Knife set", status: "live", flagged: true, id: "i1" }, { key: "k2", title: "Oak chair", status: "live", id: "i2" }]);
    expect(document.querySelector("[data-bunch-share]")).not.toBeNull();
  });

  it("DEC-331: Sell a bunch's item card uses the one-item form's category drill-down and card-look title and price", () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <BunchCard item={{ ...blankItem(["a"]), key: "x", title: "Oak chair", price: "40", category: "furniture", sizeUnknown: false }} index={0} others={[]} urls={new Map()} files={new Map()} at={null} rewriting={false}
            onChange={() => {}} onMove={() => {}} onSplit={() => {}} onRemovePhoto={() => {}} onCover={() => {}} onReorder={() => {}} canDrag={false} onAddPhotos={() => {}} onMerge={() => {}} onDrop={() => {}} onRewrite={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const row = container.querySelector("[data-bunch-category-row]")!;
    expect(row.querySelector("[data-category-drilldown]")).not.toBeNull();
    expect(row.querySelectorAll("[data-category-heading]").length).toBeGreaterThan(2);
    for (const id of ["title-x", "price-x"]) {
      const input = document.getElementById(id) as HTMLInputElement;
      expect(input.className, id).toBe(CARD_FIELD_CLS);
    }
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Oak chair");
    expect((screen.getByLabelText("Price ($)") as HTMLInputElement).value).toBe("40");
    const card = blankComments(readFileSync(resolve(REPO, "src/components/declutter/DeclutterBunchCard.tsx"), "utf8"));
    expect(card).not.toContain("TwoStepCategoryPicker");
    expect(card).toContain("<CategoryDrillDown ");
    expect(card.match(/<Input look="card" /g)?.length).toBe(2);
  });

  it("DEC-307: the newest saved-search and Wanted alert functions wait for the photo check", { timeout: 60_000 }, () => {
    const defs = effectiveDefs(resolve(REPO, "supabase/migrations"));
    const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "");
    const deliver = body("deliver_saved_search_item_alerts");
    expect(deliver).toMatch(/SELECT pv\.ai_checked_at, pv\.ai_flag_reason INTO v_ai_checked, v_ai_flag/);
    expect(deliver).toContain("IF v_ai_flag IS NOT NULL THEN");
    expect(deliver).toContain("IF v_ai_checked IS NULL AND COALESCE(v_item.live_at, now()) > now() - interval '30 minutes' THEN");
    expect(deliver).toContain("VALUES (v_item.id, now() + interval '2 minutes')");
    // The gate runs before anything is sent.
    expect(deliver.indexOf("IF v_ai_flag IS NOT NULL THEN")).toBeLessThan(deliver.indexOf("PERFORM public.declutter_notify("));
    const sweep = body("declutter_wanted_sweep");
    expect(sweep).toContain("IF g.ai_flag_reason IS NOT NULL THEN");
    expect(sweep).toContain("IF g.ai_checked_at IS NULL AND COALESCE(g.live_at, now()) > now() - interval '30 minutes' THEN");
    expect(sweep.indexOf("IF g.ai_flag_reason IS NOT NULL THEN")).toBeLessThan(sweep.indexOf("public.declutter_wanted_match_item(q.item_id)"));
    // An admin's approval since it went live still stands.
    expect(deliver).toContain("v_item.admin_approved_at < v_item.live_at");
    expect(sweep).toContain("g.admin_approved_at < g.live_at");
  });
});

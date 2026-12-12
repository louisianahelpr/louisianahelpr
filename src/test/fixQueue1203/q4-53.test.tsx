/**
 * Fix queue 1203, packet Q4-53 (Declutter: Selling tab and seller tools). One test per finding, named by its id.
 * Findings: Deep audits 1203/Declutter/findings.json. DEC-094, DEC-097, DEC-084 and DEC-096 were fixed on the train
 * by b7398b3aaa (Q4-23 + Q4-53 fast lane; tests in q4-23.test.tsx).
 *
 * The SQL runs verbatim in PGlite: src/test/pglite/fixQueueQ453.pglite.mjs (31 PASS; 23 FAILED with
 * NEW_MIGRATION=skip). These tests read the NEWEST definitions so a later restatement cannot quietly undo them.
 *
 * @mutate supabase/migrations/20261209210000_q4_53_declutter_offers_bundles_recheck.sql |         AND NEW.saver_offer_id IS NULL AND NOT coalesce(NEW.auto_liker, false) THEN |         THEN
 * @mutate supabase/migrations/20261211050000_q4_112_seller_takes_back_a_counter_or_saver_offer.sql |   IF v_item.status = 'pending_review' THEN\n    RAISE EXCEPTION 'item_in_review' |   IF false THEN\n    RAISE EXCEPTION 'item_in_review'
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | onClick={() => setSayNo(true)}> | onClick={() => answer.mutate([])}>
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |       {lapsed ? tr("dof.st.lapsed") : offerChipWords(o)} |       {lapsed ? tr("dof.st.lapsed") : offerStatusWords(o.status)}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import type { BundleRequest } from "@/lib/declutter/bundleRequest";

const h = vi.hoisted(() => ({
  rows: [] as BundleRequest[],
  answered: [] as (string[] | null)[],
  rpc: vi.fn(),
}));

// FTUD-83: the bundle ask and the seller's Accept read the seller's discount rule (none here).
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => null }));
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundleRequest")>()),
  fetchBundleRequests: async () => h.rows,
  answerBundle: async (_id: string, ids: string[] | null) => { h.answered.push(ids); return ids === null ? 2 : ids.length; },
}));

import { BundleRequestsSection } from "@/components/declutter/DeclutterBundleRequests";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";
import { enOfferCards } from "@/lib/i18n/enOfferCards";
import { esOfferCards } from "@/lib/i18n/esOfferCards";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { offerChipWords } from "@/components/declutter/DeclutterOffersSection";
import { oneItemTotalDollars } from "@/components/declutter/BuyerPrice";
import { itemPriceLabel } from "@/lib/declutter/distance";

const REPO = resolve(__dirname, "..", "..", "..");
const defs = effectiveDefs(resolve(REPO, "supabase/migrations"));
const flat = (fn: string) => {
  const d = defs.get(fn);
  expect(d, `${fn} has a CREATE in the migrations`).toBeTruthy();
  return blankSqlComments(d?.stmt ?? "").replace(/\s+/g, " ");
};
const fileOf = (fn: string) => defs.get(fn)?.file ?? "";
const FIX = "20261209210000_q4_53_declutter_offers_bundles_recheck.sql";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const soon = new Date(Date.now() + 3600_000).toISOString();
const req = (over: Partial<BundleRequest> = {}): BundleRequest => ({
  id: "r1", buyer_id: "b1", seller_id: "s1", status: "open", respond_by: soon, created_at: soon, closed_at: null,
  items: [
    { item_id: "i1", price_cents: 2000, outcome: null, title: "Lamp" },
    { item_id: "i2", price_cents: 1500, outcome: null, title: "Rug" },
  ],
  ...over,
});

beforeEach(() => { h.rows = []; h.answered = []; });

describe("Q4-53", () => {
  it("DEC-087: saver and auto-liker offers ring no per-saver bell; the send rings one bell credited to the seller", () => {
    const trig = flat("admin_activity_on_declutter_offer");
    expect(fileOf("admin_activity_on_declutter_offer")).toBe(FIX);
    expect(trig).toContain("AND NEW.saver_offer_id IS NULL AND NOT coalesce(NEW.auto_liker, false) THEN PERFORM public.admin_activity_notice(NEW.buyer_id");
    const send = flat("declutter_send_saver_offer");
    expect(send.length).toBeGreaterThan(3000);
    expect(send).toContain("PERFORM public.admin_activity_notice(v_uid, NULL, 'declutter_saver_offer', 'Offer to savers'");
    // After the loop (one bell), never inside it.
    expect(send.indexOf("'Offer to savers'")).toBeGreaterThan(send.indexOf("END LOOP;"));
  });

  it("DEC-351: an edit's re-check keeps trade offers and free asks open; a flagged re-check closes them", () => {
    for (const fn of ["declutter_edit_listing", "declutter_add_item_photo", "declutter_remove_item_photo"]) {
      const body = flat(fn);
      expect(fileOf(fn), fn).toBe(FIX);
      expect(body, fn).toMatch(/PERFORM set_config\('declutter\.rechecking_listing', [a-z_.]+::text, true\); UPDATE public\.declutter_items SET status = 'pending_review'/);
      expect(body, fn).toContain("PERFORM set_config('declutter.rechecking_listing', '', true);");
    }
    expect(flat("declutter_items_void_swaps")).toContain("AND NOT (NEW.status = 'pending_review' AND COALESCE(current_setting('declutter.rechecking_listing', true), '') = NEW.id::text))");
    expect(flat("declutter_free_requests_close_on_item_change")).toContain("AND NOT (NEW.status = 'pending_review' AND NEW.current_price_cents = 0 AND COALESCE(current_setting('declutter.rechecking_listing', true), '') = NEW.id::text) THEN");
    const check = flat("declutter_record_ai_check");
    expect(check).toContain("PERFORM public.declutter_void_swaps(p_item_id, 'gone');");
    expect(check).toContain("was taken down for a check, so your ask is closed.");
  });

  it("DEC-093: accept on a listing being checked says so; a clean check gives the time back; the notice opens the offer", () => {
    const respond = flat("declutter_respond_offer");
    expect(respond).toContain("IF v_item.status = 'pending_review' THEN RAISE EXCEPTION 'item_in_review' USING ERRCODE = '55000'");
    expect(respond.indexOf("'item_in_review'")).toBeLessThan(respond.indexOf("RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'This item is no longer for sale.'"));
    expect(flat("declutter_record_ai_check")).toContain("SET respond_by = respond_by + (v_at - v_item.submitted_at), updated_at = v_at WHERE item_id = p_item_id AND status = 'open';");
    for (const fn of ["declutter_edit_listing", "declutter_add_item_photo", "declutter_remove_item_photo"]) {
      const body = flat(fn);
      expect(body, fn).toContain("PERFORM public.declutter_notice_ref(r.id); PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Listing updated',");
      expect(body, fn).not.toMatch(/'Listing updated',[^;]*'\/declutter\/item\/'/);
    }
    const words = "This listing is being checked. Try again in a few minutes.";
    expect(DECLUTTER_ERROR_COPY.item_in_review).toBe(words);
    expect(RPC_ERROR_COPY.declutter_respond_offer.item_in_review).toBe(words);
    expect(enDeclErrors["de.item_in_review"]).toBe(words);
    expect(esDeclErrors["de.item_in_review"]).toBe("Estamos revisando este anuncio. Vuelva a intentarlo en unos minutos.");
  });

  it("DEC-091: bundle asks close across a block and when their items come off sale; withdraw and expiry tell both sides", () => {
    const block = flat("declutter_close_offers_across_block");
    expect(block).toContain("UPDATE public.declutter_bundle_requests SET status = 'declined', closed_at = now() WHERE status = 'open'");
    const close = flat("declutter_items_close_bundle_asks");
    expect(close).toContain("NEW.status IN ('paused', 'withdrawn', 'sold', 'sold_elsewhere', 'removed', 'rejected', 'ended')");
    expect(close).toContain("'Bundle request closed'");
    const mig = blankSqlComments(readFileSync(resolve(REPO, "supabase/migrations", FIX), "utf8")).replace(/\s+/g, " ");
    expect(mig).toContain("CREATE TRIGGER declutter_items_close_bundle_asks AFTER UPDATE OF status, seller_hidden ON public.declutter_items");
    expect(flat("declutter_request_bundle")).toContain("PERFORM public.declutter_notice_ref(v_id); PERFORM public.declutter_notify(v_seller, 'new_offers', 'Bundle request',");
    const back = flat("declutter_withdraw_bundle");
    expect(back).toContain("'Bundle request taken back'");
    expect(back).toContain("UPDATE public.notifications x SET read = true WHERE x.declutter_ref = p_request_id");
    const sweep = flat("declutter_bundle_sweep");
    expect(sweep).toContain("The seller did not answer your bundle request for \"%s\"%s in 48 hours.");
    expect(sweep).toContain("PERFORM public.declutter_notify(r.seller_id, 'new_offers', 'Bundle request expired'");
  });

  it("DEC-085: a voided offer says why it closed, from close_reason, never 'went to someone else' for a pause or a block", () => {
    const want: Record<string, [string, number]> = {
      declutter_pause_listing: ["paused", 1], declutter_withdraw_item: ["taken_down", 1], declutter_link_haul_away: ["taken_down", 1],
      declutter_listing_round_close_offers: ["came_down", 1], declutter_admin_take_down_item: ["came_down", 1],
      declutter_take_item: ["hold", 1], declutter_pick_free_request: ["hold", 1], declutter_mark_sold_elsewhere: ["sold", 1],
      declutter_auto_free_due: ["free", 1], declutter_record_ai_check: ["came_down", 2], declutter_close_offers_across_block: ["blocked", 1],
    };
    for (const [fn, [why, n]] of Object.entries(want)) {
      const body = flat(fn);
      const voids = body.match(/UPDATE public\.declutter_offers(?: [a-z]+)? SET status = 'voided'/g) ?? [];
      expect(voids.length, fn).toBeGreaterThanOrEqual(n);
      expect(body.split(`SET status = 'voided', close_reason = '${why}',`).length - 1, fn).toBe(voids.length);
    }
    expect(flat("declutter_my_offers")).toContain("WHEN o.close_reason = 'hold' AND i.status IN ('sold', 'completed', 'sold_elsewhere') THEN 'sold' ELSE o.close_reason END");
    expect(flat("declutter_offers_close_reason_clear")).toContain("IF NEW.status IS DISTINCT FROM 'voided' THEN NEW.close_reason := NULL;");

    const o = (close_reason: NonNullable<Parameters<typeof offerChipWords>[0]["close_reason"]> | null, my_side: "buyer" | "seller" = "buyer") =>
      offerChipWords({ status: "voided", my_side, close_reason });
    expect(o("paused")).toBe("Seller paused it");
    expect(o("taken_down")).toBe("Seller took it down");
    expect(o("hold")).toBe("On hold for another buyer");
    expect(o("came_down")).toBe("Listing came down");
    expect(o("blocked")).toBe("Closed");
    expect(o("free")).toBe("It's free now");
    expect(o("sold")).toBe("Item went to someone else");
    expect(o("paused", "seller")).toBe("You paused it");
    expect(o(null)).toBe("Item went to someone else"); // older rows: the words they always had
    expect(offerChipWords({ status: "declined", my_side: "buyer", close_reason: null })).toBe("Declined");
    const voidedKeys = Object.keys(enOfferCards).filter((k) => k.startsWith("dof.st.voided"));
    expect(voidedKeys.length).toBeGreaterThan(8);
    for (const k of voidedKeys) expect(esOfferCards[k as keyof typeof esOfferCards], k).toBeTruthy();
  });

  it("DEC-092: the seller's card names the buyer, asks before saying no, and says how to pick when all are ticked", async () => {
    const names = flat("declutter_my_bundle_buyer_names");
    expect(names).toContain("CASE WHEN NOT public.declutter_names_hidden(r.buyer_id, r.seller_id) THEN public.member_display_name(bp.full_name, NULL) END::text");
    expect(names).toContain("WHERE r.seller_id = (SELECT auth.uid())");
    expect(blankComments(readFileSync(resolve(REPO, "src/lib/declutter/bundleRequest.ts"), "utf8"))).toContain('supabase.rpc("declutter_my_bundle_buyer_names")');

    h.rows = [req({ buyer_display: "Ann S." })];
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    expect(await screen.findByText("Ann S. wants 2 of your items")).toBeTruthy();
    expect(screen.getByText("Untick any you want to keep, then accept the rest.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pick some" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Say no" }));
    expect(await screen.findByText("Say no to this bundle request?")).toBeTruthy();
    expect(h.answered).toEqual([]);
    const sayNo = screen.getAllByRole("button", { name: "Say no" });
    fireEvent.click(sayNo[sayNo.length - 1]);
    await waitFor(() => expect(h.answered).toEqual([[]]));
    expect(screen.queryByText(/Untick any you want/)).toBeTruthy();

    // No name (across a block or ban, or before deploy): the old words.
    h.rows = [req({ id: "r2", buyer_display: null })];
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    expect(await screen.findByText("A buyer wants 2 of your items")).toBeTruthy();

    expect(enDeclOffers["dof.bq.sayNoBody"]).toBe("The buyer is told. Nothing is charged, and your items stay up.");
    for (const k of ["dof.bq.namedWants", "dof.bq.sayNo", "dof.bq.sayNoTitle", "dof.bq.sayNoBody", "dof.bq.untickHint"] as const) {
      expect(esDeclOffers[k], k).toBeTruthy();
      expect(enDeclOffers[k], k).not.toMatch(/—|!/);
    }
  });

  it("DEC-092: the buyer's own bundle list prices each item with the fee, the same as its page and card", async () => {
    h.rows = [req({ buyer_id: "b1", status: "declined", closed_at: soon })];
    wrap(<BundleRequestsSection side="buyer" userId="b1" />);
    for (const cents of [2000, 1500]) {
      expect(oneItemTotalDollars(cents)).not.toBe(itemPriceLabel(cents));
      expect(await screen.findByText(oneItemTotalDollars(cents))).toBeTruthy();
      expect(screen.queryByText(itemPriceLabel(cents))).toBeNull();
    }
  });

  it("DEC-091: a paused, taken-down or blocked item on the buyer's bundle card reads no longer for sale, never sold", async () => {
    h.rows = [req({ buyer_id: "b1", status: "answered", items: [
      { item_id: "i1", price_cents: 2000, outcome: "unavailable", title: "Lamp" },
      { item_id: "i2", price_cents: 1500, outcome: "unavailable", title: "Rug" },
    ] })];
    wrap(<BundleRequestsSection side="buyer" userId="b1" />);
    expect(await screen.findAllByText("No longer for sale")).toHaveLength(2);
    expect(screen.queryByText("Sold meanwhile")).toBeNull();
    expect(enDeclOffers["dof.bq.chipGone"]).toBe("No longer for sale");
    expect(esDeclOffers["dof.bq.chipGone"]).toBe("Ya no está a la venta");
  });
});

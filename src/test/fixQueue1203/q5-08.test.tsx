/**
 * Fix queue 12-03, packet Q5-08 (Declutter item page, offers, notices).
 * DEC-069  a buyer whose offer a hold paused is told it comes back
 * DEC-120 / FTU-0798 / FTU-1069  the offer chips never claim a percent the amounts do not match
 * FTU-0779  a slow card webhook says so and keeps looking; it does not reopen "add a card first"
 * DEC-103  12-hour reminder for cash offers and bundle asks (SQL proof: src/test/pglite/declutterAnswerRemindersClock.pglite.mjs)
 * DEC-403  already fixed on the train (the take_item giver notice and the auto-free wording)
 */
// @mutate src/components/declutter/DeclutterOfferPanel.tsx | enabled: item.status === "live" \|\| item.status === "reserved" }); | enabled: item.status === "live" });
// @mutate src/components/declutter/DeclutterOfferPanel.tsx | <span>{t("offer.chipLabel")}</span> | <span>{t("offer.pctOff", { pct })}</span>
// @mutate src/components/declutter/DeclutterOfferPanel.tsx | {slowCard ? t("offer.stillConfirming") : t("offer.checkingCard")} | {t("offer.checkingCard")}
// @mutate supabase/migrations/20261226052722_declutter_answer_reminders_bundles_only.sql | AND b.respond_by > now() AND b.respond_by <= now() + interval '12 hours' | AND b.respond_by > now() AND b.respond_by <= now() + interval '48 hours'
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const state = { offers: [] as unknown[], card: null as unknown };

vi.mock("@/lib/declutter/funnel", () => ({ trackFunnel: () => {} }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), track: () => {} }));
vi.mock("@/lib/declutter/aiReply", async (orig) => ({ ...(await orig<object>()), requestSuggestedOffer: async () => null }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchItemHandovers: async () => null,
  fetchMyCard: async () => state.card,
  fetchMyOffers: async () => state.offers,
  fetchMyCart: async () => [],
  fetchMyActiveStrikes: async () => 0,
  fetchMyActiveStrikeReasons: async () => [],
}));

import { OfferPanel } from "@/components/declutter/DeclutterOfferPanel";
import { oneItemTotalDollars } from "@/components/declutter/BuyerPrice";
import { OFFER_CHIP_PERCENTS, offerChipCents } from "@/lib/declutter/money";
import { t } from "@/lib/i18n/language";

const ITEM = {
  id: "i1", seller_id: "s1", status: "live" as const, title: "Oak rocking chair", description: "", category: "furniture",
  condition_stars: 4, delivery_size: "large" as const, price_cents: 1400, current_price_cents: 1400,
  area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-14", live_at: "2026-10-14", porch_ok: true,
};
const VOIDED = {
  offer_id: "o1", item_id: "i1", item_title: "Oak rocking chair", my_side: "buyer", amount_cents: 1200, awaiting: "seller",
  status: "voided", close_reason: "hold", respond_by: new Date(Date.now() + 3_600_000).toISOString(), counter_count: 0,
  current_price_cents: 1400, floor_price_cents: null, updated_at: "2026-12-11",
};

function show(item: typeof ITEM | (Omit<typeof ITEM, "status"> & { status: "reserved" }), entry: string | { pathname: string; state: unknown } = "/declutter/item/i1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <OfferPanel item={item} userId="u1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { state.offers = []; state.card = null; });

describe("Q5-08", () => {
  it("DEC-069: a reserved item tells the buyer whose offer the hold paused that it opens again", async () => {
    state.offers = [VOIDED];
    show({ ...ITEM, status: "reserved" });
    const line = await screen.findByText(t("decl.buy.offerOnHold", { amount: oneItemTotalDollars(1200) }));
    expect(line).toBeInTheDocument();
    expect(line.textContent).toContain(oneItemTotalDollars(1200));
    expect(screen.getByText("Someone is buying this item.")).toBeInTheDocument();
  });

  it("DEC-069: no on-hold line for a stranger, or for an offer voided for another reason", async () => {
    state.offers = [{ ...VOIDED, close_reason: "sold" }, { ...VOIDED, offer_id: "o2", item_id: "other" }];
    show({ ...ITEM, status: "reserved" });
    await screen.findByText("Someone is buying this item.");
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(document.querySelector("[data-offer-on-hold]")).toBeNull();
  });

  it("DEC-120 FTU-0798 FTU-1069: chips are named by what they offer, never a percent that the amounts do not match", async () => {
    show(ITEM);
    const open = await screen.findByRole("button", { name: "Make offer" });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    await screen.findByRole("radiogroup", { name: "Quick offer amounts" });
    const chips = Array.from(document.querySelectorAll("[data-offer-chip]")).filter((c) => c.getAttribute("data-offer-chip") !== "custom");
    const amounts = OFFER_CHIP_PERCENTS.map((p) => oneItemTotalDollars(offerChipCents(ITEM.current_price_cents, p) as number));
    const chipTexts = chips.map((c) => c.textContent ?? "");
    for (const a of amounts) expect(chipTexts.some((x) => x.includes(a))).toBe(true);
    expect(chipTexts.join(" ")).not.toMatch(/\d+% (off|menos)/);
    expect(chips.find((c) => c.textContent?.includes(amounts[0]))?.getAttribute("aria-label")).toBe(`An offer of ${amounts[0]}`);
  });

  it("FTU-0779: back from saving a card, a slow webhook says it is still confirming, keeps looking, and the card step waits", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show(ITEM, { pathname: "/declutter/item/i1", state: { afterCard: "offer" } });
      expect(await screen.findByText("Checking for your card…")).toBeInTheDocument();
      await act(async () => { vi.advanceTimersByTime(10_500); });
      expect(await screen.findByText("We're still confirming your card with Stripe. Give it a moment.")).toBeInTheDocument();
      expect(screen.queryByText(/add a card first/)).toBeNull();
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(screen.queryByText(/add a card first/)).toBeNull();
      await act(async () => { vi.advanceTimersByTime(25_000); });
      expect(await screen.findByText(/add a card first/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("DEC-103: the 12-hour answer reminder is a swept, once-only claim for offers and bundle asks, hourly", () => {
    const dir = resolve(__dirname, "../../../supabase/migrations");
    const sql = blankSqlComments(readFileSync(resolve(dir, "20261211200100_q5_08_declutter_answer_reminders.sql"), "utf8"));
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS reminded_at[^;]*;[\s\S]*ADD COLUMN IF NOT EXISTS reminded_at/);
    expect(sql.match(/respond_by <= now\(\) \+ interval '12 hours'/g)?.length).toBe(2);
    expect(sql).toContain("public.declutter_buyer_total_cents(r.amount_cents)");
    expect(sql).toContain("cron.schedule('declutter-answer-reminders'");
    const def = effectiveDefs(dir).get("declutter_answer_reminders")?.stmt ?? "";
    expect(def.length).toBeGreaterThan(500);
    // MSG-07 (audit 12-25): only the bundle half is left here; sweep_needs_you_reminders reminds about a cash offer.
    expect(def).toContain("AND b.respond_by > now() AND b.respond_by <= now() + interval '12 hours'");
    expect(readdirSync(resolve(__dirname, "../pglite"))).toContain("declutterAnswerRemindersClock.pglite.mjs");
  });

  it("DEC-403 (already fixed): the free-item giver is not told they were 'claimed' by their own pick, and buyers are told to ask", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
    const take = blankSqlComments(defs.get("declutter_take_item")?.stmt ?? "");
    expect(take).toContain("IF auth.uid() IS NOT NULL AND auth.uid() = v_seller THEN");
    const free = blankSqlComments(defs.get("declutter_auto_free_due")?.stmt ?? "");
    expect(free).toContain("Open it to ask for it.");
    expect(free).not.toContain("You can claim it.");
  });
});

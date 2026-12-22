/**
 * Fix queue 12-03, Q5-10: Declutter offers, bundles and trades.
 *
 * DEC-115: one deadline line on offer, bundle and trade cards ("47 hours left (by Wed, Dec 4, 3:15 PM)").
 * DEC-118: the offer helper reserves its row while it waits and asks for the reason in the viewer's language.
 * DEC-119 / FTU-1780: the app never suggests an offer under the 20% chip, so "strong offer" can't appear against it.
 * DEC-099: an auto-accepted offer tells the seller once (migration 20261211200000).
 *
 * @mutate src/components/declutter/OfferSuggestion.tsx | if (lowestChip !== null && offerCents < lowestChip) return { offerCents: lowestChip, reason: "" }; | if (false) return { offerCents: lowestChip, reason: "" };
 * @mutate src/components/declutter/OfferSuggestion.tsx | className="flex min-h-11 items-center gap-2" data-offer-suggestion-loading="" | className="flex items-center gap-2" data-offer-suggestion-loading=""
 * @mutate src/lib/declutter/aiReply.ts |     body: { mode: "offer", itemId, lang }, |     body: { mode: "offer", itemId },
 * @mutate src/lib/declutter/timeLeft.ts |   return `${timeLeft(iso, now)} ${t("dp.deadlineBy", { when: orderWhen(iso) })}`; |   return timeLeft(iso, now);
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | when: deadlineWords(r.respond_by) | when: orderWhen(r.respond_by)
 * @mutate supabase/migrations/20261212190000_ftu0875_offer_notices_match_the_buttons.sql |       PERFORM set_config('declutter.auto_accept', 'on', true); |       PERFORM set_config('declutter.auto_accept', 'off', true);
 * @mutate supabase/functions/declutter-ai-reply/index.ts | Write the reason in Spanish. | Write the reason in English.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclOffers";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const suggestion = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/lib/declutter/aiReply", () => ({ requestSuggestedOffer: (...a: unknown[]) => suggestion(...a) }));

const { OfferSuggestion } = await import("@/components/declutter/OfferSuggestion");
const { deadlineWords, orderWhen, timeLeft } = await import("@/lib/declutter/timeLeft");
const { OFFER_CHIP_PERCENTS, offerChipCents } = await import("@/lib/declutter/money");
const { oneItemTotalDollars } = await import("@/components/declutter/BuyerPrice");
const { t, setLang, __resetLangForTests, ensureLangLoaded } = await import("@/lib/i18n/language");

const read = (p: string) => readFileSync(resolve(__dirname, "../../..", p), "utf8");
const wrap = (node: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>
);
afterEach(() => { cleanup(); suggestion.mockReset(); __resetLangForTests(); });

describe("Q5-10 offers", () => {
  it("DEC-115: one deadline line, time left plus the date", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    const at = new Date(now + 47 * 3_600_000).toISOString();
    expect(deadlineWords(at, now)).toBe(`47 hours left (by ${orderWhen(at)})`);
    expect(deadlineWords(new Date(now - 1000).toISOString(), now)).toBe(timeLeft(new Date(now - 1000).toISOString(), now));
    const bundle = read("src/components/declutter/DeclutterBundleRequests.tsx");
    expect(bundle).toContain("when: deadlineWords(r.respond_by)");
    expect(bundle).not.toMatch(/whenWords\(r\.respond_by\)/);
    expect(read("src/components/declutter/DeclutterOffersSection.tsx")).toContain('text: t("dof.answerOffer"), by: deadlineWords(o.respond_by)');
    expect(read("src/components/declutter/DeclutterTradeOffers.tsx")).toContain("deadlineWords(t.respond_by)");
    expect(t("dsl.tr.answerBy", { when: "X" })).toBe("Answer · X. No money changes hands.");
    expect(t("dof.bq.inAll", { total: "$5", when: "X" })).toBe("($5 in all). Answer · X.");
  });

  it("DEC-115: Spanish carries the same line with no English", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(t("dsl.tr.answerBy", { when: "X" })).toBe("Responda · X. No se paga dinero."); // FTUD-15x (dc719bf017) wording, also pinned in m9-spanish-words;
    expect(t("dp.deadlineBy", { when: "X" })).toBe("(antes del X)");
  });

  it("DEC-118: the waiting row keeps the pill's height, and the viewer's language goes to the model", async () => {
    suggestion.mockReturnValue(new Promise(() => {}));
    const { container } = render(wrap(<OfferSuggestion itemId="i1" priceCents={5000} onUse={() => {}} />));
    const row = container.querySelector("[data-offer-suggestion-loading]") as HTMLElement;
    expect(row.className).toContain("min-h-11");
    expect(suggestion).toHaveBeenCalledWith("i1", "en");
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    render(wrap(<OfferSuggestion itemId="i2" priceCents={5000} onUse={() => {}} />));
    expect(suggestion).toHaveBeenLastCalledWith("i2", "es");
    expect(read("src/lib/declutter/aiReply.ts")).toContain('body: { mode: "offer", itemId, lang }');
    expect(read("supabase/functions/declutter-ai-reply/index.ts")).toContain('body.lang === "es"');
  });

  it("DEC-119 / FTU-1780: a pick under the 20% chip is raised to it and never called a strong offer", async () => {
    const price = 5000;
    const chip = offerChipCents(price, Math.max(...OFFER_CHIP_PERCENTS)) as number;
    suggestion.mockResolvedValue({ offerCents: chip - 300, reason: "Similar lamps sold for less." });
    render(wrap(<OfferSuggestion itemId="i3" priceCents={price} onUse={() => {}} />));
    expect(await screen.findByRole("button", { name: `Suggested offer: ${oneItemTotalDollars(chip)}` })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/strong offer/);
    expect(document.body.textContent).not.toContain("Similar lamps");
  });

  it("DEC-119: a pick at or above the chip keeps its own number and reason", async () => {
    const price = 5000;
    suggestion.mockResolvedValue({ offerCents: 4000, reason: "Similar lamps sold for $35." });
    render(wrap(<OfferSuggestion itemId="i4" priceCents={price} onUse={() => {}} />));
    expect(await screen.findByRole("button", { name: `Suggested offer: ${oneItemTotalDollars(4000)}` })).toBeTruthy();
    expect(screen.getByText("Similar lamps sold for $35.")).toBeTruthy();
  });
});

describe("Q5-10 DEC-099 one seller notice for one auto-accept", () => {
  const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
  const flat = (n: string) => blankSqlComments(defs.get(n)?.stmt ?? "").replace(/\s+/g, " ");
  const FILE = /20261221204002_ftu1062_seller_told_when_payment_page_opens\.sql$/; // FTU-1062 restated take_item

  it("the three functions are restated by the new migration (floor)", () => {
    for (const n of ["declutter_take_item", "declutter_make_offer", "declutter_respond_offer"]) {
      // FTU-0875 (20261212190000) restated make_offer and respond_offer verbatim with only the offer notice's words.
      expect(defs.get(n)?.file).toMatch(n === "declutter_take_item" ? FILE : /20261212190000_ftu0875_offer_notices_match_the_buttons\.sql$/);
      expect(flat(n).length).toBeGreaterThan(3000);
    }
  });

  it("take_item skips only the seller's 'Someone's buying your item' under declutter.auto_accept", () => {
    const take = flat("declutter_take_item");
    expect(take).toContain("IF coalesce(current_setting('declutter.auto_accept', true), '') <> 'on' THEN PERFORM public.declutter_notice_ref(v_line); -- Q2659".replace(" -- Q2659", ""));
    // The buyer's 'Reserved for you' notice is outside that gate.
    const buyerAt = take.indexOf("'Reserved for you: check out in 24 hours'");
    const gateAt = take.indexOf("declutter.auto_accept");
    expect(buyerAt).toBeGreaterThan(0);
    expect(buyerAt).toBeLessThan(gateAt);
    expect(take.slice(gateAt)).toContain("'Someone''s buying your item'");
  });

  it("make_offer and the buyer-takes-her-counter path set the flag around take_item and keep one notice that says 24 hours", () => {
    const make = flat("declutter_make_offer");
    const resp = flat("declutter_respond_offer");
    expect(make).toContain("PERFORM set_config('declutter.auto_accept', 'on', true); PERFORM public.declutter_take_item(p_item_id, v_uid, v_charge, 'offer', v_id); PERFORM set_config('declutter.auto_accept', 'off', true);");
    expect(resp).toContain("PERFORM set_config('declutter.auto_accept', CASE WHEN v_side = 'seller' AND v_uid = o.buyer_id THEN 'on' ELSE 'off' END, true); PERFORM public.declutter_take_item(");
    expect(resp).toContain("PERFORM set_config('declutter.auto_accept', 'off', true);");
    for (const body of [make, resp]) {
      expect(body).toContain("They have 24 hours to pay.");
      expect(body).toContain("The buyer has 24 hours to pay.");
    }
  });
});

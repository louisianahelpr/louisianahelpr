/**
 * Fix queue 12-03, Q4-30 DEC-090 (screens half): the offer, bundle and trade screens a Spanish reader sees carry no
 * English. Each screen is rendered twice: in English (the detector must find English, so it is not vacuous) and in
 * Spanish (it must find none). Covers OfferSuggestion, HoldChecking, ReservedForYou, YourOfferBox, BundleAsk,
 * BundleRequestsSection (both sides), DeclutterTradesPrompt, BundleLine, BundleSaveBox, bundleLabel,
 * tradeStatusWords and whenWords.
 *
 * @mutate src/components/declutter/OfferSuggestion.tsx | {t("dof.sug.finding")} | Finding a fair offer…
 * @mutate src/components/declutter/DeclutterYourOffer.tsx | {t(sellerAnswered ? "dof.yo.sellerAnswered" : "dof.yo.yourOffer")} | {sellerAnswered ? "The seller answered" : "Your offer"}
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | {t("dof.bq.askedFor", { n: r.items.length })} | You asked for {r.items.length} items.
 * @mutate src/components/declutter/DeclutterTradesPrompt.tsx | {t("dsl.tp.head")} | Turn on trades for all your listings?
 * @mutate src/components/declutter/DeclutterBundleRow.tsx |         {t("dof.bs.head")} |         Bundle and save
 * @mutate src/lib/declutter/bundleRequest.ts | getLang() === "es" ? "es-US" : "en-US" | "en-US"
 * @mutate src/lib/declutter/trades.ts | return word("dsl.ts.declined", "Declined. Nothing changed hands."); | return "Declined. Nothing changed hands.";
 * @mutate src/lib/declutter/bundle.ts | return wordInLang("dof.bl.label", `Buy 2+, get ${percent}% off`, { percent }); | return `Buy 2+, get ${percent}% off`;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const suggestion = vi.fn();
const bundleRows = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("@/lib/declutter/aiReply", () => ({ requestSuggestedOffer: (...a: unknown[]) => suggestion(...a) }));
vi.mock("@/lib/declutter/tradesPrompt", () => ({
  tradesPromptKey: (id: string) => ["declutter", "trades-prompt", id],
  fetchTradesPromptDue: async () => true,
  answerTradesPrompt: vi.fn(),
}));
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundleRequest")>()),
  fetchBundleRequests: (...a: unknown[]) => bundleRows(...a),
}));

const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { OfferSuggestion } = await import("@/components/declutter/OfferSuggestion");
const { HoldChecking, ReservedForYou, YourOfferBox } = await import("@/components/declutter/DeclutterYourOffer");
const { BundleAsk, BundleRequestsSection } = await import("@/components/declutter/DeclutterBundleRequests");
const { DeclutterTradesPrompt } = await import("@/components/declutter/DeclutterTradesPrompt");
const { BundleLine, BundleSaveBox } = await import("@/components/declutter/DeclutterBundleRow");
const { bundleLabel } = await import("@/lib/declutter/bundle");
const { tradeStatusWords } = await import("@/lib/declutter/trades");
const { whenWords, buyerStatusWords, bundleItemChip } = await import("@/lib/declutter/bundleRequest");
type CartLine = import("@/lib/declutter/api").CartLine;
type MyOffer = import("@/lib/declutter/api").MyOffer;
type DeclutterItem = import("@/lib/declutter/api").DeclutterItem;
type BundleRequest = import("@/lib/declutter/bundleRequest").BundleRequest;

/** English words the old hard-coded lines used. Spanish fixtures (titles, names) use none of them. */
const ENGLISH = /\b(the|you|your|offer|seller|buyer|items?|pick|pickup|checkout|check out|answer|trades?|accept(ed)?|decline(d)?|bundle|take|back|waiting|asked|several|reserved|paid|choose|turn on|listings?|cash|strike|sold|meanwhile|cart|charged|nothing|more|together|payment|save|see|finding|fair|suggested|change|checking|done|closed|ended)\b/i;
const englishIn = (text: string) => ENGLISH.exec(text)?.[0] ?? null;

const SOON = new Date(Date.now() + 20 * 3600_000).toISOString();
const line = (over: Partial<CartLine>) => ({
  line_id: "l1", item_id: "i1", item_title: "Lámpara", my_side: "buyer", seller_id: "s1", price_cents: 1500, status: "in_cart",
  checkout_by: SOON, order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: false,
  source: "offer", ...over,
}) as unknown as CartLine;
const offer = (awaiting: "buyer" | "seller") => ({
  offer_id: "o1", item_id: "i1", item_title: "Lámpara", my_side: "buyer", amount_cents: 1200, awaiting, status: "open",
  respond_by: SOON, counter_count: 0, current_price_cents: 1500,
}) as unknown as MyOffer;
const item = (id: string, title: string) => ({ id, seller_id: "s1", title, status: "live", current_price_cents: 1000 }) as unknown as DeclutterItem;
const request = (status: BundleRequest["status"], outcome: "accepted" | null = null): BundleRequest => ({
  id: `r-${status}`, buyer_id: "b1", seller_id: "s1", status, respond_by: SOON, created_at: SOON, closed_at: null,
  items: [
    { item_id: "i1", price_cents: 1000, outcome, title: "Lámpara", line_status: outcome ? "in_cart" : null, checkout_by: outcome ? SOON : null },
    { item_id: "i2", price_cents: 800, outcome: outcome ? "unavailable" : null, title: "Silla" },
  ],
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

/** The screens, each drawn on its own; returns each one's visible text plus its aria-labels. */
async function screens(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const take = async (name: string, ui: ReactNode, ready?: () => Promise<unknown>, act?: () => void) => {
    const r = wrap(ui);
    if (ready) await ready();
    if (act) act();
    const labels = [...r.container.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")).join(" ");
    out[name] = `${r.container.textContent ?? ""} ${labels}`;
    r.unmount();
  };
  suggestion.mockReturnValueOnce(new Promise(() => undefined));
  await take("OfferSuggestion loading", <OfferSuggestion itemId="a" priceCents={2000} onUse={() => undefined} />);
  suggestion.mockResolvedValueOnce({ offerCents: 500, reason: "" });
  await take("OfferSuggestion", <OfferSuggestion itemId="b" priceCents={2000} onUse={() => undefined} />, () => screen.findByRole("button"));
  await take("HoldChecking", <HoldChecking />);
  await take("ReservedForYou offer", <ReservedForYou line={line({})} free={false} />);
  await take("ReservedForYou buy", <ReservedForYou line={line({ source: "buy" } as Partial<CartLine>)} free={false} />);
  await take("ReservedForYou free", <ReservedForYou line={line({ price_cents: 0, source: "buy" } as Partial<CartLine>)} free />);
  await take("ReservedForYou trade", <ReservedForYou line={line({ price_cents: 0, source: "swap" } as Partial<CartLine>)} free={false} />);
  await take("YourOfferBox waiting", <YourOfferBox offer={offer("seller")} onChange={() => undefined} />);
  await take("YourOfferBox answered", <YourOfferBox offer={offer("buyer")} onChange={() => undefined} />);
  await take("TradesPrompt", <DeclutterTradesPrompt userId="u1" />, () => screen.findByRole("heading"));
  bundleRows.mockResolvedValue([request("open")]);
  await take("BundleRequests seller", <BundleRequestsSection side="seller" userId="s1" />, () => screen.findByRole("heading"));
  bundleRows.mockResolvedValue([request("open"), request("answered", "accepted"), request("declined"), request("expired"), request("withdrawn")]);
  await take("BundleRequests buyer", <BundleRequestsSection side="buyer" userId="b1" />, () => screen.findByRole("heading"));
  bundleRows.mockResolvedValue([]);
  await take("BundleAsk form", <BundleAsk item={item("i1", "Lámpara")} others={[item("i2", "Silla")]} viewerId="b1" />,
    () => screen.findByRole("button"), () => fireEvent.click(screen.getByRole("button")));
  bundleRows.mockResolvedValue([request("open")]);
  await take("BundleAsk open", <BundleAsk item={item("i1", "Lámpara")} others={[item("i2", "Silla")]} viewerId="b1" />,
    () => screen.findByText(/Lámpara|\d/, { selector: "span" }).catch(() => undefined));
  const summary = { count: 3, capped: false, firstName: "Marie", free: false, pickup: true, offer: bundleLabel(10) };
  await take("BundleLine", <BundleLine summary={summary} />);
  await take("BundleLine one free", <BundleLine summary={{ ...summary, count: 1, free: true, offer: null }} />);
  await take("BundleSaveBox", <BundleSaveBox summary={summary} />);
  const statuses = ["accepted", "completed", "declined", "expired", "withdrawn", "voided", "lapsed"] as const;
  out.tradeStatusWords = statuses.flatMap((status) => (["buyer", "seller"] as const).map((my_side) => tradeStatusWords({ status, my_side }))).join(" ");
  out.bundleChips = (["unavailable", "not_picked", "accepted"] as const).map((o) => bundleItemChip({ item_id: "x", price_cents: 1, outcome: o, title: null })).join(" ");
  out.buyerStatusWords = [request("open"), request("declined"), request("expired"), request("withdrawn")].map(buyerStatusWords).join(" ");
  return out;
}

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q4-30 DEC-090: offer, bundle and trade screens in Spanish", () => {
  it("DEC-090 in English the detector finds English on every screen (not vacuous)", async () => {
    const all = await screens();
    expect(Object.keys(all).length).toBeGreaterThan(18);
    for (const [name, text] of Object.entries(all)) expect(englishIn(text), `${name}: ${text}`).not.toBeNull();
  });

  it("DEC-090 in Spanish no screen has English left", async () => {
    setLang("es");
    await ensureLangLoaded();
    const all = await screens();
    expect(Object.keys(all).length).toBeGreaterThan(18);
    for (const [name, text] of Object.entries(all)) expect(text.trim().length, name).toBeGreaterThan(0);
    const leaks = Object.entries(all).filter(([, text]) => englishIn(text)).map(([name, text]) => `${name}: "${englishIn(text)}" in ${text}`);
    expect(leaks).toEqual([]);
    expect(all.BundleLine).toContain("Compre 2 o más, 10% de descuento");
  });

  it("DEC-090 the bundle times are written the Spanish way for a Spanish reader", async () => {
    const iso = "2026-12-10T21:15:00Z";
    expect(whenWords(iso)).toMatch(/^Thu,? 3:15\sPM$/);
    setLang("es");
    await ensureLangLoaded();
    expect(whenWords(iso)).toMatch(/^jue/);
    expect(whenWords(iso)).toMatch(/p\.\s?m\./);
  });
});

/**
 * Fix queue 12-03, packet Q5-13 (Declutter: Buy now, cart and checkout). One test per finding, named by its id.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/checkoutSessionExpired.ts |     const { error: retireErr } = await supabase.rpc("declutter_retire_order", { |     const { error: retireErr } = await supabase.rpc("declutter_noop", {
 * @mutate supabase/functions/stripe-webhook/handlers/checkoutSessionExpired.ts | session.expires_at * 1000 <= Date.now() + 5_000 | true
 * @mutate src/components/declutter/DeclutterCheckoutSummary.tsx |           {exact(payCents)} |           {formatPrice(payCents)}
 * @mutate src/components/declutter/DeclutterPaySettling.tsx | t("dbuy.back.held", { by: orderWhen(holdBy) }) | t("dbuy.back.plain")
 * @mutate src/components/declutter/DeclutterReserveSheet.tsx | const mixed = !allFree && buyLines.length > 0 && offerLines.length > 0; | const mixed = false;
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx |   if (getLang() === "es") { |   if (false) {
 * @mutate src/components/declutter/DeclutterSalesWaiting.tsx |                 <ListingThumb row path={l.photo_path ?? undefined} category="other" /> |
 * @mutate src/components/declutter/DeclutterSalesWaiting.tsx |                     variant="outline" |                     variant="ghost"
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";
import { CheckoutPriceSummary } from "@/components/declutter/DeclutterCheckoutSummary";
import { CartHold } from "@/components/declutter/DeclutterReserveSheet";
import { PaySettlingNotice, usePaySettling } from "@/components/declutter/DeclutterPaySettling";
import { giftPayErrorMessage } from "@/components/declutter/DeclutterGiftPicker";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";

vi.mock("@/lib/declutter/funnel", () => ({ trackFunnel: () => undefined }));
vi.mock("@/lib/declutter/bundle",() => ({ fetchBundleRule: async () => null }));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchMyCart: async () => [] }));

// The handler imports Stripe types from esm.sh (Deno), so it loads by path, like q4-128 loads accountPurge:
// the app tsconfig never compiles a Deno file.
const EXPIRED = new URL("../../../supabase/functions/stripe-webhook/handlers/checkoutSessionExpired.ts", import.meta.url).pathname;
const { handleCheckoutSessionExpired } = (await import(/* @vite-ignore */ EXPIRED)) as {
  handleCheckoutSessionExpired: (event: never, ctx: never) => Promise<void>;
};

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
afterEach(() => { cleanup(); __resetLangForTests(); });

function wrap(ui: React.ReactNode, at = "/declutter") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>);
}

function fakeCtx(rpcError: { message: string } | null = null) {
  const rpc = vi.fn(async () => ({ error: rpcError }));
  return { rpc, ctx: { supabase: { rpc }, logStep: vi.fn() } as never };
}
const ev = (expiresInS: number) => ({
  data: { object: { id: "cs_1", expires_at: Math.floor(Date.now() / 1000) + expiresInS, metadata: { kind: "declutter_order", order_id: "o1", buyer_id: "b1" } } },
}) as never;

describe("Q5-13", () => {
  it("DEC-139: a Declutter page that timed out retires its order, so the gift card goes back", async () => {
    const { rpc, ctx } = fakeCtx();
    await handleCheckoutSessionExpired(ev(-30), ctx);
    expect(rpc).toHaveBeenCalledWith("declutter_retire_order", { p_order_id: "o1", p_buyer: "b1", p_session_id: "cs_1" });
  });

  it("DEC-139: a page the app expired itself is left to pay(), and a database error throws so Stripe retries", async () => {
    const a = fakeCtx();
    await handleCheckoutSessionExpired(ev(600), a.ctx);
    expect(a.rpc).not.toHaveBeenCalled();
    const b = fakeCtx({ message: "db down" });
    await expect(handleCheckoutSessionExpired(ev(-30), b.ctx)).rejects.toThrow(/db down/);
  });

  it("FTU-0313: the payment-failed notice names the control that exists", () => {
    const src = readFileSync("supabase/functions/stripe-webhook/handlers/checkoutSessionExpired.ts", "utf8");
    // JOB-117 (b): the notice opens the job's finish link with the details filled in, on any device.
    expect(src).toContain("Tap to try again with another card; your details are filled in.");
    expect(src).toContain("link: checkoutNudgeLink(String(released.id)),");
    expect(src).not.toContain("load your draft");
  });

  it("DEC-149: Total and the Pay label keep their cents", () => {
    render(<CheckoutPriceSummary itemCount={1} itemsCents={2600} discountCents={0} way="pickup_home" wayCents={0} serviceFeeCents={200} taxCents={0} payCents={2800} />);
    expect(document.querySelector("[data-summary-line=total] dd")?.textContent).toBe("$28.00");
    expect([code("src/components/declutter/DeclutterTradeViews.tsx"), code("src/components/declutter/DeclutterPayForSeller.tsx")].join("\n")).toContain('t("dbuy.co.pay", { amount: exact(payButtonCents(split, payCents)) })');
  });

  const line = (id: string, title: string, source: "buy" | "offer", by: string) => ({
    line_id: id, item_id: id, item_title: title, my_side: "buyer", seller_id: "s1", price_cents: 2500, status: "in_cart", checkout_by: by, source,
  }) as never;

  it("DEC-142: a Buy now line and an accepted offer from one seller get one sentence each", () => {
    const buyBy = new Date(Date.now() + 30 * 60_000).toISOString();
    const offerBy = new Date(Date.now() + 24 * 3_600_000).toISOString();
    wrap(<CartHold sellerId="s1" checkoutBy={buyBy} allFree={false} timeLeft="30 min" lines={[line("a", "Lamp", "buy", buyBy), line("b", "Chair", "offer", offerBy)]} />);
    const text = document.querySelector("[data-cart-hold] p:last-child")?.textContent ?? "";
    expect(text).toContain(`Lamp is held for you until ${orderWhen(buyBy).replace(/\.$/, "")}. Not ready? Remove it anytime, no strike.`);
    expect(text).toContain(`Check out Chair by ${orderWhen(offerBy)}. If you don't, you get a strike`);
    expect(text).not.toContain("Check out by");
  });

  it("DEC-142: a cart of one kind keeps its one sentence", () => {
    const by = new Date(Date.now() + 24 * 3_600_000).toISOString();
    wrap(<CartHold sellerId="s1" checkoutBy={by} allFree={false} timeLeft="1 day" lines={[line("b", "Chair", "offer", by)]} />);
    expect(document.querySelector("[data-cart-hold]")?.textContent).toContain("Check out by");
  });

  function Back({ by }: { by?: string }) {
    const s = usePaySettling();
    return <PaySettlingNotice s={s} holdBy={by} />;
  }
  it("DEC-153 / FTU-0781 / FTU-1079: back from Stripe without paying says nothing was charged and how long it is held", async () => {
    const by = new Date(Date.now() + 20 * 60_000).toISOString();
    wrap(<Back by={by} />, "/declutter?view=cart&back=1");
    expect((await screen.findByRole("status")).textContent).toBe(`Not paid. Nothing was charged. It's still held for you until ${orderWhen(by)}.`);
  });

  it("DEC-153: with no checkout left the line is just that nothing was charged", async () => {
    wrap(<Back />, "/declutter?view=cart&back=1");
    expect((await screen.findByRole("status")).textContent).toBe("Not paid. Nothing was charged.");
  });

  it("DEC-153: without ?back=1 there is no line", () => {
    wrap(<Back />, "/declutter?view=cart");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("DEC-143: the server's gift refusals come out in Spanish, and stay the server's words in English", async () => {
    expect(giftPayErrorMessage({ message: "This gift has expired" })).toBe("This gift has expired");
    setLang("es");
    await ensureLangLoaded();
    expect(giftPayErrorMessage({ message: "This gift has expired" })).toBe("Esta tarjeta de regalo venció.");
    expect(giftPayErrorMessage({ message: "Gift not found" })).toBe("Esta tarjeta de regalo no se puede usar aquí. Elija otra, o pague con tarjeta.");
    expect(giftPayErrorMessage({ message: "Your gift covers all but $0.30 of this order, and a card payment has to be at least $0.50. Pick another." })).toContain("$0.30");
    expect(giftPayErrorMessage({ message: "boom" })).toBeNull();
    expect(Object.keys(enDeclBuy).filter((k) => k.startsWith("dbuy.gift.refuse.")).length).toBeGreaterThan(6);
  });

  it("DEC-151 / FTU-1217: the waiting card has a picture, the section heading and an outline Cancel button", () => {
    const src = code("src/components/declutter/DeclutterSalesWaiting.tsx");
    expect(src).toContain("<SectionHeading title={WORDS[kind].heading} />");
    expect(src).toContain('<ListingThumb row path={l.photo_path ?? undefined} category="other" />');
    expect(src).toContain('variant="outline"');
    expect(src).toContain("rounded-[20px]");
    expect(src).not.toMatch(/<h2/);
    expect(enDeclBuy["dbuy.back.plain"]).toBe("Not paid. Nothing was charged.");
  });
});

/**
 * Fix queue 12-03, packet Q1-02 (Shops: buyer places an order). One test per finding, each named by its id.
 * The shop page view (SHO-153, SHO-322) is in q1-02-view.test.tsx and the item editor (SHO-108, SHO-109) in
 * q1-02-editor.test.tsx, each with its own mocks. The SQL behaviour is proved red/green in PGlite:
 *   SHO-068 src/test/pglite/shopsDepositHiddenPickupPrivate.pglite.mjs (SHO068_MIGRATION=skip -> 1 FAIL)
 *   SHO-108 src/test/pglite/shopsServiceHasNoStock.pglite.mjs (NEW_MIGRATION=skip -> 3 FAIL)
 *   SHO-153 + SHO-322 src/test/pglite/shopsCustomOnlyAndSetup.pglite.mjs (NEW_MIGRATION=skip -> 10 FAIL)
 *   SHO-191 src/test/pglite/shopsReadyDateBoundsTheAnswer.pglite.mjs (NEW_MIGRATION=skip -> 7 FAIL)
 *
 * @mutate src/components/shops/ShopItemsList.tsx | onOrder={orderable && sharesOrder ? setOpenId : undefined} | onOrder={orderable ? goToOrderRow : undefined}
 * @mutate src/components/shops/ShopProfile.tsx | ) : onOrder && (!orderableIds \|\| orderableIds.has(item.id)) && ( | ) : onOrder && (
 * @mutate src/components/shops/ShopProfile.tsx | className="flex min-h-11 w-full items-center text-left text-ds-13 | className="block w-full text-left text-ds-13
 * @mutate src/lib/shops/orders.ts |     const refusal = sentence && !dbCode | const refusal = false
 * @mutate src/lib/shops/orders.ts |     const dbCode = !!code && | const dbCode = false &&
 * @mutate src/lib/shops/orders.ts |     if (code === "23514" && / in the note\. Keep phone numbers/.test(text)) { | if (false) {
 * @mutate src/lib/shops/errors.ts |   if (/does not allow contact details in Shops\.$/.test(message)) return message; |
 * @mutate src/lib/shops/errors.ts |   return words && words !== key ? words : null; |   return null;
 * @mutate src/lib/shops/errors.ts |     return words && words !== key ? words : text; |     return text;
 * @mutate supabase/functions/_shared/noticeEs.ts |       if (tok === "day" \|\| tok === "day2") vals[tok] = dayInSpanish(m[i + 1]); |       if (tok === "day2") vals[tok] = dayInSpanish(m[i + 1]);
 * @mutate supabase/functions/shop-checkout/index.ts |   return json({ error: error.message ?? "refused", code: error.code ?? null, hint: error.hint ?? null }, status); |   return json({ error: error.message ?? "refused", hint: error.hint ?? null }, status);
 * @mutate supabase/migrations/20261228134634_shops_order_clocks_say_what_happens.sql |              AND NOT o.is_digital\n |
 * @mutate supabase/migrations/20261203155133_shops_ready_date_bounds_the_answer.sql |   IF public.shop_local_today() > o.ready_date THEN | IF false THEN
 * @mutate supabase/migrations/20261228132711_shops_no_show_after_a_full_open_day.sql |   IF o.accepted_at >= ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN | IF false THEN
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms } from "@/lib/shops/orders";

const fx = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: fx.invoke } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/DatePickerField", () => ({ DatePickerField: () => <span>date</span> }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({ fetchOrderTerms: vi.fn(), requestOrder: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => "in_person" }));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: async () => ({ delivers: false, fee_cents: 0, radius_miles: 0 }),
}));
vi.mock("@/components/shops/ShopMyStrikes", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportItem: () => null }));

import ShopItemsList from "@/components/shops/ShopItemsList";
import ShopOrderSheet from "@/components/shops/ShopOrderSheet";
import ShopDigitalBuy from "@/components/shops/ShopDigitalBuy";
import { ShopCartProvider } from "@/components/shops/shopCart";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { shopsErrorMessage, SHOPS_ERROR_COPY, SHOPS_ERROR_KEYS } from "@/lib/shops/errors";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { blankComments } from "@/test/helpers/blankNonCode";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
// SHO-386 (Q1-25): the shop chat's block refusal keeps its words with the chat (msg.shop.*), so the keyed table spans both.
const EN_KEYED: Record<string, string> = { ...enShopsBrowse, ...enMessages };
const ES_KEYED: Record<string, string> = { ...esShopsBrowse, ...esMessages };

const DEFS = effectiveDefs(join(process.cwd(), "supabase/migrations"));
/** The live body of a SQL function (comments blanked, whitespace folded). */
const body = (name: string) => {
  const stmt = blankSqlComments(DEFS.get(name)?.stmt ?? "");
  const m = /\bAS\s+\$\w*\$/i.exec(stmt);
  return m ? stmt.slice(m.index).replace(/\s+/g, " ") : "";
};

const item = (id: string, title: string, extra: Partial<ShopItem> = {}) => ({
  id, kind: "made", subtype: "candles", status: "live", title, description: "", price_cents: 2000,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [], ...extra,
}) as unknown as ShopItem;
const TERMS: OrderTerms = {
  cancel_policy: "until_accept", paused: false, open_weekdays: [2, 3, 4, 5, 6], daily_order_cap: null,
  today: "2026-10-19", last_day: "2027-01-17", full_days: [],
};

function shopPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ShopCartProvider>
          <ShopItemsList shopId="s1" reportable orderable />
          <ShopDigitalBuy shopId="s1" />
          <ShopOrderSheet shopId="s1" />
        </ShopCartProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
  Element.prototype.scrollIntoView = vi.fn();
});

describe("SHO-154: the item card's Order opens the item sheet at 1; downloads read Buy", () => {
  it("SHO-154: card Order opens the item sheet with How many at 1 and Add to order live", async () => {
    items.fetchShopItems.mockResolvedValue([item("a", "Fig candle"), item("b", "Tea towel")]);
    shopPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add Tea towel to your order" }));
    const sheet = await screen.findByTestId("shop-item-sheet");
    expect(within(sheet).getByRole("group", { name: "How many Tea towel" }).textContent).toContain("1");
    expect((screen.getByRole("button", { name: "Add to order" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("SHO-154: a sold-out card shows no Order button", async () => {
    items.fetchShopItems.mockResolvedValue([item("a", "Fig candle"), item("b", "Tea towel", { stock_count: 0 })]);
    shopPage();
    await screen.findByRole("button", { name: "Add Fig candle to your order" });
    expect(screen.queryByRole("button", { name: "Add Tea towel to your order" })).toBeNull();
  });

  it("SHO-154: in a download-only shop the card reads Buy and opens that download's billing step", async () => {
    items.fetchShopItems.mockResolvedValue([
      item("d1", "Coloring book", { kind: "digital", subtype: "digital" } as Partial<ShopItem>),
      item("d2", "Recipe cards", { kind: "digital", subtype: "digital" } as Partial<ShopItem>),
    ]);
    shopPage();
    expect(screen.queryByRole("button", { name: /^Add .* to your order$/ })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Buy Recipe cards" }));
    const billing = await screen.findByTestId("shop-digital-billing");
    expect(within(billing).getByRole("heading", { name: "Buy “Recipe cards”" })).toBeTruthy();
    expect(within(billing).getByLabelText("Billing street address")).toBeTruthy();
  });
});

describe("SHO-154: the card title is a full tap target", () => {
  it("SHO-154: the item title button is at least 44px tall (min-h-11)", async () => {
    items.fetchShopItems.mockResolvedValue([item("a", "Fig candle")]);
    shopPage();
    const title = (await screen.findByTitle("Fig candle")) as HTMLButtonElement;
    expect(title.tagName).toBe("BUTTON");
    expect(title.className).toMatch(/\bmin-h-11\b/);
  });
});

describe("SHO-192: shop-checkout refusals reach the buyer in words, never 'Check your connection'", () => {
  const realRequestOrder: typeof import("@/lib/shops/orders").requestOrder = async (args) =>
    (await vi.importActual<typeof import("@/lib/shops/orders")>("@/lib/shops/orders")).requestOrder(args);
  const refuse = (status: number, payload: Record<string, unknown>) =>
    fx.invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(JSON.stringify(payload), { status }) } });
  const send = () => realRequestOrder({
    shopId: "s1", lines: [{ item_id: "a", quantity: 1 }], readyDate: "2026-12-10", note: "text me when ready",
    terms: { cancel_policy: "until_accept" } as never,
  }).then(() => null, (e: unknown) => e);
  const GENERIC = "Couldn’t do that just now. Check your connection and try again.";

  it("SHO-192: the note filter's 23514 sentence becomes the buyer's words about the note", async () => {
    refuse(400, { error: "Off-platform payment intent detected in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.", code: "23514", hint: null });
    const err = await send();
    expect((err as { code?: string }).code).toBe("23514");
    expect(shopsErrorMessage(err)).toBe(enShopsBrowse["shb.ord.noteContactRefusal"]);
    expect(shopsErrorMessage(err)).toMatch(/payment app/);
  });

  it("SHO-192: in Spanish the note refusal and the new refusal codes read in Spanish", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      refuse(400, { error: "Off-platform payment intent detected in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.", code: "23514", hint: null });
      expect(shopsErrorMessage(await send())).toBe(esShopsBrowse["shb.ord.noteContactRefusal"]);
      for (const [code, key] of Object.entries(SHOPS_ERROR_KEYS)) {
        expect(shopsErrorMessage(new Error(code)), code).toBe(ES_KEYED[key]);
        // The RPC path hands the same English line over as userMessage (rpcErrorCopy): it is re-said too.
        expect(shopsErrorMessage({ message: code, userMessage: SHOPS_ERROR_COPY[code] }), code).toBe(ES_KEYED[key]);
      }
    } finally {
      __resetLangForTests();
    }
  });

  it("SHO-192: each Spanish-keyed refusal's English key is exactly the table's line", () => {
    expect(Object.keys(SHOPS_ERROR_KEYS).length).toBeGreaterThan(4);
    for (const [code, key] of Object.entries(SHOPS_ERROR_KEYS)) {
      expect(EN_KEYED[key], code).toBe(SHOPS_ERROR_COPY[code]);
      expect(ES_KEYED[key], code).toBeTruthy();
      expect(ES_KEYED[key], code).not.toBe(EN_KEYED[key]);
    }
    expect(shopsErrorMessage(new Error("ready_date_passed"))).toBe(SHOPS_ERROR_COPY.ready_date_passed);
  });

  it("SHO-192: the note filter's buyer words stay on the order path; a shop's price note or a Helpr's answer keeps the SQL sentence", () => {
    const sql = "Phone number in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.";
    expect(shopsErrorMessage({ code: "23514", message: sql })).toBe(sql);
    expect(shopsErrorMessage(Object.assign(new Error(sql), { code: "23514" }))).not.toBe(enShopsBrowse["shb.ord.noteContactRefusal"]);
  });

  it("SHO-192: database wording (duplicate key, missing function) never reaches the buyer's screen", async () => {
    refuse(409, { error: 'duplicate key value violates unique constraint "x"', code: "23505" });
    const dup = await send();
    expect((dup as { code?: string }).code).toBe("23505");
    expect(shopsErrorMessage(dup)).toBe(GENERIC);
    refuse(404, { error: "Could not find the function public.shops_request_order(p_shop_id) in the schema cache", code: "PGRST202" });
    expect(shopsErrorMessage(await send())).toBe(GENERIC);
    refuse(500, { error: "canceling statement due to statement timeout", code: "57014" });
    expect(shopsErrorMessage(await send())).toBe(GENERIC);
  });

  it("SHO-192: a sentence the server wrote for people (test/live mix, rate limit, unconfirmed email) is shown as it is", async () => {
    const sentence = "This pairs a test account with a real account, so no money can move.";
    refuse(409, { error: sentence, code: "stripe_mode_refused" });
    const err = await send();
    expect(shopsErrorMessage(err)).toBe(sentence);
    expect(shopsErrorMessage(err)).not.toBe(GENERIC);
    refuse(429, { error: "Too many requests. Please wait a minute and try again." });
    expect(shopsErrorMessage(await send())).toBe("Too many requests. Please wait a minute and try again.");
  });

  it("SHO-192: a bare code still maps through the copy, and keeps its hint", async () => {
    refuse(409, { error: "out_of_stock", code: "55000", hint: "Only 2 of 'Pecan pie' left." });
    const err = await send();
    expect((err as Error).message).toBe("out_of_stock");
    expect((err as { hint?: string }).hint).toBe("Only 2 of 'Pecan pie' left.");
  });

  it("SHO-192: shop-checkout sends the code, the copy names payment apps and nothing was charged", () => {
    const fn = readFileSync(join(process.cwd(), "supabase/functions/shop-checkout/index.ts"), "utf8");
    expect(fn).toContain('return json({ error: error.message ?? "refused", code: error.code ?? null, hint: error.hint ?? null }, status);');
    expect(fn).toMatch(/const TRY_AGAIN = "We couldn't open the payment page just now\. Nothing was charged\. Please try again\.";/);
    const mode = readFileSync(join(process.cwd(), "supabase/functions/_shared/stripeMode.ts"), "utf8");
    expect(mode).toContain('mixed_parties: "This pairs a test account with a real account, so no money can move.",');
    const sheet = readFileSync(join(process.cwd(), "src/components/shops/ShopOrderSheet.tsx"), "utf8");
    expect(sheet).toContain('{tr("shb.ord.noteHint", { n: note.length, max: NOTE_MAX })}');
    expect(enShopsBrowse["shb.ord.noteHint"]).toBe("{n}/{max}. Leave out phone numbers, emails, links, payment apps and 'text me'. The shop messages you here.");
    expect(sheet).toMatch(/why === "shop_not_selling" \? tr\("shb\.ord\.shopNotSelling"\)/);
    expect(SHOPS_ERROR_COPY.under_18_to_order).toMatch(/to order from Shops/);
  });

  // @mutate supabase/functions/shop-checkout/index.ts |     console.error("[shop-checkout] error:", error);\n    return json({ error: SERVER_TROUBLE }, 500); |     console.error("[shop-checkout] error:", error);\n    return json({ error: TRY_AGAIN }, 500);
  // @mutate supabase/functions/shop-checkout/index.ts |   if (meErr) return json({ error: SERVER_TROUBLE }, 503); |   if (meErr) return json({ error: TRY_AGAIN }, 503);
  it("SHO-192: 'Nothing was charged' only where a payment page opens before any charge; every other failure makes no money claim", () => {
    const fn = blankComments(readFileSync(join(process.cwd(), "supabase/functions/shop-checkout/index.ts"), "utf8"));
    expect(fn).toMatch(/const SERVER_TROUBLE = "Something went wrong on our end\. Please try again in a minute\.";/);
    expect(fn).not.toMatch(/SERVER_TROUBLE = "[^"]*charged/);
    // Which async function each `error: TRY_AGAIN` sits in.
    const where = new Map<string, number>();
    let current = "";
    for (const line of fn.split("\n")) {
      const head = /^async function (\w+)\(/.exec(line);
      if (head) current = head[1];
      if (/^serve\(/.test(line)) current = "serve";
      if (line.includes("error: TRY_AGAIN")) where.set(current, (where.get(current) ?? 0) + 1);
    }
    expect([...where.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(20);
    expect([...where.keys()].sort()).toEqual(["buyDigital", "order", "payBalance"]);
  });

  it("SHO-192: the money-neutral fallback reaches the shop as written, never 'Nothing was charged'", async () => {
    refuse(500, { error: "Something went wrong on our end. Please try again in a minute." });
    const err = await send();
    expect(shopsErrorMessage(err)).toBe("Something went wrong on our end. Please try again in a minute.");
    expect(shopsErrorMessage(err)).not.toMatch(/Nothing was charged/);
  });
});

describe("SHO-068: a download's buyer never reads the shop's pickup address", () => {
  it("SHO-068: the live shops_order_pickup_address refuses a digital order on the buyer branch", () => {
    const b = body("shops_order_pickup_address");
    expect(b.length).toBeGreaterThan(200);
    const buyer = b.indexOf("o.buyer_id = auth.uid()");
    expect(buyer).toBeGreaterThan(0);
    expect(b.indexOf("AND NOT o.is_digital", buyer)).toBeGreaterThan(buyer);
    expect(DEFS.get("shops_order_pickup_address")?.file).toBe("20261228134634_shops_order_clocks_say_what_happens.sql");
    // SHO-049: the sentence lives in enShopEdit.ts (and Spanish), drawn by the section through its key.
    const copy = readFileSync(join(process.cwd(), "src/components/shops/ShopPickupAddressSection.tsx"), "utf8");
    expect(copy).toContain('{t("sed.pk.help")}');
    expect(readFileSync(join(process.cwd(), "src/lib/i18n/enShopEdit.ts"), "utf8")).toMatch(/"sed\.pk\.help": "[^"]*or once they pay for a preorder/);
  });
});

describe("SHO-191: no order is accepted, charged or called a no-show for a day that is over", () => {
  it("SHO-191: hold, accept and no-show all bound by the ready date; the buyer is told the shorter window", async () => {
    const held = body("shop_mark_order_held");
    // SSH-19 (20261228134844): the shop's closing time on the ready day, not midnight after it.
    expect(held).toContain("LEAST(now() + interval '24 hours', public.shop_day_closes_at(o.shop_id, o.ready_date))");
    expect(held).toContain("'reason', 'ready_date_passed'");
    expect(body("shops_accept_order")).toContain("IF public.shop_local_today() > o.ready_date THEN RAISE EXCEPTION 'ready_date_passed'");
    expect(body("shops_report_no_show")).toContain("IF o.accepted_at >= ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN RAISE EXCEPTION 'accepted_after_ready_date'");
    expect(body("shop_order_sweep")).not.toMatch(/in 24 hours/);
    const { ORDER_HOLD_TEXT } = await vi.importActual<typeof import("@/lib/shops/orders")>("@/lib/shops/orders");
    expect(ORDER_HOLD_TEXT).toContain("or until it closes on your ready date if that's sooner");
    expect(shopsErrorMessage(new Error("ready_date_passed"))).toMatch(/ready date has passed/);
    expect(shopsErrorMessage(new Error("accepted_after_ready_date"))).toMatch(/can't be a no-show/);
  });

  it("SHO-191: the new hold and sweep notices, as the SQL writes them, read in Spanish", () => {
    // Every notice string literal in the two restated bodies, with %s filled the way the SQL fills it.
    const held = body("shop_mark_order_held");
    const sweep = body("shop_order_sweep");
    const lit = (b: string, start: string) => {
      const at = b.indexOf(`'${start}`);
      expect(at, start).toBeGreaterThan(0);
      return b.slice(at + 1, b.indexOf("'", at + 1 + start.length)).replace(/''/g, "'");
    };
    const fill = (tpl: string, ...v: string[]) => v.reduce((s, x) => s.replace("%s", x), tpl);
    const cases: Array<[string, RegExp]> = [
      [lit(held, "Your ready date passed before the shop could answer"), /^Su fecha de entrega pasó/],
      // SHO-244, then SHO-489: the New order notice names the buyer, the items, the shop's amount and the answer-by time.
      [fill(lit(held, "%s ordered %s for %s"), "Ana P.", '2 × "Pralines"', "Thu, Dec 10", "24.00", "Thu", "3:12 PM") + "'s cancelled and the buyer isn't charged.",
        /^Ana P\. pidió 2 × "Pralines" para el jue 10 dic \(\$24\.00 para usted\)\. Acéptelo o rechácelo antes del jue a las 3:12 PM, o se cancela/],
      [fill(lit(held, "Your card is held, not charged. %s has until"), "Fig Tree Bakery", "Thursday, December 10 at 5:00 PM"), /^Su tarjeta queda retenida, no cobrada\. Fig Tree Bakery tiene hasta el jueves,? 10 de diciembre a las 5:00 PM/],
      [fill(lit(held, "Your card is held, not charged. %s has until"), "The shop", "the end of Thursday, December 10"), /\. La tienda tiene hasta/],
      [lit(held, "The shop closed for the day before your payment"), /^La tienda cerró/],
      [fill(lit(held, "Your card is held, not charged. %s has 24 hours"), "The shop"), /\. La tienda tiene 24 horas/],
      [lit(sweep, "The shop did not answer in time"), /^La tienda no respondió a tiempo/],
      [fill(lit(sweep, "You did not answer the order for %s in time"), "December 10"), /^Usted no respondió a tiempo al pedido para el 10 de diciembre/],
    ];
    for (const [english, spanish] of cases) expect(noticeInSpanish(english), english).toMatch(spanish);
    for (const title of ["Order could not go through", "Order not answered", "Order dropped", "New order", "Order sent"]) {
      expect(noticeInSpanish(title), title).not.toBe(title);
    }
  });
});

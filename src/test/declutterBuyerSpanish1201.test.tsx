/**
 * Audit 12-1 #6 (High, declutter-buyer): the buyer's money path (checkout card, Remove, the gift card picker, the order
 * cards' refund / cancelled / ended lines) stayed English in Español. And #42 / #43 (Medium): the Ended row and a
 * one-item checkout line printed the seller's pre-fee price ($25) beside the buyer's one price ($26.95, owner 11-27
 * "one price, fee included"). These render each piece in Spanish and fail on the old English, and pin the prices.
 *
 * @mutate src/components/declutter/BuyingOrders.tsx | case "declined": return t("dbuy.rf.declined"); | case "declined": return "Handed over. The seller said no to your refund.";
 * @mutate src/components/declutter/BuyingOrders.tsx |     if (line.status === "missed") return struck ? `${t("dbuy.end.ranOut")} ${t("dbuy.end.struck")}` : t("dbuy.end.ranOut"); |     if (line.status === "missed") return struck ? `${t("dbuy.end.ranOut")} ${t("dbuy.end.struck")}` : "The time to check out ran out. Nothing was charged.";
 * @mutate src/components/declutter/BuyingOrders.tsx | {buyerPriceLabel(line.price_cents, t("dbuy.co.free"))}</span>} | {itemPriceLabel(line.price_cents)}</span>}
 * @mutate src/components/declutter/DeclutterCartWords.tsx | return lineCount === 1 ? buyerPriceLabel(l.price_cents, freeWord) : itemPriceLabel(l.price_cents); | return itemPriceLabel(l.price_cents);
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx | { value: "", label: t("dbuy.gift.cardOnly") }, | { value: "", label: "Pay by card only" },
 * @mutate src/components/declutter/DeclutterCartRemove.tsx | {t("dbuy.rm.remove")} | Remove
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx | <SheetHero title={t("dhs.haveIt")} /> | <SheetHero title="Do you have it?" />
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx | <li>{free ? t("dhs.ns.bothSidesFree") : t("dhs.ns.bothSidesPaid")}</li> | <li>If they say they were there, Louisiana Helpr looks at both sides.</li>
 * @mutate src/components/declutter/DeclutterOrderBits.tsx | <p className="font-medium text-foreground">{t("dbk.door")}</p> | <p className="font-medium text-foreground">Pickup at the door</p>
 * @mutate src/components/declutter/DeclutterBookingPanel.tsx |       <p data-remind-short="">{movedAlready ? t("dbk.remindShortMoved") : t("dbk.remindShort")}</p> |       <p data-remind-short="">We'll remind you an hour before.</p>
 * @mutate src/components/declutter/SellerDeliveryOrder.tsx | onClick={() => setAsk("notDelivered")}>{t("dsd.notDelivered")}</Button>} | onClick={() => setAsk("notDelivered")}>It wasn't delivered</Button>}
 * @mutate src/components/declutter/DeclutterTabHeads.tsx |   const title = n > 3 ? t("dsl.strike.many", { n }) : t("dsl.sw.strikesNow", { n }); |   const title = n > 3 ? t("dsl.strike.many", { n }) : `You have ${n} of 3 strikes.`;
 * @mutate src/components/declutter/DeclutterProblemForm.tsx | options={shown.map(([r]) => ({ value: r, label: reasonWords(r) }))} /> | options={shown.map(([r, words]) => ({ value: r, label: words }))} />
 * @mutate src/components/declutter/DeclutterProblemForm.tsx | onClick={() => send.mutate()}>{t(send.isPending ? "dpf.sending" : "dpf.send")}</Button> | onClick={() => send.mutate()}>{send.isPending ? "Sending" : "Send"}</Button>
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLang, ensureLangLoaded, __resetLangForTests, t } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { EndedLine, refundStanding } from "@/components/declutter/BuyingOrders";
import { DeclutterGiftPicker, giftSplitWords } from "@/components/declutter/DeclutterGiftPicker";
import { RemoveFromCart } from "@/components/declutter/DeclutterCartRemove";
import { cartLinePriceLabel } from "@/components/declutter/DeclutterTradeViews";
import { buyerPriceLabel } from "@/components/declutter/BuyerPrice";
import type { CartLine } from "@/lib/declutter/api";
import { ProblemForm } from "@/components/declutter/DeclutterProblemForm";
import { PROBLEM_REASONS } from "@/components/declutter/problemReasons";
import { GotItSheet, NoShowSheet, PickedUpSheet } from "@/components/declutter/DeclutterHandoverSheets";
import { DoorPickupTips } from "@/components/declutter/DeclutterOrderBits";
import { BookedTimeLine } from "@/components/declutter/DeclutterBookedTimeLine";

const line: CartLine = {
  line_id: "l1", item_id: null, item_title: "Picture frame set", my_side: "buyer", seller_id: "s1", price_cents: 2000,
  status: "missed", checkout_by: "2026-11-14T00:00:00Z", order_id: null, order_status: null, handover: null,
  premium_cents: null, total_cents: null, porch_ok: false, closed_at: "2026-11-15T17:00:00Z",
};

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ul><EndedLine line={line} /><EndedLine line={{ ...line, line_id: "l2", source: "swap" }} /></ul>
      <RemoveFromCart line={{ line_id: "l1", item_title: "Oak chair" }} />
      <DeclutterGiftPicker gifts={[{ id: "g1", amountCents: 1000, expiresAt: null } as never]} value={null} onChange={() => {}} split={null} error={null} />
    </QueryClientProvider>,
  );

const ENGLISH = ["The time to check out ran out", "A pickup wasn't chosen", "Trade offer", "Remove", "Use my $10 gift card", "Pay by card only", "Gift card"];

describe("the buyer's checkout and order cards follow the member's language, at the one buyer price (audit 12-1 #6, #42, #43)", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("every new dbuy.co/rm/gift/rf/cx/end word has its Spanish twin, and es.ts carries it", () => {
    const keys = (Object.keys(enDeclBuy) as (keyof typeof enDeclBuy)[]).filter((k) => /^(dbuy\.(co|rm|gift|rf|cx|end)|dpf|dhs|dbk|dsd|dso|dns)\./.test(k));
    expect(keys.length).toBeGreaterThan(70);
    for (const k of keys) {
      expect(es[k], k).toBe(esDeclPanels[k]);
      // "Pago {n}" etc. differ; only a word identical in both languages would be suspect.
      expect(esDeclPanels[k], `${k} still English`).not.toBe(enDeclBuy[k]);
    }
  });

  it("#42: the Ended row shows the buyer's fee-included price, not the seller's $20", () => {
    const { container } = render(<ul><EndedLine line={line} /></ul>);
    const text = container.textContent ?? "";
    expect(buyerPriceLabel(2000)).not.toBe("$20");
    expect(text).toContain(buyerPriceLabel(2000));
    expect(text).not.toMatch(/\$20(?![.\d])/);
  });

  it("#43: a one-item checkout line is the fee-included price; 2+ items keep the item price (one fee on the total)", () => {
    expect(cartLinePriceLabel({ price_cents: 2500, source: "buy" } as never, 1, "Trade", "Free")).toBe(buyerPriceLabel(2500));
    expect(cartLinePriceLabel({ price_cents: 2500, source: "buy" } as never, 1, "Trade", "Free")).not.toBe("$25");
    expect(cartLinePriceLabel({ price_cents: 2500, source: "buy" } as never, 2, "Trade", "Free")).toBe("$25");
    expect(cartLinePriceLabel({ price_cents: 0, source: "swap" } as never, 1, "Intercambio", "Gratis")).toBe("Intercambio");
    expect(cartLinePriceLabel({ price_cents: 0, source: "buy" } as never, 1, "Trade", "Gratis")).toBe("Gratis");
  });

  it("English: the old words", () => {
    const { container } = show();
    for (const w of ENGLISH) expect(container.textContent, w).toContain(w);
    expect(refundStanding("declined")).toBe("Handed over. The seller said no to your refund.");
    expect(giftSplitWords(null)).toBe("Your gift card pays first. What's left goes on your card.");
  });

  it("Spanish: no English line is left", async () => {
    setLang("es");
    await ensureLangLoaded();
    const { container } = show();
    const text = container.textContent ?? "";
    for (const w of ENGLISH) expect(text, w).not.toContain(w);
    for (const w of ["Se acabó el tiempo para pagar", "No se eligió una recogida", "Oferta de intercambio", "Quitar", "Usar mi tarjeta de regalo de $10", "Pagar solo con tarjeta", "Tarjeta de regalo"]) {
      expect(text, w).toContain(w);
    }
    // Dates in Spanish ("15 nov"), not "Nov 15".
    expect(text).not.toMatch(/Nov\s15/);
    expect(refundStanding("declined")).toBe("Entregado. El vendedor rechazó su reembolso.");
    expect(refundStanding("agreed", false, { refund_cents: 2000, refund_status: "succeeded" } as never)).toBe("Reembolso parcial: $20 de vuelta a usted."); // FTU-1155: a part refund may go back to a gift balance
    expect(giftSplitWords(null)).toBe("Su tarjeta de regalo paga primero. Lo que falte va a su tarjeta.");
  });

  it("the Report a problem form: English keeps PROBLEM_REASONS' words; Spanish has none of them", async () => {
    const form = () => render(
      <QueryClientProvider client={new QueryClient()}>
        <ProblemForm orderId="o1" side="buyer" stage="delivery" open />
        <ProblemForm orderId="o2" side="seller" stage="waiting" open />
      </QueryClientProvider>,
    );
    const words = [...new Set([...PROBLEM_REASONS.buyer.delivery, ...PROBLEM_REASONS.seller.waiting].map(([, w]) => w))];
    expect(words.length).toBeGreaterThan(5);
    const english = [...words, "What went wrong?", "Tell us what happened", "Send", "Not now", "Pick what went wrong."];
    let text = form().container.textContent ?? "";
    for (const w of english) expect(text, w).toContain(w);
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    text = form().container.textContent ?? "";
    for (const w of english) expect(text, w).not.toContain(w);
    for (const w of ["¿Qué salió mal?", "No lo recibí", "El comprador no llegó", "Cuéntenos qué pasó", "Enviar", "Ahora no"]) expect(text, w).toContain(w);
  });

  it("the one-line strike count reads the dictionary (dsl.sw.strikesNow has its Spanish twin)", () => {
    const src = blankComments(readFileSync("src/components/declutter/DeclutterTabHeads.tsx", "utf8"));
    // Q4-34 (DEC-506): past 3 the title says the real number (dsl.strike.many); up to 3 it is still dsl.sw.strikesNow.
    expect(src).toContain('const title = n > 3 ? t("dsl.strike.many", { n }) : t("dsl.sw.strikesNow", { n });');
    expect(src).not.toMatch(/of 3 strikes/);
    expect(es["dsl.sw.strikesNow"]).toBe("Tiene {n} de 3 faltas de Declutter."); // FTUD-170 (M10): names the kind of strike
  });

  it("the handover sheets (Do you have it?, didn't show, picked up) follow the language; role words too", async () => {
    const sheets = () => render(
      <QueryClientProvider client={new QueryClient()}>
        <GotItSheet open onOpenChange={() => {}} orderId="o1" porch={false} who="the seller" pending={false} onConfirm={() => {}} onProblem={() => {}} />
        <NoShowSheet open onOpenChange={() => {}} side="buyer" who="the seller" pending={false} onConfirm={() => {}} />
        <NoShowSheet open onOpenChange={() => {}} side="seller" who="Hallie" pending={false} onConfirm={() => {}} />
        <PickedUpSheet open onOpenChange={() => {}} who="the buyer" pending={false} onConfirm={() => {}} />
      </QueryClientProvider>,
    );
    const english = ["Do you have it?", "ask the seller for a refund", "Something's wrong with it", "I got it", "The seller didn't show?", "Hallie didn't pick up?",
      "we look at both sides", "Report it", "Did the buyer take it?", "Not yet", "Picked up"];
    sheets();
    let text = document.body.textContent ?? "";
    for (const w of english) expect(text, w).toContain(w);
    // #152: the "we" voice, never "Louisiana Helpr looks at both sides".
    expect(text).not.toContain("Louisiana Helpr looks");
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    sheets();
    text = document.body.textContent ?? "";
    for (const w of english) expect(text, w).not.toContain(w);
    for (const w of ["¿Lo tiene?", "pedir que el vendedor le devuelva el dinero si algo está mal. Luego la venta es final y el vendedor recibe el pago", "Algo está mal con el artículo", "Lo recibí", "¿El vendedor no llegó?", "¿Hallie no lo recogió?", "revisamos las dos versiones", "Reportarlo", "¿Se lo llevó el comprador?"]) {
      expect(text, w).toContain(w);
    }
    // A role word never lands after "a" or "de" as "a el" / "de el".
    expect(text).not.toMatch(/\b(a|de) el (vendedor|comprador)\b/);
  });

  it("Details: door tips, the booked time line and the booking panel's words follow the language", async () => {
    const order = { orderId: "o1", side: "buyer", handover: "pickup_home" } as never;
    const bits = () => render(<><DoorPickupTips side="buyer" /><BookedTimeLine order={order} booked="2026-11-11T18:00:00Z" label={t("dbk.pickup")} windowWords={null} /></>);
    const english = ["Before you meet", "Pick a daytime slot.", "Bring someone with you.", "Meet at the door", "(30 minutes)", "Pickup:"];
    let text = bits().container.textContent ?? "";
    for (const w of english) expect(text, w).toContain(w);
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    text = bits().container.textContent ?? "";
    for (const w of english) expect(text, w).not.toContain(w);
    for (const w of ["Antes de encontrarse", "Elija un horario de día.", "Lleve a alguien con usted.", "(30 minutos)", "Recogida:"]) expect(text, w).toContain(w);
    // The booking panel's reminder and buttons read the dictionary (the panel needs a live booking to render).
    const panel = blankComments(readFileSync("src/components/declutter/DeclutterBookingPanel.tsx", "utf8"));
    expect(panel).not.toMatch(/We'll remind you|"Move the |`Move the |"Pick a pickup time"|"Pickup booked\."/);
    expect(es["dbk.remindShort"]).toMatch(/^Le recordaremos una hora antes/);
    expect(es["dbk.missWhat"]).toBe("¿Y si no llego?");
    expect(es["dbk.remind"]).toMatch(/^Si no llega/);
  });

  it("the seller-delivery buyer panel's sheet and buttons read the dictionary; 'we look at both sides' (#152)", () => {
    const src = blankComments(readFileSync("src/components/declutter/SellerDeliveryOrder.tsx", "utf8"));
    expect(src).not.toMatch(/>(It wasn't delivered|I got it|Pick a time|Ask for a new time|Report a problem)<\/Button>/);
    expect(src).not.toMatch(/Louisiana Helpr looks at both sides/);
    expect(src).toContain("const askWords = (ask:");
    expect(enDeclBuy["dsd.notDeliveredWords"]).toMatch(/we look at both sides\.$/);
    expect(es["dsd.notDeliveredQ"]).toBe("¿No se lo entregaron?");
  });

  // Audit 12-1 #6 (round 2): the rest of the seller-delivery panel, its toasts and NewTimePicker read the dictionary;
  // the photo's time is formatted in the reader's language (orderWhen), never a fixed en-US formatter.
  // @mutate src/components/declutter/SellerDeliveryOrder.tsx | toast(r === "booked" ? t("dso.booked") : t("dso.asked")); | toast(r === "booked" ? "Delivery booked." : t("dso.asked"));
  // @mutate src/components/declutter/SellerDeliveryOrder.tsx | {t(current.status === "needs_time" && current.side === "buyer" ? "dso.bookThis" : "dso.askThis")} | {current.status === "needs_time" && current.side === "buyer" ? "Book this time" : "Ask for this time"}
  // @mutate src/components/declutter/SellerDeliveryOrder.tsx | {t("dso.ph.taken", { label, when: orderWhen(at) })} | {label}, taken {new Intl.DateTimeFormat("en-US").format(new Date(at))}
  it("round 2: the seller-delivery panel, its toasts and the new-time picker have no English left in the source", () => {
    const src = blankComments(readFileSync("src/components/declutter/SellerDeliveryOrder.tsx", "utf8"));
    for (const w of ["Delivery booked.", "Handover done.", "Book this time", "Ask for this time", "Accept the new time", "Keep the current time",
      "When the seller arrives", "Deliver to:", "Loading open times", "New delivery day", "the order is cancelled", ", taken ", "en-US"]) {
      expect(src, w).not.toContain(w);
    }
    expect(es["dso.bookThis"]).toBe("Reservar esta hora");
    expect(es["dns.theyDidntShow"]).toBe("No se presentó");
  });
});

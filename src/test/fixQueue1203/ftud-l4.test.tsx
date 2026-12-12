/**
 * Declutter first-time-user audit 12-11, lane L4 (delivery and shipping polish): FTUD-238, 239, 240, 344, 345, 346, 347,
 * 348. One test per finding, tagged with its id. The seller's shipped card (FTUD-240) is also in
 * src/components/declutter/shipOrderPanel.test.tsx, the open delivery card (FTUD-345) in
 * src/components/declutter/declutterDeliveryViews.test.tsx.
 *
 * @mutate src/components/declutter/SellerDeliverySettings.tsx |             if (next) { setDaysOff(next); setNewDay(""); } else setNewDay(e.target.value); |             setNewDay(e.target.value);
 * @mutate src/components/declutter/SellerDeliverySettings.tsx |         <li>{t("lp.sd.note2")}</li> |
 * @mutate src/components/declutter/HelprDeliveryReview.tsx |       <DeliveryTipPanel taskId={taskId} helprFirstName={helprFirstName} bare /> |
 * @mutate src/components/declutter/HelprDeliveryReview.tsx |         {closeDay && <p className="text-ds-13 text-muted-foreground" data-helpr-review-until="">{t("ddw.hr.until", { day: closeDay })}</p>} |
 * @mutate src/components/declutter/HelprDeliveryReview.tsx |   return new Date(at + REVIEW_DAYS * 86_400_000).toLocaleDateString( |   return new Date(at).toLocaleDateString(
 * @mutate src/components/declutter/DeliverVehicleForm.tsx | {t("ddv.v.second", { pay: formatPrice(helprTakeHomeCents(DELIVERY_PRICE_CENTS.xl)) })} | {t("ddv.v.second", { pay: formatPrice(DELIVERY_PRICE_CENTS.xl) })}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactElement } from "react";

const h = vi.hoisted(() => ({ reviewOpen: true, sent: [] as unknown[][] }));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/components/declutter/DeclutterPickupTimes", () => ({ PickupTimesEditor: () => <div data-testid="times-editor" /> }));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/sellerDelivery")>();
  return {
    ...real,
    fetchMySellerDelivery: async () => ({ enabled: true, rate_cents: 1000, free_over_cents: null, radius_miles: 10, windows: [], days_off: [], items_off: [], rules: real.SELLER_DELIVERY_RULES }),
  };
});
vi.mock("@/lib/helprTasks/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/helprTasks/api")>()),
  fetchHelprReviewOpen: async () => h.reviewOpen,
  leaveHelprReview: async (...a: unknown[]) => { h.sent.push(a); },
}));
vi.mock("@/lib/declutter/deliveryTip", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/deliveryTip")>()),
  fetchMyPaidDeliveryTips: async () => [],
}));

import { SellerDeliveryCard } from "@/components/declutter/SellerDeliverySettings";
import { HelprThanksCard } from "@/components/declutter/HelprDeliveryReview";
import { markHelprReviewPrompt, clearHelprReviewPrompt } from "@/lib/declutter/reviewPrompt";
import { dayOffBounds, dayOffLabel } from "@/lib/declutter/daysOff";
import { DELIVERY_PRICE_CENTS, helprTakeHomeCents } from "@/lib/declutter/delivery";
import { sellerPayoutRule } from "@/lib/declutter/sellerPayoutRule";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclShip } from "@/lib/i18n/enDeclShip";
import { esDeclShip } from "@/lib/i18n/esDeclShip";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES, withDeclutterShippingEs } from "@/pages/info/helpCenter/helpCenterContentEs";
import { withDeclutterShipping } from "@/pages/info/declutterShippingCopy";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const show = (ui: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const declutterText = (sections: { topic: string; items: { a: string }[] }[]) =>
  sections.filter((s) => s.topic === "Declutter").flatMap((s) => s.items.map((i) => i.a)).join("\n");

beforeEach(() => {
  h.reviewOpen = true;
  h.sent = [];
  clearHelprReviewPrompt("t1");
});

describe("FTUD L4: delivery and shipping polish", () => {
  it("FTUD-238: Help's \"Shipping isn't offered\" follows the shipping switch, in English and Spanish", () => {
    // Off: the not-offered sentence stays (still true for everyone the switch is off for).
    expect(declutterText(FAQ_SECTIONS)).toContain("Shipping isn't offered.");
    // On: it is replaced, so Help never says both.
    expect(declutterText(withDeclutterShipping(FAQ_SECTIONS))).not.toContain("Shipping isn't offered.");
    const esOff = declutterText(FAQ_SECTIONS_ES);
    const esOn = declutterText(withDeclutterShippingEs(FAQ_SECTIONS_ES));
    expect(esOn).not.toBe(esOff);
    expect(esOn.length).toBeGreaterThan(esOff.length);
    expect(code("src/pages/info/HelpCenter.tsx")).toContain("shippingOn ? withDeclutterShipping(FAQ_SECTIONS) : FAQ_SECTIONS");
  });

  it("FTUD-239: the Deliver tab's address line says when each address comes, in one plain sentence", () => {
    expect(enDeclDeliver["ddw.addresses"]).toBe("You get the pickup address when you accept, and the drop-off 2 hours before pickup (right away once you've finished a delivery).");
    expect(esDeclDeliver["ddw.addresses"]).toBe("Recibe la dirección de recogida cuando acepta, y la de entrega 2 horas antes de la recogida (enseguida si ya terminó una entrega).");
  });

  it("FTUD-240: the seller's shipped card says Mark as packed, and a cancelled label says what to do next", () => {
    expect(enDeclShip["ship.packed"]).toBe("Mark as packed");
    expect(esDeclShip["ship.packed"]).toBe("Marcar como empacado");
    expect(enDeclShip["ship.voided"]).toMatch(/Don't ship it\. Keep the item; the buyer gets their money back\.$/);
    expect(esDeclShip["ship.voided"]).toMatch(/No la envíe\. Quédese con el artículo/);
    const panel = code("src/components/declutter/ShipOrderPanel.tsx");
    expect(panel).toContain("onClick={() => void openExternalUrl(trackingUrl(l.service, l.tracking_code as string))} data-seller-track=\"\"");
  });

  it("FTUD-344: the seller delivery fine print is three bullets, and picking a day off adds it in one step", async () => {
    expect(enListingParts["lp.sd.note3"]).toBe(sellerPayoutRule("seller_delivery"));
    expect(esListingParts["lp.sd.note1"]).toBeTruthy();
    expect(esListingParts["lp.sd.note2"]).toBeTruthy();
    expect(esListingParts["lp.sd.note3"]).toBeTruthy();
    show(<SellerDeliveryCard />);
    fireEvent.click(await screen.findByRole("button", { name: /I can deliver/ }));
    const note = (await screen.findByText(enListingParts["lp.sd.note1"])).closest("[data-sd-signup-note]") as HTMLElement;
    expect(note.tagName).toBe("UL");
    expect(within(note).getAllByRole("listitem")).toHaveLength(3);
    // One step: the picked date is on the list at once, with no Add button to press.
    expect(screen.queryByRole("button", { name: /Add day off/ })).toBeNull();
    const day = dayOffBounds().min;
    fireEvent.change(document.getElementById("sd-day-off") as HTMLInputElement, { target: { value: day } });
    expect(await screen.findByText(dayOffLabel(day))).toBeInTheDocument();
    expect((document.getElementById("sd-day-off") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Pick a date and it's added.")).toBeInTheDocument();
    // A day the rule refuses is not added (and stays in the box to change).
    fireEvent.change(document.getElementById("sd-day-off") as HTMLInputElement, { target: { value: "2020-01-01" } });
    expect(screen.queryByText(dayOffLabel("2020-01-01"))).toBeNull();
  });

  it("FTUD-345: the open delivery card's trip link says Add more stops, and its pay rules sit behind How payment works", () => {
    expect(enDeclDeliver["ddw.open.ways"]).toBe("Add more stops on this trip");
    expect(esDeclDeliver["ddw.open.ways"]).toBe("Agregar más paradas a este viaje");
    expect(enDeclDeliver["ddw.open.howPay"]).toBe("How payment works");
    expect(esDeclDeliver["ddw.open.howPay"]).toBe("Cómo funciona el pago");
    const row = code("src/components/declutter/DeliverOpenTaskRow.tsx");
    expect(row).toContain('{showPayRules && <p className="text-ds-12 text-muted-foreground">{tl("ddw.open.paidWhen")}</p>}');
    expect(row).not.toContain('tl("ddw.open.carrying")');
  });

  it("FTUD-346: the raise line says the Helpr gets all of it, which is what the server does (fee on the original pay only)", () => {
    expect(enDeclDeliver["ddw.raise.added"]).toBe("Added to the Helpr's pay (they get all of it)");
    expect(esDeclDeliver["ddw.raise.added"]).toBe("Se agrega al pago del Helpr (recibe todo)");
    const paid = blankSqlComments(effectiveDefs(resolve(ROOT, "supabase/migrations")).get("declutter_delivery_raise_paid")?.stmt ?? "");
    expect(paid.length, "declutter_delivery_raise_paid exists").toBeGreaterThan(200);
    expect(paid).toContain("SET pay_cents = pay_cents + r.raise_cents,");
    expect(paid).toContain("fee_cents = public.helpr_task_fee_cents(pay_cents - raised_cents),");
  });

  it("FTUD-347: after I got it, one card holds the stars, the date rating closes, and the optional tip", async () => {
    markHelprReviewPrompt("t1");
    show(<HelprThanksCard taskId="t1" helprFirstName="Yusef" confirmedAt="2026-12-11T18:00:00Z" />);
    const heading = await screen.findByText("How was Yusef's delivery?");
    const card = heading.closest("[data-helpr-thanks]") as HTMLElement;
    expect(card).not.toBeNull();
    expect(within(card).getByText("You can rate until Dec 25.")).toBeInTheDocument();
    expect(await within(card).findByText("Add a tip for Yusef?")).toBeInTheDocument();
    // One card: the review and the tip draw no rules of their own.
    expect(card.querySelectorAll(".border-t")).toHaveLength(0);
    fireEvent.click(within(card).getAllByRole("radio")[4]);
    fireEvent.click(within(card).getByRole("button", { name: "Send rating" }));
    await waitFor(() => expect(h.sent).toEqual([["t1", 5]]));
    expect(await screen.findByText("Thanks for rating Yusef. It shows in their stars on Dec 25.")).toBeInTheDocument();
    expect(esDeclDeliver["ddw.hr.until"]).toBe("Puede calificar hasta el {day}.");
    expect(esDeclDeliver["ddw.hr.showsOn"]).toBe("Gracias por calificar a {who}. Aparece en sus estrellas el {day}.");
  });

  it("FTUD-348: one Online label, a plain drop-off time, and the extra large pay shown for a second person", () => {
    // The card's title no longer repeats the switch ("Online for deliveries", the same as the header pill).
    expect(enDeclDeliver["ddw.on.title"]).toBe("Get new deliveries as they come in");
    expect(esDeclDeliver["ddw.on.title"]).toBe("Reciba entregas nuevas en cuanto llegan");
    expect(enDeclDeliver["ddw.on.switch"]).toBe("Online for deliveries");
    expect(enDeclDeliver["ddw.route.dropAbout"]).toBe("Drop off about {time} on this route");
    expect(esDeclDeliver["ddw.route.dropAbout"]).toBe("Entregar a eso de las {time} en esta ruta");
    // "before it confirms itself" was already gone (ddw.v.buyerDelivered says "After that the sale finishes on its own").
    expect(enDeclDeliver["ddw.v.buyerDelivered"]).not.toMatch(/confirms itself/);
    expect(enDeclSell["ddv.v.second"]).toBe("I can bring a second person for extra large items. That delivery pays {pay}, and you share it with them.");
    expect(esDeclSell["ddv.v.second"]).toContain("Esa entrega paga {pay}");
    // $50 less the Helpr fee (5% + 70c), rounded down: $46 (OWN-5's flat price).
    expect(helprTakeHomeCents(DELIVERY_PRICE_CENTS.xl)).toBe(4600);
    expect(code("src/components/declutter/DeliverVehicleForm.tsx")).toContain('{t("ddv.v.second", { pay: formatPrice(helprTakeHomeCents(DELIVERY_PRICE_CENTS.xl)) })}');
  });
});

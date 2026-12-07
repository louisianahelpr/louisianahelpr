/**
 * Fix queue 1203, packet Q3-42 (Declutter: browse, search, filters, map and saved searches; refunds).
 *
 * DEC-003 / FTU-0704 / FTU-1063: with no miles (every guest, a member with no location) a card showed only a title and a
 * price, though every item carries its town (area_label). The card now names the town in the distance's slot, and
 * Browse says where ZIP/saved/parish miles are counted from, with Change.
 * DEC-035 / FTU-0209: the save-search sheet said "Follows Wanted matches in your notification settings".
 * DEC-230 / FTU-0824: the refund, return, seller-side, check-window, cancelled and return-label panels were English
 * inside an order card that is otherwise Spanish.
 * DEC-270 / FTU-0815 (email): src/test/fixQueue1203/q3-42.edge.test.ts.
 *
 * @mutate src/components/declutter/DeclutterItemCard.tsx |   const town = away ? null : item.area_label?.trim() \|\| null; |   const town = null as string \| null;
 * @mutate src/components/declutter/DeclutterMilesFrom.tsx |   if (origin.status !== "ready" \|\| origin.source === "device" \|\| ask.fromSavedSearch === true) return null; |   return null;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | <DeclutterMilesOrigin ask={ask} onChange={() => setFiltersOpen(true)} /> |
 * @mutate src/components/savedSearches/SaveSearchSheet.tsx | {section === "declutter" ? t("srch.ss.appDecl") : t("srch.ss.appJobs")} | {section === "declutter" ? "Follows Wanted matches in your notification settings" : "Follows New job alerts in your notification settings"}
 * @mutate src/components/declutter/DeclutterRefundSellerSide.tsx | className="block text-xs font-medium">{t("drf.side.why")}</label> | className="block text-xs font-medium">Why? (optional)</label>
 * @mutate src/components/declutter/BuyerCheckWindow.tsx | <p className="text-ds-12 text-muted-foreground">{t("drf.check.final")}</p> | <p className="text-ds-12 text-muted-foreground">After that the sale is final and the seller is paid.</p>
 * @mutate src/components/declutter/ReturnLabelPanel.tsx | <p className="text-ds-14 font-semibold">{t("drt.label.sendBack")}</p> | <p className="text-ds-14 font-semibold">Send the item back</p>
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | label: t("drf.full"), | label: "Refund in full",
 * @mutate src/lib/declutter/refundRequests.ts |   get buyer(): string { return t("drf.inFull.buyer"); }, |   get buyer(): string { return "Refunded in full to your card."; },
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";
import { __resetLangForTests, ensureLangLoaded, setLang, t } from "@/lib/i18n/language";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import "@/lib/i18n/enSearch";
import "@/lib/i18n/enNotifPrefs";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";
import type { OriginAsk } from "@/components/declutter/DeclutterBrowseBar";
import type { DeclutterOrigin } from "@/components/declutter/useDeclutterOrigin";

const state = vi.hoisted(() => ({ view: null as unknown }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, confirmed_by: "auto", picked_up_at: null }),
  handoverPhotoUrl: async (p: string) => `https://unit-test.invalid/${p}`,
  uploadProblemPhoto: async () => "x",
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/refundRequests")>();
  return { ...real, fetchRefundRequestView: async () => state.view };
});

import { ItemCard } from "@/components/declutter/DeclutterItemCard";
import { DeclutterMilesOrigin } from "@/components/declutter/DeclutterMilesFrom";
import { DeclutterRefundPanel } from "@/components/declutter/DeclutterRefundRequest";
import { SellerSideFields } from "@/components/declutter/DeclutterRefundSellerSide";
import { REFUNDED_IN_FULL } from "@/lib/declutter/refundRequests";
import { decidesBy } from "@/lib/declutter/decideBy";

const src = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

afterEach(() => {
  cleanup();
  setLang("en");
  __resetLangForTests();
});

const item = (area: string) => ({
  id: "i1", seller_id: "u2", status: "live", title: "Wooden dresser", category: "furniture", condition_stars: 4,
  price_cents: 2500, current_price_cents: 2500, area_label: area, area_lat: 30.2, area_lng: -92.0,
}) as never;

const card = (miles: number | null, area = "Lafayette") =>
  render(<MemoryRouter><ItemCard item={item(area)} miles={miles} approximate={false} /></MemoryRouter>).container;

describe("DEC-003 / FTU-0704 / FTU-1063: a card says where the item is with no miles", () => {
  it("FTU-0704 FTU-1063 DEC-003: with no miles the town ends the phone price line and follows the condition from lg", () => {
    const c = card(null);
    const phone = c.querySelector("[data-card-town-phone]");
    expect(phone?.textContent).toBe("Lafayette");
    // Truncates at 45% of the line, below lg only.
    expect(phone?.className).toMatch(/\bmax-w-\[45%\]/);
    expect(phone?.className).toMatch(/\btruncate\b/);
    expect(phone?.className).toMatch(/\blg:hidden\b/);
    const place = c.querySelector("[data-card-place]");
    expect(place?.textContent).toMatch(/· Lafayette$/);
    expect(c.querySelector("[data-card-town]")?.textContent).toBe("Lafayette");
  });

  it("DEC-003: with miles the card keeps the distance and shows no town", () => {
    const c = card(4);
    expect(c.querySelector("[data-card-town-phone]")).toBeNull();
    expect(c.querySelector("[data-card-town]")).toBeNull();
    expect(c.querySelector("[data-card-away-phone]")?.textContent).toMatch(/4 mi/);
  });

  it("DEC-003: a blank area label adds nothing", () => {
    const c = card(null, "  ");
    expect(c.querySelector("[data-card-town-phone]")).toBeNull();
  });

  const at = (source: "device" | "profile" | "zip" | "parish"): DeclutterOrigin => ({ status: "ready", lat: 30.2, lng: -92.0, source, approximate: source !== "device" });
  const ask = (o: Partial<OriginAsk>): OriginAsk => ({ origin: { status: "none", zipOnFile: false }, askDevice: () => {}, asked: false, asking: false, canAskAgain: true, deviceNote: null, zip: "70501", ...o });

  it("DEC-003: Browse says where ZIP, saved and parish miles come from, with Change; nothing for the device", () => {
    const change = vi.fn();
    const zip = render(<DeclutterMilesOrigin ask={ask({ origin: at("zip") })} onChange={change} />);
    expect(zip.container.textContent).toContain("Miles from 70501");
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(change).toHaveBeenCalledTimes(1);
    zip.unmount();
    const saved = render(<DeclutterMilesOrigin ask={ask({ origin: at("profile") })} onChange={change} />);
    expect(saved.container.textContent).toContain("Miles from your saved location");
    saved.unmount();
    const parish = render(<DeclutterMilesOrigin ask={ask({ origin: at("parish") })} onChange={change} />);
    expect(parish.container.textContent).toContain("Miles from your parish's center");
    parish.unmount();
    expect(render(<DeclutterMilesOrigin ask={ask({ origin: at("device") })} onChange={change} />).container.innerHTML).toBe("");
    expect(render(<DeclutterMilesOrigin ask={ask({})} onChange={change} />).container.innerHTML).toBe("");
    expect(src("src/components/declutter/DeclutterBrowseView.tsx")).toContain("<DeclutterMilesOrigin ask={ask} onChange={() => setFiltersOpen(true)} />");
  });
});

describe("DEC-035 / FTU-0209: the save-search sheet says what happens and names the real Settings row", () => {
  it("DEC-035 FTU-0209: the in-app line is plain, names Settings › Notifications › its row, in English and Spanish", () => {
    const sheet = src("src/components/savedSearches/SaveSearchSheet.tsx");
    expect(sheet).not.toContain("Follows Wanted matches");
    expect(sheet).not.toContain("Follows New job alerts");
    expect(sheet).toContain('{section === "declutter" ? t("srch.ss.appDecl") : t("srch.ss.appJobs")}');
    expect(t("srch.ss.appDecl")).toBe("A notice in the app when something new matches. Turn these off in Settings › Notifications › Wanted and saved searches.");
    expect(t("srch.ss.appJobs")).toContain("Settings › Notifications › New job alerts.");
    // The row the line points to is called exactly that.
    expect(t("np.l.declutter_wanted")).toBe("Wanted and saved searches");
    expect(t("np.l.job_matches")).toBe("New job alerts");
    expect(src("src/components/notificationPreferences/constants.tsx")).toContain('label: "Wanted and saved searches", description:');
  });

  it("DEC-035: in Spanish the line and the row name match", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(t("np.l.declutter_wanted")).toBe("Buscados y búsquedas guardadas");
    expect(t("srch.ss.appDecl")).toContain("Ajustes › Notificaciones › Buscados y búsquedas guardadas.");
    expect(t("srch.ss.appJobs")).toContain(`Ajustes › Notificaciones › ${t("np.l.job_matches")}.`);
  });
});

const BASE: RefundRequestView = {
  order_id: "o1", side: "seller", handed_over: true, window_ends_at: "2026-10-24T18:00:00Z",
  can_ask: false, can_report: false, items_cents: 4000, full_refund_cents: 4120, delivery_kept_cents: 0, request: null,
};
const REQ = {
  id: "r1", status: "open" as const, reason: "damaged" as const, note: "La pata está rota.", answer_by: "2026-10-24T18:00:00Z",
  offer_cents: null, offer_answer_by: null, declined_at: null, return_by: null, returned_at: null, report_until: null, refund_cents: null, refund_status: null,
  created_at: "2026-10-23T18:00:00Z",
};
const wrap = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

/** The files DEC-230 names. */
const PANELS = [
  "src/components/declutter/DeclutterRefundRequest.tsx",
  "src/components/declutter/DeclutterRefundReturn.tsx",
  "src/components/declutter/DeclutterRefundSellerSide.tsx",
  "src/components/declutter/BuyerCheckWindow.tsx",
  "src/components/declutter/CancelledOrderNote.tsx",
  "src/components/declutter/ReturnLabelPanel.tsx",
  "src/components/declutter/DeclutterProblemPhotos.tsx",
];

describe("DEC-230 / FTU-0824: the refund and return panels follow the member's language", () => {
  it("DEC-230 FTU-0824: no English sentence is left hard-coded in the panels' code", () => {
    let scanned = 0;
    const hits: string[] = [];
    for (const p of PANELS) {
      const code = src(p);
      scanned += code.length;
      // JSX text of two or more words, or a string/template literal that reads as a sentence or label.
      for (const m of code.matchAll(/>\s*([A-Z][a-z']+(?: [A-Za-z'$?.,()]+)+)\s*</g)) hits.push(`${p}: ${m[1]}`);
      for (const m of code.matchAll(/(["`])([A-Z][a-z']+ [a-z][^"`]*[.?!)]?)\1/g)) hits.push(`${p}: ${m[2]}`);
    }
    expect(scanned).toBeGreaterThan(20000);
    expect(hits).toEqual([]);
    const lib = src("src/lib/declutter/refundRequests.ts") + src("src/lib/declutter/decideBy.ts");
    expect(lib).not.toContain("Refunded in full to your card.");
    expect(lib).not.toContain("This is taking longer than usual");
  });

  it("DEC-230 FTU-0824: every new English key has a Spanish twin that is not English", () => {
    const keys = Object.keys(enDeclRefund) as (keyof typeof enDeclRefund)[];
    expect(keys.length).toBeGreaterThan(150);
    for (const k of keys) {
      expect(esDeclRefund[k], k).toBeTruthy();
      if (!/^(drf\.photo\.n)$/.test(k)) expect(esDeclRefund[k], k).not.toBe(enDeclRefund[k]);
      // Same placeholders on both sides.
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
      expect(vars(esDeclRefund[k]), k).toBe(vars(enDeclRefund[k]));
    }
  });

  it("DEC-230: the seller's answer form, its choices and the seller-side box read in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    state.view = { ...BASE, request: REQ };
    wrap(<DeclutterRefundPanel orderId="o1" who="Nikki" problemForm={null} />);
    await screen.findByText("Pedido de reembolso");
    const panel = document.querySelector("[data-refund-answer]")!;
    expect(panel.textContent).toContain("Devolver todo");
    expect(panel.textContent).toContain("Ofrecer una parte");
    expect(panel.textContent).toContain("No estoy de acuerdo");
    expect(panel.textContent).toContain("Llegó dañado.");
    expect(panel.textContent).toContain('Nikki dice: "La pata está rota."');
    expect(panel.textContent).not.toMatch(/Refund in full|Offer part of it|I don't agree|Send answer|Your payout waits/);
    cleanup();
    wrap(<SellerSideFields id="s" note="" onNote={() => {}} photos={[]} onPhotos={() => {}} disabled={false} />);
    expect(screen.getByText("¿Por qué? (opcional)")).toBeTruthy();
    expect(screen.getByText("Si llega a Louisiana Helpr, esta es su versión.")).toBeTruthy();
    expect(screen.getByText("Agregar una foto")).toBeTruthy();
  });

  it("DEC-230: the buyer's open request, the sold-state line and the decide-by sentence read in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    state.view = { ...BASE, side: "buyer", request: REQ };
    wrap(<DeclutterRefundPanel orderId="o1" who="Nikki" problemForm={null} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancelar mi pedido de reembolso" })).toBeTruthy());
    expect(document.body.textContent).toContain("Si Nikki no contesta para entonces, Louisiana Helpr decide.");
    expect(REFUNDED_IN_FULL.buyer).toBe("Reembolsado completo a su tarjeta.");
    expect(REFUNDED_IN_FULL.seller).toBe("Reembolsado completo al comprador. Usted no recibe pago por esta venta.");
    expect(decidesBy("2026-10-24T18:00:00Z", Date.parse("2026-10-30T00:00:00Z"))).toBe(" Esto está tardando más de lo normal; les escribiremos a los dos.");
    expect(decidesBy("2026-10-24T18:00:00Z", Date.parse("2026-10-23T00:00:00Z"))).toMatch(/^ Por lo general decidimos en 2 días \(antes del .+\)\.$/);
  });

  it("DEC-230: English stays word for word", () => {
    expect(REFUNDED_IN_FULL.buyer).toBe("Refunded in full to your card.");
    expect(decidesBy("2026-10-24T18:00:00Z", Date.parse("2026-10-30T00:00:00Z"))).toBe(" This is taking longer than usual; we'll message you both.");
  });
});

/**
 * Declutter first-time-user audit 12-11 (/Users/lexilombas/.lh-shots/ftu-declutter-1211/findings.md), free giveaways
 * and moderation polish: FTUD-305, 306, 307, 309 (words; the server side is proved by
 * src/test/pglite/ftud309FreeYoursOpensTheOrder.pglite.mjs), 312, 326, 327, 328, 329. FTUD-308 and FTUD-311 are in
 * src/test/freeAskTimePassed.test.tsx and src/test/fixQueue1203/q4-52.test.tsx.
 *
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | {rows.length > 1 && <p className="text-ds-13 text-muted-foreground" data-free-ask-order="">{t("free.orderAsked")}</p>} |
 * @mutate src/components/declutter/DeclutterTabHeads.tsx |       <StrikeHelpLink />\n    </DeclutterNotice> |     </DeclutterNotice>
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const ROWS = [
  { request_id: "r1", requester_id: "u1", display_name: "Ann G.", avg_rating: null, review_count: 0, created_at: "2026-11-01T10:00:00Z", pickup_at: new Date(Date.now() + 26 * 3600e3).toISOString() },
  { request_id: "r2", requester_id: "u2", display_name: "Bo T.", avg_rating: null, review_count: 0, created_at: "2026-11-01T11:00:00Z", pickup_at: new Date(Date.now() + 30 * 3600e3).toISOString() },
];
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchFreeRequestsForItem: vi.fn(async () => ROWS),
  fetchMyActiveStrikes: vi.fn(async () => 3),
  fetchMyActiveStrikeReasons: vi.fn(async () => [
    { reason: "seller_no_show", expires_at: "2027-11-02T12:00:00Z" },
    { reason: "missed_checkout", expires_at: "2027-11-03T12:00:00Z" },
    { reason: "not_picked_up", expires_at: "2027-11-04T12:00:00Z" },
  ]),
}));
import { FreeRequestsForGiver } from "@/components/declutter/DeclutterFreeClaim";
import { StrikeCount } from "@/components/declutter/DeclutterTabHeads";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { declutterRows } from "@/components/notificationPreferences/constants";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { questionAnchor } from "@/lib/helpSuggestions";
import { DECLUTTER_STRIKES_HELP_HREF } from "@/lib/declutter/strikes";

const wrap = (ui: React.ReactNode) =>
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);

describe("FTUD free giveaways", () => {
  it("FTUD-305: going free now says people ask and the giver picks (no 'claim')", () => {
    expect(enListingParts["lp.afNowBody"]).toContain("People nearby can ask for it, and you pick who gets it.");
    expect(enListingParts["lp.afNowBody"]).not.toMatch(/claim/i);
    expect(esListingParts["lp.afNowBody"]).toContain("usted escoge a quién se lo da");
    expect(esListingParts["lp.afNowBody"]).not.toMatch(/reclamar/);
  });

  it("FTUD-306: the dropdown option after 'make it free after' is just 'Never'", () => {
    expect(enListingParts["lp.afNeverOption"]).toBe("Never");
    expect(esListingParts["lp.afNeverOption"]).toBe("Nunca");
  });

  it("FTUD-307: the giver's list says it is in the order they asked, and when each person asked", async () => {
    wrap(<FreeRequestsForGiver item={{ id: "i1" } as never} />);
    await screen.findByText("Bo T.");
    expect(document.querySelector("[data-free-ask-order]")?.textContent).toBe("In the order they asked");
    const asked = [...document.querySelectorAll("[data-free-ask-asked]")].map((e) => e.textContent);
    expect(asked).toHaveLength(2);
    for (const a of asked) expect(a).toMatch(/^Asked: \w{3}, \w{3} \d+, \d+(:\d\d)? [AP]M$/);
  });

  it("FTUD-309: the new 'It's yours' notice reads in Spanish, porch and door", () => {
    expect(noticeInSpanish('"Lamp" is yours. Porch pickup is Sat, Dec 12, 9 AM; the address is in Buying. Nothing is charged.'))
      .toBe('"Lamp" es suyo. La recogida en el porche es el sáb 12 dic, 9 AM; la dirección está en Comprando. No se cobra nada.');
    expect(noticeInSpanish('"Lamp" is yours. Pickup at their door is Sat, Dec 12, 9:30 AM; the address is in Buying. Nothing is charged.'))
      .toBe('"Lamp" es suyo. La recogida en la puerta de su casa es el sáb 12 dic, 9:30 AM; la dirección está en Comprando. No se cobra nada.');
  });

  it("FTUD-312: free-ask notices have a row that names them", () => {
    expect(declutterRows.find((r) => r.key === "declutter_offers")?.label).toBe("Offers and free asks");
    expect(enNotifPrefs["np.l.declutter_offers"]).toBe("Offers and free asks");
    expect(esNotifPrefs["np.l.declutter_offers"]).toBe("Ofertas y pedidos gratis");
  });
});

describe("FTUD moderation", () => {
  it("FTUD-326: Help answers strikes and Not approved, and the strike card links it", async () => {
    const i = FAQ_SECTIONS.find((s) => s.topic === "Declutter")!.items.findIndex((q) => /Declutter strike/.test(q.q));
    expect(i).toBeGreaterThan(-1);
    expect(DECLUTTER_STRIKES_HELP_HREF).toBe(`/help#${questionAnchor("Declutter", FAQ_SECTIONS.find((s) => s.topic === "Declutter")!.items, i)}`);
    expect(FAQ_SECTIONS_ES.find((s) => s.topic === "Declutter")!.items[i].q).toMatch(/falta/);
    wrap(<StrikeCount userId="me" />);
    const link = await screen.findByRole("link", { name: "How strikes work" });
    expect(link.getAttribute("href")).toBe(DECLUTTER_STRIKES_HELP_HREF);
    expect(esDeclSell["dsl.strike.help"]).toBe("Cómo funcionan las faltas");
  });

  it("FTUD-327: a taken-down listing doesn't claim there was a report", () => {
    expect(enDeclutter["decl.help.removed"]).toBe("Taken down by Louisiana Helpr. The reason is below. A removed listing can't come back."); // FTUD H7 (50b03c340b) added the last sentence
    expect(enDeclutter["dsl.hist.removed"]).toBe("Taken down by Louisiana Helpr. Open it to see why.");
    expect(esDeclutter["decl.help.removed"]).not.toMatch(/reporte/);
    expect(esDeclutter["dsl.hist.removed"]).not.toMatch(/reporte/);
  });

  it("FTUD-328: the review state has one name, 'Being checked'", () => {
    expect(enDeclutter["decl.st.pending_review"]).toBe("Being checked");
    expect(enDeclutter["decl.lwn.sent"]).toBe("Being checked");
    expect(enDeclutter["decl.line.pending_review"]).toMatch(/^Being checked\./);
    expect(esDeclutter["decl.st.pending_review"]).toBe("En revisión");
    expect(esDeclutter["decl.lwn.sent"]).toBe("En revisión");
  });

  it("FTUD-329: the seller no-show strike covers pickup, meetup or delivery", () => {
    expect(enDeclSell["dsl.strike.r.seller_no_show"]).toBe("You missed a handover you agreed to (pickup, meetup or delivery).");
    expect(esDeclSell["dsl.strike.r.seller_no_show"]).toMatch(/recogida, encuentro o entrega a domicilio/);
  });
});

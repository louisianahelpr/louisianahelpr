/**
 * DEC-056 (deep audit 12-03): most Declutter item views are guests (179 of 189 in 14 days), and a paid item told a
 * stranger nothing about how buying works. A guest on a paid item now reads three rows: offer or Buy now, paying in
 * the app with the seller paid 24 hours later, and the 24-hour refund window. Members and free items don't see it.
 *
 * @mutate src/components/declutter/DeclutterItemView.tsx |           {!free && canAct && !user && !signedOutOwner && <DeclutterGuestBuyHow offers={it.accepts_offers !== false} />} |
 * @mutate src/components/declutter/DeclutterGuest.tsx |   const rows = [gw(offers ? "g.buyHow.offer" : "g.buyHow.buy"), gw("g.buyHow.pay"), gw("g.buyHow.wrong")]; |   const rows = [gw("g.buyHow.offer")];
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DeclutterGuestBuyHow } from "@/components/declutter/DeclutterGuest";
import { enGuest } from "@/lib/i18n/enGuest";
import { esGuest } from "@/lib/i18n/esGuest";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { blankComments } from "./helpers/blankNonCode";

const show = (offers: boolean) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter><DeclutterGuestBuyHow offers={offers} /></MemoryRouter></QueryClientProvider>,
);

describe("a guest on a paid item reads how buying works (DEC-056)", () => {
  it("three rows under 'How buying works': offer or Buy now, pay in the app, the refund window", () => {
    show(true);
    expect(screen.getByRole("heading", { name: "How buying works" })).toBeTruthy();
    const rows = screen.getAllByRole("listitem").map((l) => l.textContent);
    expect(rows.length).toBeGreaterThan(2);
    expect(rows).toEqual([enGuest["g.buyHow.offer"], enGuest["g.buyHow.pay"], enGuest["g.buyHow.wrong"]]);
  });

  it("an item that takes no offers says Buy now only", () => {
    show(false);
    expect(screen.getAllByRole("listitem")[0].textContent).toBe(enGuest["g.buyHow.buy"]);
  });

  it("the words match the app's payout and refund rules, in English and Spanish", () => {
    expect(enDeclutter["decl.pay.after24"]).toBe("Paid 24 hours after the handover");
    expect(enGuest["g.buyHow.pay"]).toContain("24 hours");
    for (const k of ["g.buyHow.head", "g.buyHow.offer", "g.buyHow.buy", "g.buyHow.pay", "g.buyHow.wrong"] as const) {
      expect(esGuest[k], k).toBeTruthy();
      expect(enGuest[k]).not.toMatch(/—/);
    }
  });

  it("the item page shows it to guests on paid items only", () => {
    const src = blankComments(readFileSync(join(process.cwd(), "src/components/declutter/DeclutterItemView.tsx"), "utf8"));
    expect(src).toContain("{!free && canAct && !user && !signedOutOwner && <DeclutterGuestBuyHow offers={it.accepts_offers !== false} />}");
  });
});

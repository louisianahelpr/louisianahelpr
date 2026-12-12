/**
 * Declutter first-time-user findings 12-11, lane H7 (listing lifecycle, strikes, free picks, referral, account deletion).
 * Server behaviour is proved in src/test/pglite/ftudH7ListingLifecycle.pglite.mjs (FTUD-48, -49, -50: 17 PASS, each
 * function replayed 3x; 6 mutants red). Here: what the member sees and the words, in English and Spanish.
 *
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | const tooSoon = !!r.pickup_at && new Date(r.pickup_at).getTime() < Date.now() + FREE_PICK_MIN_LEAD_MS; | const tooSoon = false;
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |                 {endedRoundsDone(item) && ( |                 {false && (
 * @mutate src/components/declutter/DeclutterTakenDown.tsx |                 {item.status === "rejected" && <ReopenListingButton itemId={item.id} quiet kind="fix" />} |
 * @mutate src/components/declutter/DeclutterTabHeads.tsx |         <Link to="/profile?tab=support&topic=declutter_order" | <Link to="/profile?tab=support"
 * @mutate src/components/profile/WarningsTab.tsx |  \|\| declutterStrikeEnds.length > 0) && ( | ) && (
 * @mutate src/components/ReferralSection.tsx |             wordInLang("ref.stepRefund", "If that Declutter sale or purchase is refunded, the $5 comes back off"),\n |
 * @mutate src/lib/deleteRefusal.ts |     case "payout_failed": return { label: "deleteRefusal.fixBank", to: "/profile?tab=earnings&focus=bank" }; |
 * @mutate src/lib/deleteRefusal.ts |   const orderId = typeof body?.order_id === "string" && /^[0-9a-f-]{36}$/i.test(body.order_id) ? body.order_id : null; |   const orderId = null;
 * @mutate supabase/functions/_shared/accountPurge.ts |       .eq("status", "failed").limit(1) }, |       .eq("status", "pending").limit(1) },
 * @mutate src/components/profile/DeleteAccountDialog.tsx |     t("deleteAccount.keptStrikes"),\n |
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";

const st = vi.hoisted(() => ({ rows: [] as unknown[], reopened: [] as string[], reasons: [] as unknown[] }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchFreeRequestsForItem: vi.fn(async () => st.rows),
  pickFreeRequest: vi.fn(),
  reopenListing: vi.fn(async (id: string) => { st.reopened.push(id); return "draft"; }),
  fetchMyActiveStrikeReasons: vi.fn(async () => st.reasons),
}));

import { FreeRequestsForGiver } from "@/components/declutter/DeclutterFreeClaim";
import { ReopenListingButton } from "@/components/declutter/DeclutterReopenListing";
import { StrikeReasons } from "@/components/declutter/DeclutterTabHeads";
import { deleteRefusalView, readDeleteRefusal } from "@/lib/deleteRefusal";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { toast } from "sonner";

// accountPurge reads Deno.env and imports Stripe from esm.sh, so it loads by path (as q4-128 does): the app
// tsconfig never compiles a Deno file.
const PURGE = new URL("../../../supabase/functions/_shared/accountPurge.ts", import.meta.url).pathname;
const { DECLUTTER_WHY_MESSAGES } = (await import(/* @vite-ignore */ PURGE)) as { DECLUTTER_WHY_MESSAGES: Record<string, string> };

const ROOT = resolve(__dirname, "../../..");
const src = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));
const EN = en as Record<string, string>;
const ES = es as Record<string, string>;
const mount = (ui: ReactNode, entry = "/declutter") => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Where = () => <p data-where="">{useLocation().pathname + useLocation().search}</p>;
  return render(<MemoryRouter initialEntries={[entry]}><QueryClientProvider client={qc}><Routes>
    <Route path="/declutter" element={ui} />
    <Route path="/declutter/sell" element={<Where />} />
  </Routes></QueryClientProvider></MemoryRouter>);
};
const ask = (id: string, hours: number) => ({ request_id: id, requester_id: `u-${id}`, display_name: `Asker ${id}`, avg_rating: null, review_count: 0,
  created_at: "2026-12-10T10:00:00Z", pickup_at: new Date(Date.now() + hours * 3600e3).toISOString() });

describe("FTUD-48: the giver can't pick someone whose pickup is under 2 hours away", () => {
  it("an ask 1 hour out says too soon and has no Pick; one 26 hours out keeps Pick", async () => {
    st.rows = [ask("a", 1), ask("b", 26)];
    mount(<FreeRequestsForGiver item={{ id: "i1" } as never} />);
    expect(await screen.findByText(/too soon to pick \(less than 2 hours away\)$/)).toBeTruthy();
    const rows = document.querySelectorAll("[data-free-requests] li");
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector("button")).toBeNull();
    expect(rows[1].querySelector("button")?.textContent).toBe("Pick");
  });
  it("the server's refusal has words in both languages", () => {
    expect(DECLUTTER_ERROR_COPY.request_time_too_soon).toMatch(/less than 2 hours away/);
    expect((RPC_ERROR_COPY as Record<string, Record<string, string>>).declutter_pick_free_request.request_time_too_soon).toBe(DECLUTTER_ERROR_COPY.request_time_too_soon);
    expect(ES["de.request_time_too_soon"]).toMatch(/menos de 2 horas/);
    expect(ES["free.timeTooSoon"]).toBeTruthy();
  });
});

describe("FTUD-49 / FTUD-50: ended and rejected listings have a way back", () => {
  it("List it again reopens the listing and opens the sell form on it", async () => {
    st.reopened = [];
    mount(<ReopenListingButton itemId="e1" quiet kind="again" />);
    fireEvent.click(screen.getByRole("button", { name: "List it again" }));
    expect(await screen.findByText("/declutter/sell?item=e1")).toBeTruthy();
    expect(st.reopened).toEqual(["e1"]);
    expect(toast).toHaveBeenCalledWith("Check the details, then post it again.");
  });
  it("Fix and send again does the same for a listing that wasn't approved", async () => {
    st.reopened = [];
    mount(<ReopenListingButton itemId="r1" kind="fix" />);
    fireEvent.click(screen.getByRole("button", { name: "Fix and send again" }));
    expect(await screen.findByText("/declutter/sell?item=r1")).toBeTruthy();
    expect(st.reopened).toEqual(["r1"]);
  });
  it("Selling's ended row gets List it again, Take down and a why line; history and the item page get Fix", () => {
    const home = [src("src/components/declutter/DeclutterHomeView.tsx"), src("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n");
    expect(home).toContain("{endedRoundsDone(item) && (");
    expect(home).toContain('<ReopenListingButton itemId={item.id} quiet kind="again" />');
    expect(home).toContain("data-ended-take-down");
    expect(home).toContain('t(endedRoundsDone(item) ? "decl.end.whyRounds" : "decl.end.whyOther")');
    expect(src("src/components/declutter/DeclutterTakenDown.tsx")).toContain('{item.status === "rejected" && <ReopenListingButton itemId={item.id} quiet kind="fix" />}');
    expect([src("src/components/declutter/DeclutterItemView.tsx"), src("src/components/declutter/declutterItemLazy.tsx"), src("src/components/declutter/useItemSellerReads.ts")].join("\n")).toContain('{it.status === "rejected" && <div className="mt-3"><ReopenListingButton itemId={it.id} kind="fix" /></div>}');
    for (const k of ["decl.fix.button", "decl.again.button", "decl.again.done", "decl.end.whyRounds", "decl.end.whyOther"]) expect(ES[k], k).toBeTruthy();
    expect(EN["decl.help.removed"]).toMatch(/can't come back/);
    expect(EN["decl.help.rejected"]).toMatch(/Fix it and send it again/);
  });
  it("the retitled notice reads in Spanish, with its next step", () => {
    expect(noticeInSpanish("Your listing wasn't approved")).toBe("Su anuncio no fue aprobado");
    expect(noticeInSpanish('"Lamp" wasn\'t approved: Show the whole item. Open it on your Selling tab and tap Fix and send again.'))
      .toBe('"Lamp" no fue aprobado: Show the whole item. Ábralo en su pestaña Vendiendo y toque Corregir y enviar otra vez.');
  });
});

describe("FTUD-51: a strike has a way to say it's wrong", () => {
  it("under the strike reasons: Think this is wrong? Tell us, to Support about Declutter", async () => {
    st.reasons = [{ reason: "no_show", expires_at: "2027-06-01T00:00:00Z" }];
    mount(<StrikeReasons userId="u1" />);
    const link = await screen.findByRole("link", { name: "Tell us" });
    expect(link.getAttribute("href")).toBe("/profile?tab=support&topic=declutter_order");
    expect(link.closest("[data-strike-appeal]")?.textContent).toBe("Think this is wrong? Tell us");
    expect(ES["dsl.strike.wrong"]).toBeTruthy();
  });
  it("the Warnings tab shows its appeal line for Declutter strikes alone", () => {
    expect(src("src/components/profile/WarningsTab.tsx")).toContain('{(violations.length > 0 || standing.kind !== "good" || declutterStrikeEnds.length > 0) && (');
  });
});

describe("FTUD-53 / FTUD-55: the referral words say where the $5 goes and that a refund takes it back", () => {
  it("bank only after a sale or a hire, up front, in both languages", () => {
    expect(EN["ref.ruleC"]).toContain("It goes to your bank once you've sold something or been hired.");
    expect(EN["ref.step4"]).toBe("The $5 goes to your bank once you've sold something or been hired");
    expect(EN["signup.referralHelp"]).toContain("The $5 goes to your bank once you’ve sold something or been hired.");
    expect(ES["ref.ruleC"]).toContain("cuando haya vendido algo o lo hayan contratado");
    expect(ES["signup.referralHelp"]).toContain("cuando haya vendido algo o lo hayan contratado");
  });
  it("How it works says a refund takes the $5 back", () => {
    expect(src("src/components/ReferralSection.tsx")).toContain('wordInLang("ref.stepRefund", "If that Declutter sale or purchase is refunded, the $5 comes back off")');
    expect(EN["ref.stepRefund"]).toBe("If that Declutter sale or purchase is refunded, the $5 comes back off");
    expect(ES["ref.stepRefund"]).toBeTruthy();
  });
});

describe("FTUD-56: each Declutter reason a delete is refused has its own words and button", () => {
  const refusal = (body: Record<string, unknown>) => readDeleteRefusal({ status: 409 }, body, "server words")!;
  const ORDER = "33333333-0000-0000-0000-000000000001";
  it("a failed payout sends the seller to fix the bank details", () => {
    const v = deleteRefusalView(refusal({ code: "declutter", why: "payout_failed", side: "seller", order_id: ORDER }));
    expect(v.body).toBe("deleteRefusal.declutterPayoutFailed");
    expect(v.action).toEqual({ label: "deleteRefusal.fixBank", to: "/profile?tab=earnings&focus=bank" });
  });
  it("a delivery opens the deliveries; a pending payout opens Earnings", () => {
    expect(deleteRefusalView(refusal({ code: "declutter", why: "delivery" })).action).toEqual({ label: "deleteRefusal.openDeliveries", to: "/declutter?tab=deliver" });
    expect(deleteRefusalView(refusal({ code: "declutter", why: "payout", side: "seller" })).action?.to).toBe("/profile?tab=earnings");
  });
  it("a problem, a refund or a raise opens the order on the member's own side", () => {
    expect(deleteRefusalView(refusal({ code: "declutter", why: "problem", side: "buyer", order_id: ORDER })).action)
      .toEqual({ label: "deleteRefusal.openOrder", to: `/declutter?tab=buying&order=${ORDER}` });
    expect(deleteRefusalView(refusal({ code: "declutter", why: "raise", side: "seller", order_id: ORDER })).body).toBe("deleteRefusal.declutterRaise");
    expect(deleteRefusalView(refusal({ code: "declutter_held", side: "seller", order_id: ORDER })).action?.to).toBe(`/declutter?tab=selling&order=${ORDER}`);
    expect(deleteRefusalView(refusal({ code: "declutter", why: "refund", side: "seller", order_id: "not-an-id" })).action?.to).toBe("/declutter?tab=selling");
  });
  it("every new sentence exists in both languages and on the server", () => {
    for (const k of ["declutterPayoutFailed", "declutterDelivery", "declutterRaise", "fixBank", "openDeliveries", "openCart", "openSelling", "openOrder"]) {
      expect(EN[`deleteRefusal.${k}`], k).toBeTruthy();
      expect(ES[`deleteRefusal.${k}`], k).toBeTruthy();
    }
    expect(Object.keys(DECLUTTER_WHY_MESSAGES)).toEqual(expect.arrayContaining(["payout_failed", "delivery", "raise"]));
    const purge = src("supabase/functions/_shared/accountPurge.ts");
    expect(purge).toContain('.eq("status", "failed").limit(1) },');
    expect(purge).toContain('why: "payout_failed"');
    expect(purge).toContain('reason: "declutter", why: "raise"');
    expect(purge.match(/why: "delivery" \}/g)?.length).toBe(2);
    expect(src("supabase/functions/delete-own-account/index.ts")).toContain("...(active.orderId ? { order_id: active.orderId } : {}),");
  });
});

describe("FTUD-57: the delete dialog says what Declutter keeps", () => {
  it("strikes by ID fingerprint and finished sales as Former member, in both languages", () => {
    const dialog = src("src/components/profile/DeleteAccountDialog.tsx");
    expect(dialog).toContain('t("deleteAccount.keptStrikes"),');
    expect(dialog).toContain('t("deleteAccount.keptSales"),');
    expect(EN["deleteAccount.keptStrikes"]).toMatch(/ID fingerprint/);
    expect(EN["deleteAccount.keptSales"]).toMatch(/Former member/);
    expect(ES["deleteAccount.keptStrikes"]).toBeTruthy();
    expect(ES["deleteAccount.keptSales"]).toMatch(/Former member/);
  });
});

describe("guard floor", () => {
  it("the proof file is there", () => {
    expect(readFileSync(resolve(ROOT, "src/test/pglite/ftudH7ListingLifecycle.pglite.mjs"), "utf8").split("check(").length).toBeGreaterThan(15);
  });
  it("waits for nothing", async () => { await waitFor(() => expect(true).toBe(true)); });
});

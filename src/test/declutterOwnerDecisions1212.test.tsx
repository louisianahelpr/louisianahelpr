/**
 * Owner decisions 2026-12-12 (pop-up, about 1:40 PM, YES to all nine). Each block below goes red without its change.
 *   1. Terms: the Declutter fee is the "service fee" (never "buyer's fee"), English and the Spanish summary.
 *   2. Terms: everyone is 18 or older; no "members under 18" line, no "is 18 or older" in Who can deliver.
 *   3. Terms, Declutter strikes card: a false problem report can get either side a strike.
 *   4. Stripe's Declutter page: the item and the "Service fee" are two lines that add up to exactly items + fee
 *      (declutterPurchaseLines; the edge run: src/test/edge/declutter-payments.test.ts).
 *   5. A Declutter manager's payout share never waits on the ID check (src/test/declutterNoIdNoSetupFee.test.ts s4,
 *      src/test/edge/declutter-money-manager.test.ts "owner 12-12").
 *   6. The Deliver tab reads "Deliver for pay" / "Entregar por pago".
 *   7. The rail's Declutter row says "Used things from neighbors" / "Cosas usadas de vecinos" under the name.
 *   8. The footer's /holidays link reads "Holiday lights & events" / "Luces y eventos navideños".
 *   9. Messages -> Declutter rows: "{other name} · {first 60 characters}" ("Sent a photo"), chips "Pickup next" /
 *      "Picked up" / "Refunded" (SQL: src/test/pglite/declutterOrderTalksNamePreview.pglite.mjs).
 *
 * @mutate src/pages/info/legal/TermsSection.tsx | the item price plus a service fee of | the item price plus a buyer’s fee of
 * @mutate src/pages/info/legal/TermsSummaryEs.tsx | el comprador paga una tarifa de servicio de | el comprador paga una tarifa de comprador de
 * @mutate src/pages/info/legal/TermsSection.tsx | Everyone on Louisiana Helpr is 18 or older (see Eligibility). | Members under 18 can’t buy, make offers, post Wanted requests, deliver or sell.
 * @mutate src/pages/info/legal/TermsSection.tsx |  Either of you can get a strike for reporting a problem that turns out not to be true.</p> | </p>
 * @mutate supabase/functions/_shared/declutterCheckoutName.ts |   if (itemsCents > 0 && premiumCents > 0) { |   if (false) {
 * @mutate src/lib/i18n/enDeclutter.ts |   "decl.tab.deliver": "Deliver for pay", |   "decl.tab.deliver": "Deliver",
 * @mutate src/components/DesktopSidebarNav.tsx |           const sub = path === "/declutter" && !soon ? tr("nav.declutterSub") : null; |           const sub = null as string \| null;
 * @mutate src/components/DesktopSidebarNav.tsx |                   className="min-w-0 font-sans text-ds-15" |                   className="font-sans text-ds-15"
 * @mutate src/lib/i18n/enPublic.ts |   "footer.holidays": "Holiday lights & events", |   "footer.holidays": "Holiday Hub",
 * @mutate src/components/messages/DeclutterOrderTalkInbox.tsx |           {orderTalkRowSecondLine(row)}\n |           {row.side === "buyer" ? t("msg.ot.bought") : t("msg.ot.sold")} · {orderTalkRowLine(row)}\n
 * @mutate src/lib/i18n/enMessages.ts |   "msg.ot.stage.paid": "Pickup next", |   "msg.ot.stage.paid": "Paid",
 * @mutate supabase/migrations/20261212192613_declutter_order_talks_name_and_preview.sql |                END AS other_name, |                END AS other_name_x,
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

vi.mock("@/lib/declutter/orderTalk", async (orig) => ({ ...(await orig<object>()), fetchMyOrderTalks: async () => [] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const b = { select: () => b, eq: () => b, maybeSingle: () => Promise.resolve({ data: null, error: null }) };
      return b;
    },
  },
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/pages/home/homeDashboard/homeMoney", () => ({ useHomeMoney: () => ({ coming: null, held: null }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, gate: (_k: string, fn: () => void) => fn, gatedProps: () => ({}) }) }));
vi.mock("@/lib/needsYouStore", () => ({ useNeedsYouCounts: () => ({ total: 0, jobs: 0, shops: 0 }) }));
vi.mock("@/components/mobileNav/useNavUnreadCount", () => ({ useNavUnreadCount: () => ({ unreadCount: 0 }) }));
vi.mock("@/components/admin/adminBadgeStore", () => ({ useAdminBadges: () => ({}) }));
vi.mock("@/lib/routePrefetch", () => ({ prefetchRoute: () => {} }));
vi.mock("@/components/mobileNav/useDockSheets", async () => { const m = await import("@/components/mobileNav/dockSheets"); return { useDockSheetsLoader: () => m }; });
vi.mock("@/components/create/CreateSheet", () => ({ CreateSheet: () => null }));

import DesktopSidebarNav from "@/components/DesktopSidebarNav";
import { OrderTalkRow, orderTalkRowSecondLine, orderTalkStageWords } from "@/components/messages/DeclutterOrderTalkInbox";
import type { OrderTalkListRow } from "@/lib/declutter/orderTalk";
import { declutterPurchaseLines, DECLUTTER_SERVICE_FEE_LINE_NAME } from "../../supabase/functions/_shared/declutterCheckoutName";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

afterEach(cleanup);
const ROOT = resolve(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const wrap = (ui: ReactNode, path = "/home") => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>);
};

describe("owner decisions 12-12: Terms", () => {
  const terms = code("src/pages/info/legal/TermsSection.tsx");
  it("1. the Declutter fee is the service fee in the Terms (3 places) and the Spanish summary; never buyer's fee", () => {
    expect(terms).not.toMatch(/buyer[’']s fee/i);
    expect(terms).toContain("the buyer pays a service fee of ${DECLUTTER_BUYER_FEE_WORDS}, once per checkout");
    expect(terms).toContain("the item price plus a service fee of {DECLUTTER_BUYER_FEE_WORDS}, once per checkout");
    expect(terms).toContain("the most you’d pay for the item, before our service fee;");
    expect(terms.match(/service fee/g)?.length ?? 0).toBeGreaterThan(2);
    const es = code("src/pages/info/legal/TermsSummaryEs.tsx");
    expect(es).not.toContain("tarifa de comprador");
    expect(es).toContain("el comprador paga una tarifa de servicio de");
  });
  it("2. everyone is 18 or older: no under-18 members line, and Who can deliver drops the age", () => {
    expect(terms).toContain("<strong className=\"text-foreground\">18 or older.</strong> Everyone on Louisiana Helpr is 18 or older (see Eligibility).</p>");
    expect(terms).not.toMatch(/under 18 can/i);
    expect(terms).toContain("<strong className=\"text-foreground\">Who can deliver:</strong> a member who is not banned, has fewer than 3 Declutter strikes");
  });
  it("3. the Declutter strikes card names the false-report strike", () => {
    const card = terms.slice(terms.indexOf('title="Declutter strikes"'), terms.indexOf("You can appeal each strike once"));
    expect(card.length).toBeGreaterThan(100);
    expect(card).toContain("Either of you can get a strike for reporting a problem that turns out not to be true.");
  });
});

describe("owner decisions 12-12: 4. Stripe shows the service fee on its own line, same total", () => {
  const cases: Array<[string, number, number]> = [
    ["zero fee", 4000, 0], ["small fee", 100, 75], ["typical", 4000, 270], ["large fee", 500_000, 25_070], ["no item cents", 0, 70],
  ];
  it("every split adds up to exactly items + fee, so amount_total is unchanged", () => {
    for (const [label, items, fee] of cases) {
      const lines = declutterPurchaseLines(items, fee, "Oak dresser");
      expect(lines.reduce((s, l) => s + l.cents, 0), label).toBe(items + fee);
      expect(lines.every((l) => Number.isInteger(l.cents) && l.cents > 0 || lines.length === 1), label).toBe(true);
    }
  });
  it("a real fee is its own 'Service fee' line; a zero fee (or no item cents) keeps one line, never a $0 line", () => {
    expect(declutterPurchaseLines(4000, 270, "Oak dresser")).toEqual([{ name: "Oak dresser", cents: 4000 }, { name: "Service fee", cents: 270 }]);
    expect(DECLUTTER_SERVICE_FEE_LINE_NAME).toBe("Service fee");
    expect(declutterPurchaseLines(4000, 0, "Oak dresser")).toEqual([{ name: "Oak dresser", cents: 4000 }]);
    expect(declutterPurchaseLines(0, 70, "Oak dresser")).toEqual([{ name: "Oak dresser", cents: 70 }]);
  });
  it("declutter-checkout builds the order page's lines from it, with the order's own frozen cents", () => {
    const fn = code("supabase/functions/declutter-checkout/index.ts");
    expect(fn).toContain("declutterPurchaseLines(order.items_cents, order.premium_cents, purchaseName)");
    expect(fn).not.toContain("unit_amount: order.items_cents + order.premium_cents");
  });
});

describe("owner decisions 12-12: names", () => {
  it("6. the Deliver tab reads Deliver for pay (and Spanish)", () => {
    expect(enDeclutter["decl.tab.deliver"]).toBe("Deliver for pay");
    expect(esDeclutter["decl.tab.deliver"]).toBe("Entregar por pago");
    expect(code("src/components/declutter/DeclutterHomeView.tsx")).toContain('{ value: "deliver", label: "Deliver for pay", labelKey: "decl.tab.deliver" }');
  });
  it("8. the footer's /holidays link reads Holiday lights & events (and Spanish), in the app and the pre-drawn shell", () => {
    expect(enPublic["footer.holidays"]).toBe("Holiday lights & events");
    expect(esPublic["footer.holidays"]).toBe("Luces y eventos navideños");
    expect(code("src/components/Footer.tsx")).toContain('{w("footer.holidays", "Holiday lights & events")}');
    expect(readFileSync(resolve(ROOT, "src/lib/browseShellCards.mjs"), "utf8")).toContain('href="/holidays" data-discover="true">Holiday lights &amp; events</a>');
  });
  it("7. the rail's Declutter row says Used things from neighbors under the name; no other row has a line", () => {
    wrap(<DesktopSidebarNav />);
    const row = document.querySelector('[data-sidebar-item="/declutter"]') as HTMLElement;
    expect(row).toBeTruthy();
    expect(row.querySelector("[data-nav-sub]")?.textContent).toBe("Used things from neighbors");
    // SELL-16 (12-26): the words ended 2.7px past the highlighted pill at 1280 and 1440. A row's text column may shrink
    // (min-w-0) and its line wraps, so no wording can stick out of the pill.
    const sub = row.querySelector("[data-nav-sub]")!;
    expect(sub.parentElement!.className.split(" ")).toContain("min-w-0");
    expect(sub.className).not.toMatch(/truncate|whitespace-nowrap/);
    expect(document.querySelectorAll("[data-nav-sub]")).toHaveLength(1);
  });
  it("7. in Spanish it reads Cosas usadas de vecinos", async () => {
    setLang("es");
    await ensureLangLoaded();
    try {
      wrap(<DesktopSidebarNav />);
      expect(document.querySelector('[data-sidebar-item="/declutter"] [data-nav-sub]')?.textContent).toBe("Cosas usadas de vecinos");
    } finally {
      __resetLangForTests();
    }
  });
});

describe("owner decisions 12-12: 9. order chat rows", () => {
  const base: OrderTalkListRow = { order_id: "o1", side: "buyer", title: "Oak dresser", last_at: new Date().toISOString(), last_mine: false, open: true, stage: "paid" };
  it("the second line is the other person's name and the last words; a photo says Sent a photo; a leaver says Former member", () => {
    expect(orderTalkRowSecondLine({ ...base, other_name: "Eli H.", last_text: "On my way", last_photo: false })).toBe("Eli H. · On my way");
    expect(orderTalkRowSecondLine({ ...base, other_name: "Eli H.", last_text: null, last_photo: true })).toBe("Eli H. · Sent a photo");
    expect(orderTalkRowSecondLine({ ...base, other_name: null, last_text: "Thanks", last_photo: false })).toBe("Former member · Thanks");
    // An older server (no other_name column yet) keeps the line it had.
    expect(orderTalkRowSecondLine(base)).toBe("You bought this · The seller wrote last");
  });
  it("the row draws it, with the chip words Pickup next / Picked up / Refunded", () => {
    wrap(<OrderTalkRow row={{ ...base, other_name: "Eli H.", last_text: "On my way", last_photo: false }} />, "/messages");
    const line = document.querySelector("[data-order-talk-line]") as HTMLElement;
    expect(line.textContent).toBe("Pickup nextEli H. · On my way");
    expect(screen.getByText("Pickup next")).toBeInTheDocument();
    expect(orderTalkStageWords({ stage: "handed_over", open: true })).toBe("Picked up");
    expect(orderTalkStageWords({ stage: "refunded", open: true })).toBe("Refunded");
    expect(enMessages["msg.ot.sentPhoto"]).toBe("Sent a photo");
    expect(esMessages["msg.ot.sentPhoto"]).toBe("Envió una foto");
    expect([esMessages["msg.ot.stage.paid"], esMessages["msg.ot.stage.handed_over"]]).toEqual(["Falta recoger", "Recogido"]);
  });
  it("the newest declutter_my_order_talks returns other_name (declutter_talk_who: hidden across a block or ban), last_text (60) and last_photo", () => {
    const found = effectiveDefs(resolve(ROOT, "supabase/migrations")).get("declutter_my_order_talks");
    expect(found?.file).toMatch(/_declutter_order_talks_name_and_preview\.sql$/);
    const def = blankSqlComments(found?.stmt ?? "");
    expect(def.length).toBeGreaterThan(500);
    expect(def).toMatch(/public\.declutter_talk_who\(s\.other_id, v_uid, CASE WHEN s\.side = 'buyer' THEN 'seller' ELSE 'buyer' END\)\s*END AS other_name,/);
    expect(def).toMatch(/left\(btrim\(regexp_replace\(last\.body, '\\s\+', ' ', 'g'\)\), 60\)\s*END AS last_text,/);
    expect(def).toContain("AS last_photo");
    expect(def).not.toMatch(/full_name AS/);
  });
});

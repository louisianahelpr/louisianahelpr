/**
 * Fix queue 12-03, Q4-45 + Q4-92 (Declutter cart and checkout, order chats in Messages, the full legal text).
 * One test per finding, named with its id. PGlite proofs for the two migrations:
 *   src/test/pglite/q4-45CardSavedNotice.pglite.mjs (DEC-150), src/test/pglite/q4-45FirstScreenLeavesOutOwn.pglite.mjs (DEC-013).
 * @mutate src/lib/declutter/tabs.ts | for (const [k, lines] of groupCartLines(waiting).bySeller) checkouts.set(k, lines); | for (const l of waiting) checkouts.set(l.seller_id ?? l.line_id, [l]);
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { join } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { CartLine } from "@/lib/declutter/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const REPO = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  toast: vi.fn(),
  afterCard: null as unknown,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock("sonner", () => ({ toast: Object.assign(h.toast, { error: vi.fn(), dismiss: vi.fn() }) }));
// FTU-0716: DeclutterPage's own children are not what this checks; the card return is.
vi.mock("@/components/declutter/declutterUi", () => ({ DeclutterGate: () => null }));
vi.mock("@/components/declutter/DeclutterSkeletons", () => ({ DeclutterHomeSkeleton: () => null }));
vi.mock("@/components/declutter/DeclutterHomeEntry", () => ({ default: () => null }));
vi.mock("@/components/declutter/declutterShell", () => ({ releaseDeclutterShell: () => () => {} }));
vi.mock("@/hooks/useFeature", async (orig) => ({ ...(await orig<object>()), useFeatureStatus: () => ({ enabled: true, loading: false }), useFeature: () => false }));
vi.mock("@/lib/declutter/afterCard", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/afterCard")>()),
  takeAfterCard: () => h.afterCard,
}));

import { openCheckouts } from "@/lib/declutter/tabs";
import { openCheckouts as countCheckouts } from "@/components/declutter/buyingCart";
import { invokeDeclutter } from "@/lib/declutter/api";
import { declutterErrorMessage, DECLUTTER_CLIENT_ERROR_COPY } from "@/lib/declutter/errors";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import DeclutterPage from "@/pages/declutter/DeclutterPage";
import { OrderTalkRow } from "@/components/messages/DeclutterOrderTalkInbox";
import { LegalFullTextBody } from "@/pages/info/legal/LegalFullTextBody";

const SOON = new Date(Date.now() + 20 * 60_000).toISOString();
const line = (over: Partial<CartLine>): CartLine => ({
  line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s1", price_cents: 300, status: "in_cart",
  checkout_by: SOON, order_id: null, order_status: null, handover: null, source: "buy", ...over,
} as CartLine);

beforeEach(() => {
  h.invoke.mockReset();
  h.toast.mockReset();
  h.afterCard = null;
});

describe("DEC-130: the cart heading, Home and the dock badge count the same checkouts", () => {
  it("DEC-130 two lines from one seller are one checkout; a trade and a priced line from one seller are two", () => {
    const one = [line({ line_id: "a" }), line({ line_id: "b", item_id: "i2" })];
    expect(openCheckouts(one).size).toBe(1);
    expect(countCheckouts(one, Date.now())).toBe(1);
    const split = [line({ line_id: "t", price_cents: 0, source: "swap" }), line({ line_id: "p", item_id: "i2" })];
    expect(openCheckouts(split).size).toBe(2);
    expect(countCheckouts(split, Date.now())).toBe(2);
    expect([...openCheckouts(split).keys()].sort()).toEqual(["s1:paid", "s1:trade"]);
  });

  it("DEC-130 FTU-1761 a free claim and a priced line from one seller are two checkouts, as the cart draws them", () => {
    const mixed = [line({ line_id: "f", price_cents: 0, source: "buy" }), line({ line_id: "p", item_id: "i2" })];
    expect(openCheckouts(mixed).size).toBe(2);
    expect(countCheckouts(mixed, Date.now())).toBe(2);
    expect([...openCheckouts(mixed).keys()].sort()).toEqual(["s1:free", "s1:paid"]);
  });

  it("DEC-130 the cart heading counts checkout cards, not lines", () => {
    const src = read("src/components/declutter/DeclutterTradeViews.tsx");
    expect(src).toMatch(/<SectionHeading title=\{cartSectionWords\(shown\)\.title\} todo=\{bySeller\.size/);
    expect(src).not.toMatch(/todo=\{shown\.length\}/);
  });
});

describe("DEC-131: the checkout's time left counts down while the cart is open", () => {
  it("DEC-131 CartView re-renders on a 30-second clock while lines are waiting, and clears it", () => {
    const src = read("src/components/declutter/DeclutterTradeViews.tsx");
    const cart = src.slice(src.indexOf("export function CartView"));
    expect(cart).toMatch(/useCartClock\(cart\.data, \(\) => void cart\.refetch\(\)\);/);
    // Hooks run before the early returns (rules of hooks).
    expect(cart.indexOf("useCartClock(")).toBeLessThan(cart.indexOf("if (cart.isError)"));
    const pay = read("src/components/declutter/payWindow.ts");
    const clock = pay.slice(pay.indexOf("export function useCartClock"));
    expect(clock).toMatch(/useTickAt\(lineTimes, onTick\);/);
    expect(clock).toMatch(/setInterval\(\(\) => setClock\(\(c\) => c \+ 1\), 30_000\)/);
    expect(clock).toMatch(/return \(\) => clearInterval\(id\)/);
    expect(clock).toMatch(/const counting = lineTimes\.length > 0;/);
  });
});

describe("DEC-132: a refused Pay reads the cart again", () => {
  it("DEC-132 the checkout-gone refusals call invalidateTrades in Pay's catch", () => {
    const src = read("src/components/declutter/DeclutterPayForSeller.tsx"); // Pay moved out of DeclutterTradeViews
    const set = /const CHECKOUT_GONE = new Set\(\[([^\]]+)\]\)/.exec(read("src/components/declutter/payWindow.ts"))?.[1] ?? "";
    for (const code of ["cart_empty", "order_not_payable", "item_not_found", "not_in_cart", "handover_not_offered", "porch_unavailable"]) {
      expect(set).toContain(`"${code}"`);
    }
    expect(src).toMatch(/if \(CHECKOUT_GONE\.has\(\(err as \{ message\?: string \} \| null\)\?\.message \?\? ""\)\) invalidateTrades\(qc\);/);
  });
});

describe("FTU-1156: with Declutter switched off, the finish-your-sales page", () => {
  it("FTU-1156 hides the empty cart's how-to-buy notice, uses the Buying card views, and opens ?talk= outside the gate", () => {
    const views = read("src/components/declutter/DeclutterTradeViews.tsx");
    const finish = views.slice(views.indexOf("export function FinishSalesView"), views.indexOf("export function CartView"));
    expect(finish).toMatch(/<CartView hideEmpty \/>/);
    expect(finish).toMatch(/<FinishBuyerOrders \/>/);
    expect(read("src/components/declutter/FinishBuyerOrders.tsx")).toMatch(/<PaidOrders side="buyer" views=\{trk\.views\} \/>/);
    // The finish page also keeps the "a hold ran out" note (ranOutNote) beside the settling notice.
    expect(views).toMatch(/if \(hideEmpty && waiting\.length === 0\) return <><PaySettlingNotice s=\{settling\} \/>\{ranOutNote\}<\/>;/);
    const page = read("src/pages/declutter/DeclutterPage.tsx");
    const gate = page.slice(page.indexOf("<DeclutterGate"), page.indexOf("</DeclutterGate>"));
    expect(gate).not.toMatch(/HandoverTalk/);
    expect(page.slice(page.indexOf("</DeclutterGate>"))).toMatch(/<HandoverTalkFromLink \/>/);
  });
});

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.search}</p>;
}

describe("FTU-0716: back from Stripe's card page with nothing remembered", () => {
  it.each([
    ["saved", enDeclutter["decl.cardReturn.saved"]],
    ["cancelled", enDeclutter["decl.cardReturn.cancelled"]],
  ])("FTU-0716 ?card=%s says what happened and drops ?card", async (ret, words) => {
    render(
      <MemoryRouter initialEntries={[`/declutter?card=${ret}&tab=buying`]}>
        <Routes><Route path="/declutter" element={<><DeclutterPage /><Where /></>} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(words));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("?tab=buying"));
  });

  it("FTU-0716 the words exist in English and Spanish", () => {
    for (const k of ["decl.cardReturn.saved", "decl.cardReturn.cancelled"] as const) {
      expect(enDeclutter[k]).toBeTruthy();
      expect(esDeclutter[k]).toBeTruthy();
      expect(esDeclutter[k]).not.toBe(enDeclutter[k]);
    }
  });
});

describe("DEC-150 / FTU-1060 / FTU-0770: no 'automatic charges' a Declutter buyer never set up", () => {
  const WORDS = "It's only charged when you tap Pay, or for automatic tips or repeating jobs if you turn those on.";
  it("DEC-150 FTU-1060 FTU-0770 the payment page, the Card saved notice, card_required and their Spanish say the same thing", () => {
    const checkout = read("supabase/functions/declutter-checkout/index.ts");
    const consent = /const CARD_SAVE_CONSENT =\s*"([^"]+)"/.exec(checkout)?.[1] ?? "";
    expect(consent).toBe(`We'll save this card so your next Declutter buy is quicker. ${WORDS}`);
    const dir = join(REPO, "supabase/migrations");
    const newest = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /FUNCTION public\.declutter_save_card\s*\(/.test(readFileSync(join(dir, f), "utf8"))).pop() ?? "";
    expect(newest).toBe("20261212140500_declutter_card_saved_opens_buying.sql"); // DEC-483 restated it (link only)
    const notice = /'Card saved',\s*'((?:[^']|'')*)'/.exec(readFileSync(join(dir, newest), "utf8"))?.[1].replace(/''/g, "'");
    expect(notice).toBe(consent.replace("We'll save this card", "We saved this card"));
    expect(read("supabase/functions/_shared/noticeEs.ts")).toContain(`["${notice}", "Guardamos esta tarjeta`);
    expect(DECLUTTER_CLIENT_ERROR_COPY.card_required ?? enDeclErrors["de.card_required"]).not.toMatch(/automatic charges/);
    expect(enDeclErrors["de.card_required"]).not.toMatch(/automatic charges/);
    expect(enDeclErrors["de.card_required"]).toMatch(/automatic tips or repeating jobs/);
    expect(esDeclErrors["de.card_required"]).not.toMatch(/cobros automáticos/);
    expect(read("src/lib/declutter/errors.ts")).not.toMatch(/automatic charges/);
  });
});

describe("DEC-128: declutter-checkout refusals reach the buyer in plain words, not 'check your connection'", () => {
  const refuse = (status: number, body: unknown) => {
    h.invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(JSON.stringify(body), { status }) } });
  };
  const caught = async (): Promise<Error> => invokeDeclutter("declutter-checkout", {}).then(() => new Error("no throw"), (e: Error) => e);

  it("DEC-128 a Stripe mode refusal is keyed by its reason, never the Jobs sentence", async () => {
    refuse(409, { error: "This pairs a test account with a real account, so no money can move.", code: "stripe_mode_refused", reason: "mixed_parties" });
    const e = await caught();
    expect(e.message).toBe("stripe_mode_mixed_parties");
    expect(declutterErrorMessage(e)).toBe("This item belongs to a real member and you're on a test account, so it can't be bought. Nothing was charged.");
    refuse(403, { error: "To pay or get paid, use a regular email address…", code: "stripe_mode_refused", reason: "fixture_email" });
    expect(declutterErrorMessage(await caught())).toMatch(/^To pay, use a regular email address/);
  });

  it("DEC-128 a 429 and the server's own try-again sentence end with 'Nothing was charged.'", async () => {
    refuse(429, { error: "Too many requests. Please try again later." });
    const limited = await caught();
    expect(limited.message).toBe("declutter_rate_limited");
    expect(declutterErrorMessage(limited)).toMatch(/Nothing was charged\.$/);
    refuse(503, { error: "We couldn't open the payment page just now. Try again." });
    const again = await caught();
    expect(again.message).toBe("payment_unavailable");
    expect(declutterErrorMessage(again)).toMatch(/Please try again\. Nothing was charged\.$/);
  });

  it("DEC-128 shipping_test_only has its own words, in English and Spanish", async () => {
    refuse(409, { error: "shipping_test_only" });
    const e = await caught();
    expect(declutterErrorMessage(e)).toBe("Shipping isn't open yet. Pick another way to get it. Nothing was charged.");
    for (const k of ["shipping_test_only", "declutter_rate_limited", "stripe_mode_mixed_parties", "stripe_mode_fixture_email"]) {
      expect(enDeclErrors[`de.${k}` as keyof typeof enDeclErrors]).toBe(DECLUTTER_CLIENT_ERROR_COPY[k]);
      expect(esDeclErrors[`de.${k}` as keyof typeof esDeclErrors]).toBeTruthy();
    }
  });

  it("DEC-128 declutter-card's try-again sentence reads as the card page, in English and Spanish", async () => {
    h.invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(JSON.stringify({ error: "We couldn't open the card page just now. Try again." }), { status: 503 }) } });
    const e = await invokeDeclutter("declutter-card", {}).then(() => new Error("no throw"), (err: Error) => err);
    expect(e.message).toBe("card_page_unavailable");
    expect(declutterErrorMessage(e)).toBe("The card page isn't available right now. Try again in a minute. Nothing was charged.");
    expect(enDeclErrors["de.card_page_unavailable"]).toBe(DECLUTTER_CLIENT_ERROR_COPY.card_page_unavailable);
    expect(esDeclErrors["de.card_page_unavailable"]).toMatch(/página de la tarjeta/);
  });

  it("DEC-128 ship-rates keeps its own sentence (ShipToMe shows it as is)", async () => {
    h.invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(JSON.stringify({ error: "We couldn't get shipping prices just now. Try again." }), { status: 502 }) } });
    const e = await invokeDeclutter("ship-rates", {}).then(() => new Error("no throw"), (err: Error) => err);
    expect(e.message).toBe("We couldn't get shipping prices just now. Try again.");
  });
});

describe("DEC-013: the first-screen answer leaves out the viewer's own listings", () => {
  it("DEC-013 the newest declutter_first_screen filters the caller's rows", () => {
    const dir = join(REPO, "supabase/migrations");
    const newest = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /FUNCTION public\.declutter_first_screen\s*\(/.test(readFileSync(join(dir, f), "utf8"))).pop() ?? "";
    expect(newest).toBe("20261204083859_declutter_first_screen_leaves_out_own.sql");
    expect(readFileSync(join(dir, newest), "utf8")).toMatch(/WHERE i\.status IN \('live', 'reserved'\) AND i\.seller_id IS DISTINCT FROM v_me\n/);
  });
});

describe("FTU-0474: an order chat row marks unread the way a job row does", () => {
  it("FTU-0474 the unread mark sits on the photo's corner and a 'New' pill rides the right edge", () => {
    render(
      <MemoryRouter>
        <OrderTalkRow row={{ order_id: "o1", side: "buyer", title: "Bluey stroller", last_at: new Date().toISOString(), last_mine: false, open: true, unread: true }} />
      </MemoryRouter>,
    );
    const mark = document.querySelector("[data-order-talk-unread]") as HTMLElement;
    expect(mark.className).toMatch(/\babsolute\b/);
    expect(mark.className).toMatch(/-top-0\.5 -left-0\.5/);
    expect(mark.className).not.toMatch(/-ml-3|-mt-9/);
    expect(mark.parentElement?.className).toMatch(/\brelative\b/);
    const pill = document.querySelector("[data-order-talk-unread-pill]") as HTMLElement;
    expect(pill.textContent).toBe("New");
    // Same right-edge order as ConversationRow's row-time-cluster: [pill][time], in one ml-auto cluster.
    const time = pill.nextElementSibling as HTMLElement | null;
    expect(time?.hasAttribute("data-order-talk-time")).toBe(true);
    expect(pill.parentElement?.className).toMatch(/\bml-auto\b/);
    expect(time?.className).not.toMatch(/\bml-auto\b/);
  });

  it("FTU-0474 a read row has no pill", () => {
    render(
      <MemoryRouter>
        <OrderTalkRow row={{ order_id: "o2", side: "seller", title: "Lamp", last_at: new Date().toISOString(), last_mine: true, open: true, unread: false }} />
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-order-talk-unread-pill]")).toBeNull();
  });
});

describe("V-625 / V-626 / V-632: the full Terms and Privacy text can be jumped through", () => {
  it.each(["terms", "privacy"] as const)("V-625 V-626 V-632 /%s/full lists its sections under 'On this page' and ends with Back to top", async (doc) => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><LegalFullTextBody doc={doc} /></MemoryRouter></QueryClientProvider>);
    const nav = await screen.findByRole("navigation", { name: "On this page" });
    const sections = [...document.querySelectorAll<HTMLElement>("section[data-policy-section][id]")];
    expect(sections.length).toBeGreaterThan(4);
    const hrefs = [...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(sections.map((s) => `#${s.id}`));
    // V-625: beside the text in the empty right column on a wide screen.
    expect(nav.className).toMatch(/lg:sticky/);
    expect(nav.parentElement?.className).toMatch(/lg:grid-cols-\[minmax\(0,1fr\)_15rem\]/);
    expect(screen.getByRole("link", { name: "Back to top" }).getAttribute("href")).toBe("#legal-full-top");
    expect(document.getElementById("legal-full-top")).not.toBeNull();
  });

  it("V-626 on a phone the full-text body uses the card's whole width (indent and rule only from sm)", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><LegalFullTextBody doc="terms" /></MemoryRouter></QueryClientProvider>);
    const body = document.querySelector("[data-policy-row-body]") as HTMLElement;
    const cls = body.className.split(/\s+/);
    expect(cls).not.toContain("border-l-2");
    expect(cls).not.toContain("ml-5");
    expect(cls).toEqual(expect.arrayContaining(["sm:border-l-2", "sm:ml-5", "sm:pl-3"]));
    expect(cls).not.toContain("pl-3");
  });
});

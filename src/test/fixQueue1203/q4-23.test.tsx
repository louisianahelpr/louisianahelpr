/**
 * Fix queue 1203, Q4-23 + Q4-53 (Declutter: guest Free link, bundles, auto-free, delivery pay and route map, offer
 * words). One test per finding, named by its id. Findings: First-time user audit 1203/full-audit-findings-from-journal.json
 * (FTU-NNNN) and Deep audits 1203/Declutter/findings.json (DEC-).
 *
 * @mutate src/lib/declutter/browseFilters.ts |       freeOnly: p.get("free") === "1" \|\| p.get("tab") === "free", tradesOnly |       freeOnly: p.get("free") === "1", tradesOnly
 * @mutate src/lib/declutter/browseFilters.ts |   if (next.get("tab") === "free") next.delete("tab"); |   void 0;
 * @mutate src/components/declutter/AutoFreeRow.tsx |           if (d !== null && listing && listing.priceCents > 0 && age !== null && age >= d) { setConfirmDays(d); return; } |           void age;
 * @mutate src/components/declutter/DeliveryRaisePanel.tsx |   const [formOpen, setFormOpen] = useState(false); |   const [formOpen, setFormOpen] = useState(true);
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | onClick={() => setConfirm(null)}> | onClick={() => answer.mutate(null)}>
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx |   if (side === "seller" && q.isError) { |   if (false) {
 * @mutate src/lib/declutter/bundleRequest.ts |       if (inCart.length === 0 && lines.some((i) => i.line_status === "paid")) return t("dof.br.paid", { a: accepted, n }); |
 * @mutate src/lib/declutter/bundleRequest.ts |   if (i.line_status === "paid") return t("dof.br.chipPaid"); |
 * @mutate src/lib/declutter/bundleRequest.ts |   if (i.line_status === "cancelled_by_seller") return t("dof.br.chipSellerCanceled"); |
 * @mutate src/lib/declutter/bundleRequest.ts | lines.some((i) => i.line_status === "missed")) | lines.length > 0)
 * @mutate src/lib/declutter/bundleRequest.ts | t("dof.br.acceptedHead", { a: accepted, n }) | `The seller accepted ${accepted} of ${n}.`
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | <DeliveryTalkButton taskId={t.task_id} side="helpr" />} | <DeliveryTalkButton taskId={t.task_id} />}
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | <DeliveryTalkButton taskId={taskId} side={side} />} | <DeliveryTalkButton taskId={taskId} />}
 * @mutate src/lib/i18n/enDeclSell.ts | The buyer who pays gets the address and this spot for directions. A delivery Helpr gets them when they take the job. | It only marks our map. Only your buyer sees the address you typed.
 * @mutate src/components/declutter/AddressNeedsExactSpot.tsx | <p>{t("dsl.exactSpot.noDelivery")}</p> | <p>Buyers can't get Helpr delivery until you confirm the spot.</p>
 * @mutate supabase/migrations/20261215090000_dec197_delivery_reopen_offers_and_unfilled_alert.sql | CREATE TRIGGER trg_helpr_tasks_offer_raise AFTER UPDATE OF raised_cents | CREATE TRIGGER trg_helpr_tasks_offer_raise AFTER UPDATE OF status
 * @mutate supabase/migrations/20261222200103_helprs_are_paid_the_exact_cents.sql |                                        AND n.created_at > now() - interval '1 hour')) |                                        AND false))
 * @mutate src/components/TipCostBreakdown.tsx |   return wordInLang("jdn.tipPay", `Pay ${amount}`, { amount }); |   return `Pay ${amount}`;
 * Behaviour of the raise ping in real Postgres: src/test/pglite/deliveryRaisePingsOnline.pglite.mjs (NEW_MIGRATION=skip
 * and five planted defects red). The app's location refusal: src/components/declutter/deliveryRouteMapNative.test.tsx.
 * @mutate src/lib/i18n/enListingParts.ts | Items already posted keep what they have, unless a choice below says it changes all your listings. | You can change them any time. Items already posted won't change.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "@/test/helpers/effectiveFunctionDefs";
import type { BundleRequest } from "@/lib/declutter/bundleRequest";
import type { DeclutterItem } from "@/lib/declutter/api";

const h = vi.hoisted(() => ({
  autoFree: null as number | null,
  autoFreeSet: [] as (number | null)[],
  bundleRows: [] as BundleRequest[] | null,
  bundleError: null as Error | null,
  answered: [] as (string[] | null)[],
  raiseStatus: null as unknown,
}));

vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
// FTUD-83: the bundle ask and the seller's Accept read the seller's discount rule (none here).
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => null }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchAutoFreeDays: async () => h.autoFree,
  setAutoFreeDays: async (_id: string, d: number | null) => { h.autoFreeSet.push(d); return d; },
  // FTU-0769: BundleAsk reads the buyer's saved card; here the buyer has one, so the ask goes as before.
  fetchMyCard: async () => ({ brand: "visa", last4: "4242" }),
}));
// Vinted vs Declutter #12: BundleAsk reads the seller's bundle percent; none here.
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => null }));
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundleRequest")>()),
  fetchBundleRequests: async () => { if (h.bundleError) throw h.bundleError; return h.bundleRows; },
  answerBundle: async (_id: string, ids: string[] | null) => { h.answered.push(ids); return ids === null ? 3 : ids.length; },
}));
vi.mock("@/lib/declutter/deliveryRaise", () => ({
  fetchDeliveryRaiseStatus: async () => h.raiseStatus,
  startDeliveryRaise: async () => ({ page: { kind: "hosted" as const, url: "https://checkout.stripe.test/raise" }, paid: false }),
}));

import { browseStateFromParams, browseStateInParams } from "@/lib/declutter/browseFilters";
import { NO_FILTERS } from "@/lib/declutter/browseFilters";
import { declutterFilterSections } from "@/components/declutter/DeclutterFilterPanel";
import { AutoFreeRow, autoFreeAgeDays } from "@/components/declutter/AutoFreeRow";
import { DeliveryRaisePanel } from "@/components/declutter/DeliveryRaisePanel";
import { BundleAsk, BundleRequestsSection } from "@/components/declutter/DeclutterBundleRequests";
import { BundleSaveBox } from "@/components/declutter/DeclutterBundleRow";
import { bundleCheckoutTotalCents, bundleItemChip, buyerStatusWords } from "@/lib/declutter/bundleRequest";
import { checkoutAmounts } from "@/lib/declutter/money";
import { enOffer } from "@/lib/i18n/enOffer";
import { esOffer } from "@/lib/i18n/esOffer";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";
import { enOfferCards } from "@/lib/i18n/enOfferCards";
import { esOfferCards } from "@/lib/i18n/esOfferCards";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclBrowse } from "@/lib/i18n/enDeclBrowse";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { DeliveryTalkButton } from "@/components/declutter/DeliveryTalk";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { AddressNeedsExactSpot } from "@/components/declutter/AddressNeedsExactSpot";
import { tipPayLabel } from "@/components/TipCostBreakdown";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const REPO = resolve(__dirname, "..", "..", "..");
const src = (rel: string) => blankComments(readFileSync(resolve(REPO, rel), "utf8"));

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // FTU-0769: BundleAsk reads the router state (back from the card page), so it renders inside a router.
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

const DAY = 86_400_000;
const soon = new Date(Date.now() + 3600_000).toISOString();
const req = (over: Partial<BundleRequest> = {}): BundleRequest => ({
  id: "r1", buyer_id: "b1", seller_id: "s1", status: "open", respond_by: soon, created_at: soon, closed_at: null,
  items: [
    { item_id: "i1", price_cents: 2000, outcome: null, title: "Lamp" },
    { item_id: "i2", price_cents: 1500, outcome: null, title: "Rug" },
  ],
  ...over,
});
const item = (id: string, title: string, cents: number) =>
  ({ id, title, seller_id: "s1", status: "live", current_price_cents: cents }) as unknown as DeclutterItem;

beforeEach(() => {
  h.autoFree = null; h.autoFreeSet = []; h.bundleRows = []; h.bundleError = null; h.answered = [];
  h.raiseStatus = { order_id: "o1", task_status: "open", open_until: null, delivery_cents: 2000, raised_cents: 0, can_raise: true, room_cents: 15000, raises: [] };
});

describe("Q4-23 / Q4-53", () => {
  it("FTU-1312 + FTU-0706: a shared /declutter?tab=free link opens Browse on free items, the tab param is dropped, and Free sits beside All", () => {
    expect(browseStateFromParams(new URLSearchParams("tab=free")).filters.freeOnly).toBe(true);
    expect(browseStateFromParams(new URLSearchParams("")).filters.freeOnly).toBe(false);
    const s = browseStateFromParams(new URLSearchParams("tab=free"));
    const next = browseStateInParams(new URLSearchParams("tab=free"), s);
    expect(next.get("tab")).toBeNull();
    expect(next.get("free")).toBe("1");
    // Turning Free off then stays off (tab=free no longer turns it back on).
    const off = browseStateInParams(next, { ...s, filters: { ...s.filters, freeOnly: false } });
    expect(browseStateFromParams(off).filters.freeOnly).toBe(false);
    // The Free chip is in Category (first and open), not the folded Price section.
    const sections = declutterFilterSections({ filters: NO_FILTERS, onChange: () => {}, maxMiles: null, onMaxMiles: () => {}, ask: { origin: { status: "none" }, guest: true, asked: false }, showDrops: false, sellerDelivery: false } as unknown as Parameters<typeof declutterFilterSections>[0]);
    expect(sections[0].key).toBe("category");
    const cat = render(<>{sections[0].content}</>);
    expect(within(cat.container).getByRole("button", { name: "Free" })).toBeTruthy();
    cat.unmount();
    const price = sections.find((x) => x.key === "price")!;
    const pr = render(<>{price.content}</>);
    expect(within(pr.container).queryByRole("button", { name: "Free" })).toBeNull();
    pr.unmount();
    // The guest's plain line, in English and Spanish, with no sign-up words.
    expect(enDeclBrowse["decl.guestFreeLine"]).toBe("Free things neighbors are giving away.");
    expect(esDeclutter["decl.guestFreeLine"]).toBeTruthy();
    expect(src("src/components/declutter/DeclutterGuestHome.tsx")).toContain('{freeLink && <p className="text-ds-13 text-muted-foreground" data-guest-free-line="">{t("decl.guestFreeLine")}</p>}');
  });

  it("FTU-1192: picking a day the listing is already past asks before making it free tonight; a newer listing saves at once", async () => {
    expect(autoFreeAgeDays(new Date(Date.now() - 16 * DAY - 1000).toISOString())).toBe(16);
    expect(autoFreeAgeDays(null)).toBeNull();
    const old = { title: "Dresser", startedAt: new Date(Date.now() - 16 * DAY).toISOString(), priceCents: 6000 };
    const a = wrap(<AutoFreeRow itemId="i1" rowClassName="" as="div" listing={old} />);
    const pick = await screen.findByRole("combobox", { name: "If it doesn't sell, make it free after" });
    fireEvent.change(pick, { target: { value: "7" } });
    const ask = await screen.findByText('Make "Dresser" free tonight?');
    expect(screen.getByText(/It has been up 16 days, so it becomes free this evening/)).toBeTruthy();
    expect(screen.getByText(/Your \$60 price is gone\./)).toBeTruthy();
    expect(h.autoFreeSet).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Keep my price" }));
    // The question that was shown leaves (waiting on THAT node, so the wait cannot pass on a first paint).
    await waitFor(() => expect(ask.isConnected).toBe(false));
    expect(screen.queryByText('Make "Dresser" free tonight?')).toBeNull();
    expect(h.autoFreeSet).toEqual([]);
    fireEvent.change(pick, { target: { value: "7" } });
    fireEvent.click(await screen.findByRole("button", { name: "Make it free tonight" }));
    await waitFor(() => expect(h.autoFreeSet).toEqual([7]));
    a.unmount();
    // Two days up: 7 days is still ahead, so it saves with no question.
    h.autoFreeSet = [];
    wrap(<AutoFreeRow itemId="i2" rowClassName="" as="div" listing={{ ...old, startedAt: new Date(Date.now() - 2 * DAY).toISOString() }} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "If it doesn't sell, make it free after" }), { target: { value: "7" } });
    await waitFor(() => expect(h.autoFreeSet).toEqual([7]));
    expect(screen.queryByText(/free tonight\?/)).toBeNull();
    expect(Object.keys(esListingParts)).toEqual(expect.arrayContaining(["lp.afNowTitle", "lp.afNowBody", "lp.afNowConfirm", "lp.afNowKeep"]));
    expect(enListingParts["lp.afNowKeep"]).toBe("Keep my price");
  });

  it("FTU-0984: the raise form is folded behind 'No Helpr yet? Offer more pay' and its field starts empty", async () => {
    wrap(<DeliveryRaisePanel orderId="o1" />);
    const open = await screen.findByRole("button", { name: "No Helpr yet? Offer more pay" });
    expect(screen.queryByLabelText("Add to the pay")).toBeNull();
    expect(screen.queryByRole("button", { name: "Raise the pay" })).toBeNull();
    fireEvent.click(open);
    expect((screen.getByLabelText("Add to the pay") as HTMLInputElement).value).toBe("");
    expect((screen.getByRole("button", { name: "Raise the pay" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("FTU-1279: the raise line no longer promises every Helpr sees it at once", async () => {
    wrap(<DeliveryRaisePanel orderId="o1" />);
    expect(await screen.findByText(/Helprs looking at deliveries see the new pay as soon as you pay\./)).toBeTruthy();
  });

  it("FTU-1279: a paid raise pings online Helprs in range who were not offered the delivery in the last hour", () => {
    const dir = resolve(REPO, "supabase/migrations");
    const fn = blankSqlComments(effectiveDefs(dir).get("helpr_task_offer_online")?.stmt ?? "").replace(/\s+/g, " ");
    expect(fn.length).toBeGreaterThan(1500);
    // DEC-197 (20261215090000): a reopen is an UPDATE too, so the raise is told apart by its trigger's name.
    expect(fn).toContain("v_raise boolean := TG_OP = 'UPDATE' AND TG_NAME = 'trg_helpr_tasks_offer_raise';");
    expect(fn).toContain("IF v_raise AND NEW.raised_cents <= OLD.raised_cents THEN RETURN NEW; END IF;");
    // Same recipients as a new delivery (online now, in radius, could take it), minus anyone offered it in the last hour.
    expect(fn).toContain("WHERE h.online_until > now() AND h.near_lat IS NOT NULL");
    expect(fn).toContain("AND NOT (v_raise AND EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = h.user_id AND n.declutter_ref = NEW.id AND n.created_at > now() - interval '1 hour'))");
    // Each offer names the delivery, and the raise has its own title (DEC-197 20261215090000: so does a reopen) (not the buyer's 'Delivery pay raised' receipt).
    expect(fn).toContain("PERFORM public.declutter_notice_ref(NEW.id); PERFORM public.declutter_notify(o.user_id, 'job_match', CASE WHEN v_raise THEN 'Delivery near you pays more' WHEN v_reopen THEN 'Delivery near you is open again' ELSE 'New delivery near you' END, format('$%s for a %s-mile trip · pickup in %s', CASE WHEN v_pay % 100 = 0 THEN (v_pay / 100)::text ELSE to_char(v_pay / 100.0, 'FM999990.00') END, NEW.trip_miles, NEW.pickup_area)");
    // The newest statement about the raise trigger creates it, on raised_cents going up, running that function.
    const stmts = migrationFiles(dir).flatMap((f) => blankSqlComments(readFileSync(resolve(dir, f), "utf8")).replace(/\s+/g, " ")
      .split(";").map((x) => x.trim())
      // FTU-1283: a later restatement of the function names the trigger in its body; only trigger statements count.
      .filter((x) => /\btrg_helpr_tasks_offer_raise\b/.test(x) && /^(CREATE|DROP) TRIGGER\b/i.test(x)));
    expect(stmts.length).toBeGreaterThan(1);
    expect(stmts[stmts.length - 1]).toBe("CREATE TRIGGER trg_helpr_tasks_offer_raise AFTER UPDATE OF raised_cents ON public.helpr_tasks FOR EACH ROW WHEN (NEW.raised_cents > OLD.raised_cents) EXECUTE FUNCTION public.helpr_task_offer_online()");
    // The Helpr's notice reads in Spanish too.
    expect(noticeInSpanish("Delivery near you pays more")).toBe("Una entrega cerca de usted paga más");
    expect(noticeInSpanish("$28 for a 7-mile trip · pickup in Mid City")).toBe("$28 por un viaje de 7 millas · recogida en Mid City");
  });

  it("FTU-0430 (review): the tip button's charge reads in Spanish too", async () => {
    expect(tipPayLabel(5)).toMatch(/^Pay \$\d+\.\d{2}$/);
    expect(tipPayLabel(undefined)).toBe("Tip");
    try {
      setLang("es");
      await ensureLangLoaded();
      expect(tipPayLabel(5)).toMatch(/^Pagar \$\d+\.\d{2}$/);
      expect(tipPayLabel(0)).toBe("Propina");
    } finally {
      __resetLangForTests();
    }
  });

  it("FTU-0430 + FTU-1276 + FTU-0995 + FTU-0996: tip button names the charge; the route map says Start shares location with each seller and buyer and names no one maps app", () => {
    const tip = src("src/components/declutter/DeliveryTipPanel.tsx");
    expect(tip).toContain('{busy ? tr("ddw.tip.opening") : valid ? tipPayLabel(dollars) : tr("ddw.tip.tip")}');
    expect(tip).not.toContain("`Tip ${centsLabel(cents)}`");
    const map = src("src/components/declutter/DeliveryRouteMap.tsx");
    expect(map).toContain('{tracking ? tr("ddv.map.stop") : tr("ddv.map.start")}');
    expect(enDeclSell["ddv.map.start"]).toBe("Start driving");
    expect(enDeclSell["ddv.map.stop"]).toBe("Stop sharing");
    expect(enDeclSell["ddv.map.consent"]).toContain("Each seller sees you until you pick up their item, and each buyer until you deliver theirs.");
    expect(enDeclSell["ddv.map.consent"]).toContain("they stop seeing you while you're in another maps app.");
    expect(enDeclSell["ddv.map.consent"]).not.toContain("Apple Maps");
    expect(map).not.toContain("Apple Maps");
    // The consent line sits above the button in body size, not 12px muted under it.
    expect(map.indexOf('<p className="text-ds-13">{tr("ddv.map.consent")}</p>')).toBeGreaterThan(-1);
    expect(map.indexOf('<p className="text-ds-13">{tr("ddv.map.consent")}</p>')).toBeLessThan(map.indexOf('{tracking ? tr("ddv.map.stop")'));
    // A location refusal stops sharing (the button goes back to Start driving).
    expect(map).toContain('if (e.code === e.PERMISSION_DENIED) { setLocError(tr("ddv.map.locOff")); setTracking(false); }');
  });

  it("FTU-0778 + FTU-1057: Bundle and save says Buy now on each joins one checkout; the ask says how it differs; no discount = the one-line rule above the ask", async () => {
    wrap(<BundleSaveBox summary={{ count: 3, capped: false, firstName: "Marie", free: false, pickup: true, offer: "Buy 2+, get 10% off" }} />);
    expect(screen.getByText("Marie's deal: Buy 2+, get 10% off. Tap Buy now on each item you want: they go into one checkout, with one pickup and one payment.")).toBeTruthy();
    expect(screen.getByText("Not ready to pay? Ask Marie for several at once below, and they have 48 hours to answer.")).toBeTruthy();
    const noBox = wrap(<BundleAsk item={item("i1", "Lamp", 2000)} others={[item("i2", "Rug", 1500)]} viewerId="b1" />);
    expect(await within(noBox.container).findByText(enDeclOffers["dof.ba.tapEach"])).toBeTruthy();
    expect(within(noBox.container).getByRole("button", { name: /Not ready to pay yet\? Ask the seller to hold several for you\./ })).toBeTruthy();
    noBox.unmount();
    const withBox = wrap(<BundleAsk item={item("i1", "Lamp", 2000)} others={[item("i2", "Rug", 1500)]} viewerId="b1" saveBoxShown />);
    await within(withBox.container).findByRole("button", { name: /Not ready to pay yet\?/ });
    expect(within(withBox.container).queryByText(enDeclOffers["dof.ba.tapEach"])).toBeNull();
  });

  it("DEC-092: the ask shows fee-included prices and one checkout total; the seller confirms before Accept", async () => {
    wrap(<BundleAsk item={item("i1", "Lamp", 2000)} others={[item("i2", "Rug", 1500)]} viewerId="b1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Not ready to pay yet\?/ }));
    // $20 + 5% + 70c on the item's own line (the running total under the list says it too, #12).
    expect(screen.getByRole("checkbox", { name: "Lamp" }).closest("label")?.textContent).toContain("$21.70");
    expect(screen.queryByText("$20")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Rug" }));
    expect(bundleCheckoutTotalCents([2000, 1500])).toBe(checkoutAmounts([2000, 1500]).totalCents);
    expect(screen.getByRole("button", { name: "Ask for these 2 ($37.45)" })).toBeTruthy(); // $35 + $1.75 + one 70c
    h.bundleRows = [req()];
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept all" }));
    expect(await screen.findByText("Accept 2 items for $35?")).toBeTruthy();
    expect(h.answered).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(h.answered).toEqual([null]));
  });

  it("DEC-092: picking one item of two, the confirm says 1 item, not 1 items (English and Spanish)", async () => {
    h.bundleRows = [req()];
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Rug" }));
    fireEvent.click(screen.getByRole("button", { name: "Accept 1 picked" }));
    expect(await screen.findByText("Accept 1 item for $20?")).toBeTruthy();
    expect(screen.queryByText(/1 items/)).toBeNull();
    expect(esDeclOffers["dof.br.confirmTitle1"]).toBe("¿Aceptar 1 artículo por {sum}?");
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(h.answered).toEqual([["i1"]]));
  });

  it("DEC-094: a failed read of Selling's bundle and trade lists shows a retry, never nothing", async () => {
    h.bundleError = new Error("network down");
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    expect(await screen.findByText("Couldn't load bundle requests")).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again|retry/i })).toBeTruthy();
    const buyer = wrap(<BundleRequestsSection side="buyer" userId="b1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(within(buyer.container).queryByText("Couldn't load bundle requests")).toBeNull();
    const trades = src("src/components/declutter/DeclutterTradeOffers.tsx");
    expect(trades).toContain('if (side === "seller" && q.isError) {');
    expect(trades).toContain('title={tr("dsl.tr.loadFailed")}');
  });

  it("DEC-097: the buyer's bundle line follows the cart: paid, missed, or still in the cart with its pay-by time", () => {
    const accepted = (status: "in_cart" | "paid" | "missed", by: string | null = null) => req({ status: "answered", items: [
      { item_id: "i1", price_cents: 2000, outcome: "accepted", title: "Lamp", line_status: status, checkout_by: by },
      { item_id: "i2", price_cents: 1500, outcome: "not_picked", title: "Rug" },
    ] });
    expect(buyerStatusWords(accepted("paid"))).toBe("The seller accepted 1 of 2. Paid. See your order in Buying.");
    expect(buyerStatusWords(accepted("missed"))).toBe("The seller accepted 1 of 2. You didn't pay in time, so they went back up.");
    expect(buyerStatusWords(accepted("in_cart", "2026-12-04T21:15:00Z"))).toMatch(/^The seller accepted 1 of 2\. They are in your cart: pay by \w{3} \d{1,2}:\d{2} [AP]M\. If you don't, it counts as a strike \(one for the whole checkout\)\.$/);
    expect(bundleItemChip(accepted("paid").items[0])).toBe("Paid");
    expect(bundleItemChip(accepted("missed").items[0])).toBe("Went back up");
    expect(bundleItemChip(accepted("in_cart").items[0])).toBe("In your cart");
    // The buyer took every accepted line out of their cart: no strike, so never "you didn't pay in time".
    const removed = accepted("missed");
    removed.items[0].line_status = "removed";
    expect(buyerStatusWords(removed)).toBe("The seller accepted 1 of 2. You took them out of your cart.");
    expect(esDeclOffers["dof.br.removed"]).toBe("El vendedor aceptó {a} de {n}. Los sacó de su carrito.");
    expect(src("src/lib/declutter/bundleRequest.ts")).toContain("declutter_cart_items(status,checkout_by)");
  });

  it("DEC-097: a seller cancel never reads like the buyer missed paying (all seller-canceled, and mixed with missed)", () => {
    const lines = (...st: ("missed" | "cancelled_by_seller" | "removed")[]) => req({ status: "answered", items: [
      ...st.map((status, k) => ({ item_id: `a${k}`, price_cents: 2000, outcome: "accepted" as const, title: `Item ${k}`, line_status: status, checkout_by: null })),
      { item_id: "z", price_cents: 1500, outcome: "not_picked" as const, title: "Rug" },
    ] });
    const all = lines("cancelled_by_seller", "cancelled_by_seller");
    expect(buyerStatusWords(all)).toBe("The seller accepted 2 of 3, then canceled. Nothing was charged.");
    expect(bundleItemChip(all.items[0])).toBe("The seller canceled it");
    expect(buyerStatusWords(lines("cancelled_by_seller", "removed"))).toBe("The seller accepted 2 of 3, then canceled. Nothing was charged.");
    // A line the buyer let lapse is still theirs: the mix says they missed paying, and each chip says its own story.
    const mix = lines("missed", "cancelled_by_seller");
    expect(buyerStatusWords(mix)).toBe("The seller accepted 2 of 3. You didn't pay in time, so they went back up.");
    expect(mix.items.map(bundleItemChip)).toEqual(["Went back up", "The seller canceled it", "Not picked"]);
    expect(esDeclOffers["dof.br.chipSellerCanceled"]).toBe("El vendedor lo canceló");
    expect(esDeclOffers["dof.br.sellerCanceled"]).toBe("El vendedor aceptó {a} de {n} y luego canceló. No se cobró nada.");
  });

  it("DEC-097: in Spanish the still-in-cart line is all Spanish, head included", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      const inCart = (by: string | null, gone = false) => req({ status: "answered", items: [
        { item_id: "i1", price_cents: 2000, outcome: "accepted", title: "Lamp", line_status: "in_cart", checkout_by: by },
        { item_id: "i2", price_cents: 1500, outcome: gone ? "unavailable" : "not_picked", title: "Rug" },
      ] });
      expect(buyerStatusWords(inCart("2026-12-04T21:15:00Z"))).toMatch(/^El vendedor aceptó 1 de 2\. Están en su carrito: pague antes de .+\.$/);
      expect(buyerStatusWords(inCart(null, true))).toBe("El vendedor aceptó 1 de 2 (vendidos mientras tanto: 1). Están en su carrito: pague dentro de 24 horas. Si no, cuenta como una falta (una por todo el pago).");
      expect(buyerStatusWords(inCart(null))).not.toMatch(/The seller|They are/);
    } finally {
      __resetLangForTests();
    }
    expect(enDeclOffers["dof.br.acceptedHeadGone"]).toBe("The seller accepted {a} of {n} ({g} sold meanwhile).");
  });

  it("FTU-0984 + FTU-1276: the raise button and line and the route map words have Spanish", () => {
    for (const k of ["ddv.raise.open", "ddv.raise.line", "ddv.map.start", "ddv.map.stop", "ddv.map.consent", "ddv.map.tapStart", "ddv.map.locOff"] as const) {
      expect(enDeclSell[k]).toBeTruthy();
      expect(esDeclSell[k]).toBeTruthy();
      expect(esDeclSell[k]).not.toBe(enDeclSell[k]);
    }
    expect(esDeclSell["ddv.map.consent"]).toContain(esDeclSell["ddv.map.stop"]);
    expect(esDeclSell["ddv.map.tapStart"]).toContain(esDeclSell["ddv.map.start"]);
    const raise = src("src/components/declutter/DeliveryRaisePanel.tsx");
    expect(raise).toContain('{tr("ddv.raise.open")}');
    expect(raise).toContain('{tr("ddv.raise.line")}');
    expect(raise).not.toContain("No Helpr yet? Offer more pay");
  });

  it("DEC-084 + DEC-096: the offer words say a missed checkout is a strike and say plainly what 'at most' means (English and Spanish)", () => {
    expect(enOffer["offer.help"]).toContain("check out within 24 hours or you get a strike");
    expect(enOffer["osw.checkout"]).toBe("You have 24 hours to check out (or it's a strike):");
    expect(esOffer["offer.help"]).toContain("recibe una falta");
    expect(esOffer["osw.checkout"]).toContain("falta");
    expect(enDeclOffers["dof.ba.intro"]).toContain("pay in that time or they go back up and you get a strike");
    expect(esDeclOffers["dof.ba.intro"]).toContain("recibe una falta");
    expect(enOffer["offer.atMost"]).toBe("That's the most you'd pay {phrase}. It can only go down: if the price drops, or if you check out more from this seller at the same time.");
    expect(enOfferCards["dof.atMost"]).toBe("That's the most you'd pay. It goes down if the price drops or you check out more from this seller together.");
    expect(esOffer["offer.atMost"]).not.toContain("Como máximo");
    expect(esOfferCards["dof.atMost"]).not.toContain("Como máximo");
  });

  it("FTU-0981: each delivery-chat button names the two other people in it, and the paused live map adds no second button", () => {
    for (const [side, name] of [["buyer", "Message the Helpr and seller"], ["seller", "Message the Helpr and buyer"], ["helpr", "Message the buyer and seller"]] as const) {
      const { unmount } = wrap(<DeliveryTalkButton taskId="t1" side={side} />);
      expect(screen.getByRole("button", { name })).toBeTruthy();
      unmount();
    }
    // Distinct from the order's two-person chat button ("Message the seller" / "Message the buyer").
    expect(enDeclDeliver["ddw.talk.btnBuyer"]).not.toBe("Message the seller");
    for (const k of ["ddw.talk.btnBuyer", "ddw.talk.btnSeller", "ddw.talk.btnHelpr"] as const) {
      expect(esDeclDeliver[k]).toBeTruthy();
      expect(esDeclDeliver[k]).not.toBe(enDeclDeliver[k]);
    }
    const views = src("src/components/declutter/DeclutterDeliveryViews.tsx");
    expect(views).toContain("<DeliveryTalkButton taskId={taskId} side={side} />}");
    expect(views).toContain('<DeliveryTalkButton taskId={taskId} side="seller" quiet />');
    expect(views).toContain('<DeliveryTalkButton taskId={t.task_id} side="helpr" />}');
    expect(views).not.toMatch(/<DeliveryTalkButton taskId=\{[^}]+\}( quiet)? \/>/);
    expect(src("src/components/declutter/DeliveryLiveMap.tsx")).not.toContain("DeliveryTalkButton");
  });

  it("FTU-1197: the Listing defaults intro no longer says listings already up never change; the rows that do change them say so", () => {
    expect(enListingParts["lp.ld.intro"]).toBe("These are filled in for you on each new item. Items already posted keep what they have, unless a choice below says it changes all your listings.");
    expect(enListingParts["lp.ld.intro"]).not.toContain("won't change");
    expect(esListingParts["lp.ld.intro"]).toContain("a menos que una opción de abajo diga que cambia todos sus anuncios");
    expect(esListingParts["lp.ld.intro"]).not.toContain("no cambian");
    // The two rows inside the card that act on listings already up each say it.
    expect(enDeclutter["decl.bundle.applies"]).toContain("every listing you have, even ones already up");
    expect(enListingParts["lp.ld.deliverOff"]).toContain("Your listings stop offering delivery");
  });

  it("FTU-1242 (note part): the exact-spot note says when the buyer and the delivery Helpr see the typed address", () => {
    render(<AddressNeedsExactSpot typedAddress="12 Bayou Rd" inexact={{ address: "12 Bayou Rd" }} locating={false} shareMyLocation={async () => null} />);
    const box = document.querySelector("[data-address-needs-exact-spot]") as HTMLElement;
    expect(box.textContent).toContain("The buyer who pays gets the address and this spot for directions. A delivery Helpr gets them when they take the job.");
    expect(box.textContent).not.toMatch(/people still see|Only your buyer sees|only marks/i);
    expect(esDeclSell["dsl.exactSpot.hereNow"]).toContain("El comprador que paga recibe la dirección y este lugar para llegar. Un Helpr de entregas los recibe cuando acepta el trabajo.");
    expect(enDeclSell["dsl.exactSpot.hereNow"]).not.toMatch(/\u2014/);
  });

  it("FTU-1242 (review): in Spanish the whole exact-spot note is Spanish, heading, help line and button included", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      render(<AddressNeedsExactSpot typedAddress="12 Bayou Rd" inexact={{ address: "12 Bayou Rd" }} locating={false} shareMyLocation={async () => null} />);
      const box = document.querySelector("[data-address-needs-exact-spot]") as HTMLElement;
      for (const k of ["dsl.exactSpot.head", "dsl.exactSpot.postNow", "dsl.exactSpot.noDelivery", "dsl.exactSpot.hereNow", "dsl.exactSpot.btn"] as const) expect(box.textContent).toContain(esDeclSell[k]);
      expect(screen.getByRole("button", { name: esDeclSell["dsl.exactSpot.btnAria"] })).toBeTruthy();
      expect(box.textContent).not.toMatch(/We found|You can post|Helpr delivery|I'm at this address/);
    } finally {
      __resetLangForTests();
    }
    for (const k of ["dsl.exactSpot.head", "dsl.exactSpot.postNow", "dsl.exactSpot.noDelivery", "dsl.exactSpot.hereNow", "dsl.exactSpot.btn", "dsl.exactSpot.btnAria", "dsl.exactSpot.finding", "dsl.exactSpot.used"] as const) {
      expect(enDeclSell[k]).toBeTruthy();
      expect(esDeclSell[k]).not.toBe(enDeclSell[k]);
    }
  });
});

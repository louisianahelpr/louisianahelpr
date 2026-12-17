/**
 * Fix queue 1203 Q3-31 (Declutter: first sale pickup, manager acts for a seller, item pickup words, Have a Helpr list
 * it). One test per finding, named with its id.
 *
 * @mutate src/components/declutter/FirstSalePickup.tsx |       {needs.defaults && !form.free && ( |       {false && (
 * @mutate src/components/declutter/ManagerActForSeller.tsx | onClick={() => setAsking("accept")}>{t("dof.accept")} | onClick={() => answer.mutate("accept")}>{t("dof.accept")}
 * @mutate src/components/declutter/ManagerActForSeller.tsx | onClick={() => setAsking("decline")}>{t("dof.sayNo")} | onClick={() => answer.mutate("decline")}>{t("dof.sayNo")}
 * @mutate src/components/declutter/ManagerPanel.tsx | g.can_offers && t("dsl.mgr.canOffers", { name }), | false,
 * @mutate src/components/declutter/ItemPickupBlock.tsx |   const showWords = !free && !isSeller; |   const showWords = false;
 * @mutate src/components/declutter/SellingSettingsRows.tsx |   if (price < SMALL_PRICE_CENTS) { |   if (false) {
 * @mutate src/components/declutter/HelprListExplainSheet.tsx | <SheetHero title={t("sf.hl.sheetTitle")} /> | <SheetHero title="How a Helpr helps you list" />
 * @mutate src/components/declutter/HelprListExplainSheet.tsx | const rows = [{ title: t("sf.hl.whoTitle"), line: t("sf.hl.whoLine") }, ...HELPR_LIST_KEYS | const rows = [{ title: "Who helps", line: "A local Helpr." }, ...HELPR_LIST_KEYS
 * @mutate src/components/declutter/SellItForMe.tsx | <SheetHero title={t("sf.hl.title")} /> | <SheetHero title={t("sf.sifm.title")} />
 * @mutate src/components/declutter/SellItForMe.tsx | {t("sf.hl.title")}</span> | {t("sf.sifm.title")}</span>
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | <MoreText title={t("sf.hl.title")} | <MoreText title="Have a Helpr list it"
 * @mutate src/components/declutter/FirstSalePickup.tsx | {tr(needs.pickup ? "sf.fs.porchMeansShort" : "sf.fs.porchMeansSaved")} | {tr(needs.pickup ? "sf.fs.porchMeansShort" : "sf.fs.porchMeans")}
 * @mutate src/components/declutter/ManagerActForSeller.tsx | {t("dsl.mgr.sellBodyTold", { title, seller: g.seller_first_name })} | {t("dsl.mgr.sellBody", { title })}
 * @mutate supabase/migrations/20261209082211_declutter_manager_offer_answer_tells_seller.sql | IF p_action = 'respond_offer' AND (v_result #>> '{}') IN ('accepted', 'declined') THEN | IF false THEN
 * @mutate supabase/migrations/20261209082211_declutter_manager_offer_answer_tells_seller.sql |       PERFORM public.declutter_notify(p_seller, 'declutter_offers', 'Offer accepted for you', |       PERFORM public.declutter_notify(v_mgr, 'declutter_offers', 'Offer accepted for you',
 * @mutate src/components/declutter/FirstSalePickup.tsx |           {form.free && `${tr("sf.fs.porchShort")} `}{tr("sf.fs.settingsAsk")}{" "} |           {tr("sf.fs.defaultsPorch")}{" "}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ managed: [] as unknown[][], ways: ["porch", "meetup"] as string[] }));

vi.mock("@/components/declutter/SellerAddressField", () => ({ SellerAddressField: () => <input aria-label="address" /> }));
vi.mock("@/components/declutter/AddressNeedsExactSpot", () => ({ AddressNeedsExactSpot: () => null }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<object>()),
  manageForSeller: async (...a: unknown[]) => { h.managed.push(a); return {}; },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchItemHandovers: async () => h.ways,
  fetchSellerCard: async () => ({ name: "Dana R" }),
  fetchGuestSellerFirstName: async () => "Dana",
}));

import { FirstSalePickup } from "@/components/declutter/FirstSalePickup";
import type { SellFlow } from "@/components/declutter/useSellFlowState";
import { ManagerActForSeller } from "@/components/declutter/ManagerActForSeller";
import { managedByWords } from "@/components/declutter/ManagerPanel";
import { ItemPickupBlock } from "@/components/declutter/ItemPickupBlock";
import { dropsValue } from "@/components/declutter/SellingSettingsRows";
import { HelprListExplainSheet, HELPR_LIST_ROWS } from "@/components/declutter/HelprListExplainSheet";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import type { ManagedOverview, ManagerGrant } from "@/lib/declutter/managerMode";
import { __resetLangForTests, ensureLangLoaded, setLang, t } from "@/lib/i18n/language";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const SRC = join(__dirname, "..", "..");
const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{ui}</MemoryRouter>
  </QueryClientProvider>,
);

afterEach(() => { cleanup(); h.managed = []; __resetLangForTests(); });

describe("Q3-31", () => {
  it("FTU-1228: a first listing says what porch pickup means and links to a safe meeting spot", () => {
    const s = {
      form: { pickupAddress: "", areaLabel: "", free: false },
      set: () => {}, place: { inexact: false, locating: false, shareMyLocation: () => {} }, windows: [], setWindows: () => {},
    } as unknown as SellFlow;
    wrap(<FirstSalePickup s={s} needs={{ pickup: true, times: false, defaults: true }} problem={null} />);
    const box = document.querySelector("[data-first-sale-porch]") as HTMLElement;
    // The address box already says only the buyer who pays sees it, so the porch line does not say it twice.
    expect(box.textContent).toBe("Porch pickup: put it out at this address during your pickup times. The buyer has already paid.A buyer can also send a local Helpr to pick it up and deliver it.Rather meet in a public place? Choose a safe meeting spot");
    const link = within(box).getByRole("link", { name: "Choose a safe meeting spot" });
    expect(link.getAttribute("href")).toBe("/declutter/settings?from=sell&focus=meetup"); // FTUD-185..191: opens on the meetup spot
    // Normal text, not the muted 13px line it used to hide in.
    expect(box.querySelector("p")!.className).toContain("text-foreground");
    // Porch pickup is said once: the defaults line no longer repeats it, and "Declutter settings" is a link.
    const defaults = document.querySelector("[data-first-sale-defaults]") as HTMLElement;
    expect(defaults.textContent).toBe("Change your selling settings any time in Declutter settings.");
    expect(within(defaults).getByRole("link", { name: "Declutter settings" }).getAttribute("href")).toBe("/declutter/settings?from=sell");
    expect(document.querySelector("[data-first-sale]")!.textContent!.match(/[Pp]orch/g)).toHaveLength(1);
    cleanup();
    // Address already saved: no address box, so the porch line keeps the privacy sentence and never says "this
    // address" (Q3-31 review: there is no address on screen to point at).
    wrap(<FirstSalePickup s={s} needs={{ pickup: false, times: true, defaults: true }} problem={null} />);
    const savedLine = document.querySelector("[data-first-sale-porch] p")!.textContent;
    expect(savedLine).toBe("Porch pickup: put it out at your pickup address during your pickup times. The buyer has already paid. Only the buyer who pays gets the address.");
    expect(savedLine).not.toContain("this address");
    expect(esSellForm["sf.fs.porchMeansSaved" as keyof typeof esSellForm]).not.toMatch(/esta dirección/);
    cleanup();
    // A free item has no porch box, so the defaults line still says where pickup is.
    const free = { ...s, form: { ...s.form, free: true } } as SellFlow;
    wrap(<FirstSalePickup s={free} needs={{ pickup: true, times: false, defaults: true }} problem={null} />);
    expect(document.querySelector("[data-first-sale-porch]")).toBeNull();
    expect(document.querySelector("[data-first-sale-defaults]")!.textContent).toBe("Pickup is from your porch. Change your selling settings any time in Declutter settings.");
    for (const k of ["sf.fs.porchMeansSaved", "sf.fs.porchMeansShort", "sf.fs.porchShort", "sf.fs.settingsAsk", "sf.fs.settingsLink", "sf.fs.safeSpotAsk", "sf.fs.safeSpotLink"] as const) {
      expect(enSellForm[k]).toBeTruthy();
      expect(esSellForm[k as keyof typeof esSellForm]).toBeTruthy();
    }
  });

  it("FTU-0847: under $20 the drop is said in dollars (the whole-dollar rounding), never as a small percent", () => {
    expect(dropsValue({ free: false, price: "8", floor: "4", drops: true, dropPct: 5 }, true)).toBe("Your price drops $1 each evening it doesn't sell, never below $4");
    expect(dropsValue({ free: false, price: "8", floor: "4", drops: true, dropPct: 5 })).toBe("$1 less each evening, lowest $4");
    // A bigger price keeps the percent (the rounding is small there).
    expect(dropsValue({ free: false, price: "40", floor: "20", drops: true, dropPct: 5 }, true)).toBe("Your price drops 5% each evening it doesn't sell, never below $20");
    expect(esListingParts["lp.sr.dropsStartDollars" as keyof typeof esListingParts]).toBeTruthy();
    expect(enListingParts["lp.sr.dropsFloorDollars"]).toBeTruthy();
  });

  it("FTU-1181 FTU-0876: the manager's Accept and Say no each ask first; the seller's line follows the parts", async () => {
    const g = { seller_id: "k1", seller_first_name: "Kaci" } as ManagerGrant;
    const o = {
      parts: { list: false, prices: false, offers: true, messages: false, pickups: false },
      items: [{ id: "i1", title: "Lamp", status: "live", price_cents: 4000, updated_at: "", photo_path: null }],
      offers: [{ id: "f1", item_id: "i1", amount_cents: 3000, awaiting: "seller", respond_by: "", buyer_first_name: "Ben" }],
      questions: [], orders: [],
    } as unknown as ManagedOverview;
    wrap(<ManagerActForSeller g={g} o={o} refresh={() => {}} />);
    const row = document.querySelector("[data-act-offer='f1']") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Accept" }));
    expect(h.managed).toEqual([]);
    const sheet = await waitFor(() => { const el = document.querySelector("[data-confirm-sheet='manager-accept-offer']"); if (!el) throw new Error("no sheet"); return el as HTMLElement; });
    expect(sheet.textContent).toContain("Sell Kaci's Lamp for $30?");
    // The seller now gets a notice naming the manager (20261209082211), so the sheet says she is told.
    expect(sheet.textContent).toContain("\"Lamp\": every other offer on it closes, and the buyer gets 24 hours to pay. Kaci is told.");
    fireEvent.click(within(sheet).getByRole("button", { name: "Not now" }));
    expect(h.managed).toEqual([]);
    fireEvent.click(within(row).getByRole("button", { name: "Say no" }));
    const no = await waitFor(() => { const el = document.querySelector("[data-confirm-sheet='manager-decline-offer']"); if (!el) throw new Error("no sheet"); return el as HTMLElement; });
    expect(no.textContent).toContain("Say no to $30?");
    expect(no.textContent).toContain("\"Lamp\": this offer ends, and the buyer is told it's a no. Kaci is told too.");
    expect(h.managed).toEqual([]);
    fireEvent.click(within(no).getByRole("button", { name: "Say no" }));
    await waitFor(() => expect(h.managed).toEqual([["k1", "respond_offer", { offer_id: "f1", action: "decline" }]]));

    expect(managedByWords({ manager_first_name: "Dana", can_offers: false, can_messages: false })).toBe("Dana can't put a new listing up. You approve each one first.");
    expect(managedByWords({ manager_first_name: "Dana", can_offers: true, can_messages: true }))
      .toBe("Dana can't put a new listing up. You approve each one first. Dana can accept or decline offers for you. Dana can answer buyers' questions for you.");
    for (const k of ["dsl.mgr.sellFor", "dsl.mgr.sellBodyTold", "dsl.mgr.noBodyTold", "dsl.mgr.canOffers", "dsl.mgr.canMessages"] as const) {
      expect(enDeclSell[k]).toBeTruthy();
      expect(esDeclSell[k as keyof typeof esDeclSell]).toBeTruthy();
    }
  });

  it("FTU-1181: the seller gets a notice when her manager accepts or says no to an offer", () => {
    // Behaviour (real roles, names hidden, the charged amount, counters quiet):
    // src/test/pglite/declutterManagerOfferAnswerTellsSeller.pglite.mjs (NEW_MIGRATION=skip is red). This pins the newest
    // declutter_manage: after respond_offer, an accept and a decline each notify p_seller, naming the manager.
    const defs = effectiveDefs(join(SRC, "..", "supabase", "migrations"));
    const def = defs.get("declutter_manage");
    expect(def?.file).toBe("20261209082211_declutter_manager_offer_answer_tells_seller.sql");
    const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");
    expect(body.length).toBeGreaterThan(5000);
    const after = body.slice(body.indexOf("act_as_seller_not_restored"));
    const block = /IF p_action = 'respond_offer' AND \(v_result #>> '\{\}'\) IN \('accepted', 'declined'\) THEN([\s\S]*?) END IF; END IF;/.exec(after)?.[1] ?? "";
    expect(block).toContain("PERFORM public.declutter_notify(p_seller, 'declutter_offers', 'Offer accepted for you',");
    expect(block).toContain("PERFORM public.declutter_notify(p_seller, 'declutter_offers', 'Offer declined for you',");
    expect(block.match(/public\.declutter_manager_first_name\(v_mgr\)/g)).toHaveLength(2);
    expect(block).toContain("The buyer has 24 hours to pay.");
    // The buyer's name is hidden as declutter_respond_offer hides it: on a Wanted reply and across a block or a ban.
    expect(block).toContain("v_offer.wanted_id IS NULL AND NOT public.declutter_names_hidden(v_offer.buyer_id, p_seller)");
  });

  it("FTU-0777 FTU-1765: the item page says what porch pickup and a safe spot mean, under each way", async () => {
    wrap(<ItemPickupBlock itemId="it1" sellerId="u2" guest={false} porchOk areaLabel="Lafayette" free={false} isSeller={false} showAddressNote readTimes={false} />);
    await waitFor(() => expect(document.querySelector("[data-item-pickup-words='meetup']")).not.toBeNull());
    expect(document.querySelector("[data-item-pickup-words='porch']")!.textContent).toBe("The seller leaves it on their porch or another safe place. No need to meet.");
    expect(document.querySelector("[data-item-pickup-words='meetup']")!.textContent).toBe(enDeclPanels["ho.words.meetup"]);
    // The address is still said once, at the end.
    expect(document.querySelector("[data-item-address-note]")!.textContent).toBe("Exact address after you pay");
    expect(esDeclPanels["pb.words.porch" as keyof typeof esDeclPanels]).toBeTruthy();
    cleanup();
    // The seller's own view gets no buyer explanation.
    wrap(<ItemPickupBlock itemId="it1" sellerId="u2" guest={false} porchOk areaLabel="Lafayette" free={false} isSeller showAddressNote readTimes={false} />);
    await waitFor(() => expect(document.querySelector("[data-pickup-way='porch']")).not.toBeNull());
    expect(document.querySelector("[data-item-pickup-words]")).toBeNull();
  });

  it("FTU-1235: one name, 'Have a Helpr list it', the sheet says who a Helpr is, and the hire line matches the flow", async () => {
    wrap(<HelprListExplainSheet open onClose={() => {}} />);
    expect(screen.getByText("How hiring a local Helpr works")).toBeTruthy();
    const dts = () => Array.from(document.querySelectorAll("[data-helpr-explain] dt")).map((d) => d.textContent);
    const dds = () => Array.from(document.querySelectorAll("[data-helpr-explain] dd")).map((d) => d.textContent);
    expect(dts()[0]).toBe("Who helps");
    expect(dds()[0]).toBe("A local Helpr: someone near you that you hire and pay through Louisiana Helpr, like any job.");
    // FTU-0842: with the ID check on (the signed-out default), the sheet ends on "Like any job" (the ID at the offer).
    expect(dts().slice(1)).toEqual([...HELPR_LIST_ROWS.map((r) => r.title), "Like any job"]);
    // The new words follow the member's language.
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    expect(screen.getByText(esSellForm["sf.hl.sheetTitle"])).toBeTruthy();
    expect(dts()[0]).toBe(esSellForm["sf.hl.whoTitle"]);
    expect(dds()[0]).toBe(esSellForm["sf.hl.whoLine"]);
    expect(t("sf.hl.title")).toBe("Pedir ayuda para vender");
    await act(async () => { __resetLangForTests(); });
    // One name everywhere: the chooser, the sell form's row and its sheet all read sf.hl.title.
    expect(enSellForm["sf.hl.title"]).toBe("Get help selling");
    const chooser = blankComments(readFileSync(join(SRC, "components/declutter/DeclutterSellChooser.tsx"), "utf8"));
    expect(chooser).toContain('<MoreText title={t("sf.hl.title")}');
    expect(chooser).not.toContain("A Helpr lists it");
    expect(chooser).not.toMatch(/>\s*Get help selling\s*</);
    const sifm = blankComments(readFileSync(join(SRC, "components/declutter/SellItForMe.tsx"), "utf8"));
    expect(sifm.match(/t\("sf\.hl\.title"\)/g)).toHaveLength(2); // FTU-0843: the entry row and the sheet's title
    expect(sifm).not.toContain('t("sf.sifm.title")');
    const sheetSrc = blankComments(readFileSync(join(SRC, "components/declutter/HelprListExplainSheet.tsx"), "utf8"));
    expect(sheetSrc).not.toMatch(/"How hiring a local Helpr works"|"Who helps"/);
    expect(sifm).toContain('t("gh.hireMoney")'); // FTU-0843: the hire line is the money line now
    expect(sifm).not.toContain('t("sf.sifm.hireBody")');
    expect(enSellForm["gh.hireMoney"]).toBe("You pay for their time and keep every sale.");
    expect(esSellForm["gh.hireMoney" as keyof typeof esSellForm]).toMatch(/paga por su tiempo/);
  });

  it("FTU-1180: each manager hit shows the member's photo and Send offer asks first (also proved in q1-03 DEC-524)", () => {
    const panel = readFileSync(join(process.cwd(), "src/components/declutter/ManagerPanel.tsx"), "utf8");
    expect(panel).toContain("data-member-hit-photo");
    expect(panel).toContain("src={m.avatar_url}");
    expect(panel).toContain('testId="manager-confirm"');
    expect(panel).toContain("onConfirm={() => send.mutate()}");
  });

  it("FTU-1696 (Help part only): Help says the lowest price starts at half the asking price and drops never go below it, in English and Spanish", () => {
    const help = readFileSync(join(process.cwd(), "src/pages/info/helpCenter/helpCenterContent.ts"), "utf8");
    expect(help).toContain("never goes below a private lowest price, which starts at half your asking price"); // FTU-1557 wording (ftu-11)
    expect(help).not.toContain("stopping above your lowest price");
    const es = readFileSync(join(process.cwd(), "src/pages/info/helpCenter/helpCenterContentEs.ts"), "utf8");
    expect(es).toContain("nunca baja de un precio mínimo privado, que empieza en la mitad de su precio");
  });

  it("FTU-1235: the Declutter home ways line ends in the one Get help selling name, Spanish matches", () => {
    expect(enDeclutter["decl.hv.ways"]).toMatch(/or get help selling$/);
    expect(enDeclutter["decl.hv.waysMoving"]).toMatch(/or get help selling$/);
    expect(esDeclutter["decl.hv.ways"]).toMatch(/o pedir ayuda para vender$/);
    expect(esDeclutter["decl.hv.waysMoving"]).toMatch(/o pedir ayuda para vender$/);
  });
});

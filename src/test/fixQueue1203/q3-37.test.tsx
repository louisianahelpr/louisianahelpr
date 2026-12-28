/**
 * Fix queue 1203, packet Q3-37 (mixed small items).
 *
 * DEC-576 (+ FTU-1635): the Declutter problems card's money decisions open a confirm with the dollars first, then
 * the phone's Face ID; the stuck-delivery decision says what happened; every decision button waits while one sends.
 * DEC-537 (+ FTU-1240) and FTU-1183: one "Waiting for your OK" approval step; the seller's statements sit ABOVE the
 * rows under "Before anything goes on sale"; Approve stays tappable and, tapped early, says to tick the box; a failed
 * read shows an error instead of hiding the card.
 * DEC-391 (+ FTU-0710, FTU-0711, FTU-1304, FTU-1075, FTU-1329): the Free tab says how free works, its empty state
 * has "Give something away", its floating pill gives away instead of selling, a heart says where saved items go,
 * and items past 25 miles sit under "Farther away".
 *
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | <Button onClick={() => setAsk("refund_buyer")} | <Button onClick={() => decide.mutate("refund_buyer")}
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | onClick={() => setAsk("stuck_helpr")} | onClick={() => stuck.mutate("helpr")}
 * @mutate src/components/admin/settings/DeclutterProblemConfirm.tsx |       if (f.fault === "seller") lines.push(`The buyer gets ${all} back to their card.`, | if (f.fault === "seller") lines.push(
 * @mutate src/components/declutter/ListedForYouCard.tsx |     if (!(await tax.confirm())) { |     if (false) {
 * @mutate src/components/declutter/ListedForYouCard.tsx | {t("lfs.ap.title")}</h2> | Waiting for your approval</h2>
 * @mutate src/components/declutter/ListedForYouCard.tsx |   if (listed.isError) return | if (false) return
 * @mutate src/components/declutter/DeclutterFreeView.tsx |       action={<><HideSectionCreateFab /> |       footnote={<><HideSectionCreateFab />
 * @mutate src/components/declutter/DeclutterFreeView.tsx |   const far = rows.filter((r) => r.miles != null && r.miles > FREE_NEAR_MILES); |   const far: typeof rows = [];
 * @mutate src/components/declutter/DeclutterHomeView.tsx | add={view === "free" ? { label | add={false ? { label
 * @mutate src/components/declutter/DeclutterFreeView.tsx |       {desktop ? ( |       {false ? (
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |       confirmConsequential("Decided: damaged | toast("Decided: damaged
 * @mutate src/components/declutter/DeclutterBrowseEmpty.tsx |             {only(filters.freeOnly) && !q && ( |             {false && (
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const st = vi.hoisted(() => ({
  calls: [] as unknown[][],
  rows: [] as unknown[],
  kase: null as unknown,
  listed: [] as unknown[],
  listedFails: false,
  windows: [] as unknown[],
  live: [] as unknown[],
  origin: { status: "none" } as Record<string, unknown>,
  desktop: false,
  confirmed: [] as string[],
}));

// TICK-1: a seller who never confirmed the statements, so the box is asked (once: src/test/fixQueue1203/tick-1.test.tsx).
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: vi.fn(async () => true) }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchOpenProblemsWithDetail: async () => st.rows,
  handoverPhotoUrl: async (p: string) => `https://signed.test/${p}`,
  adminDecideProblem: async (...a: unknown[]) => { st.calls.push(["decide", ...a]); return {}; },
  adminDecideDeliveryDamage: async (...a: unknown[]) => { st.calls.push(["damage", ...a]); return {}; },
  adminDecideStuckDelivery: async (...a: unknown[]) => { st.calls.push(["stuck", ...a]); return {}; },
  withDecideBy: async (rows: unknown[]) => rows,
}));
vi.mock("@/lib/declutter/adminProblemCase", () => ({ fetchProblemTalk: async () => [], fetchProblemCase: async () => st.kase }));
vi.mock("@/lib/declutter/listForSeller", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/listForSeller")>()),
  fetchListedForMe: vi.fn(async () => { if (st.listedFails) throw new Error("boom"); return st.listed; }),
  approveListedForMe: vi.fn(async (ids: string[]) => { st.calls.push(["approve", ids]); return ids.map((item_id) => ({ item_id, status: "live" })); }),
  declineListedForMe: vi.fn(async () => {}),
  editListedForMe: vi.fn(async () => {}),
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyPickupWindows: vi.fn(async () => st.windows),
  requestAiCheckWithRetry: vi.fn(async () => {}),
  fetchLiveItems: async () => st.live,
  fetchPhotos: async () => [],
  fetchWatching: async () => new Set(),
  setWatch: async () => "watching",
}));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: st.origin, askDevice: () => undefined, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null }),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => st.desktop }));
vi.mock("@/lib/declutter/adminShipping", async (orig) => ({ ...(await orig<object>()), fetchOrderExtras: async () => ({}) })); // FTUD-H8: the shipment facts read (20261212024256)
// DEC-576 review: a money decision's confirmation goes through the sanctioned confirmConsequential, not a bare toast.
vi.mock("@/lib/toastPolicy", async (orig) => ({
  ...(await orig<typeof import("@/lib/toastPolicy")>()),
  confirmConsequential: (m: unknown) => { st.confirmed.push(String(m)); return 1; },
}));

import { DeclutterProblemsCard } from "@/components/admin/settings/DeclutterProblemsCard";
import { decisionWords } from "@/components/admin/settings/DeclutterProblemConfirm";
import { ListedForYouCard } from "@/components/declutter/ListedForYouCard";
import { FreeView } from "@/components/declutter/DeclutterFreeView";
import { SELL_FREE_PATH } from "@/lib/declutter/sellChooser";
import { toast } from "sonner";

const toasts = () => vi.mocked(toast).mock.calls.map((c) => String(c[0]));

const Where = () => <p data-where="">{useLocation().pathname + useLocation().search}</p>;
function mount(ui: ReactNode, path = "/x") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[path]}><QueryClientProvider client={qc}><Routes>
      <Route path={path} element={ui} />
      <Route path="/declutter/sell" element={<Where />} />
    </Routes></QueryClientProvider></MemoryRouter>,
  );
}

const detail = (over: Record<string, unknown> = {}) => ({
  handover: "porch", order_status: "paid", items_cents: 3200, bundle_discount_cents: 0, delivery_cents: 0, premium_cents: 480, tax_cents: 0, total_cents: 3680,
  paid_at: "2026-10-15T12:00:00Z", item_titles: ["Oak side table"], item_photo_paths: [], buyer_name: "Hallie B", seller_name: "Sam S",
  set_out_photo_path: null, set_out_at: null, picked_up_photo_path: null, picked_up_at: null, picked_up_distance_m: null,
  confirmed_at: null, confirmed_by: null, helpr_delivery: false, ...over,
});
const problem = (over: Record<string, unknown> = {}) => ({
  id: "p1", order_id: "o1234567-0000", reporter_side: "buyer", reason: "not_as_described", note: "Leg broken.", photo_paths: [],
  created_at: "2026-10-16T12:00:00Z", detail: detail(), ...over,
});

beforeEach(() => {
  vi.mocked(toast).mockClear();
  st.calls = []; st.rows = []; st.kase = null; st.listed = []; st.listedFails = false; st.windows = []; st.live = [];
  st.origin = { status: "none" }; st.desktop = false; st.confirmed = [];
});

describe("Q3-37 DEC-576 / FTU-1635: Declutter problem decisions confirm first", () => {
  it("DEC-576 / FTU-1635: Refund the buyer sends nothing until the confirm, which states the dollars", async () => {
    st.rows = [problem()];
    mount(<DeclutterProblemsCard />);
    fireEvent.change(await screen.findByLabelText("Whose fault?"), { target: { value: "seller" } });
    fireEvent.click(screen.getByRole("button", { name: "Refund the buyer" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/The buyer gets all \$36\.80 back to their card\. The seller isn't paid and owes the card fee\./)).toBeTruthy();
    expect(within(dialog).getByText(/can't be undone/)).toBeTruthy();
    expect(st.calls).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, refund the buyer" }));
    await waitFor(() => expect(st.calls).toEqual([["decide", "p1", "refund_buyer", "seller", false, null, false]]));
    await waitFor(() => expect(st.confirmed).toContain("Decided: the buyer is refunded."));
    expect(toasts()).not.toContain("Decided: the buyer is refunded.");
  });

  it("DEC-576: Cancel in the confirm sends nothing", async () => {
    st.rows = [problem()];
    mount(<DeclutterProblemsCard />);
    // DEC-581 (Q4-55): "Whose fault?" starts unpicked; Pay the seller waits for a pick.
    fireEvent.change(await screen.findByLabelText("Whose fault?"), { target: { value: "none" } });
    fireEvent.click(await screen.findByRole("button", { name: "Pay the seller" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/The seller is paid for this sale\. The buyer gets none of the \$36\.80 back\./)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    // The dialog found open above closes on Cancel.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(st.calls).toEqual([]);
  });

  it("DEC-576: the stuck-delivery decision is confirmed and then says what happened", async () => {
    st.rows = [problem({ reporter_side: "helpr", reason: "other", detail: detail({ helpr_delivery: true, delivery_cents: 900, total_cents: 4580 }) })];
    st.kase = { helpr_accepted_at: "2026-10-16T09:00:00Z", helpr_picked_up_at: "2026-10-16T10:00:00Z", helpr_delivered_at: null };
    mount(<DeclutterProblemsCard />);
    const stuck = await waitFor(() => { const el = document.querySelector("[data-admin-stuck-delivery]"); if (!el) throw new Error("no stuck row"); return el as HTMLElement; });
    fireEvent.click(within(stuck).getByRole("button", { name: "Nobody's fault" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/less the \$9(\.00)? delivery fee and the card fee/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, nobody's fault" }));
    await waitFor(() => expect(st.calls).toEqual([["stuck", "p1", "none", null]]));
    await waitFor(() => expect(st.confirmed.some((m) => m.startsWith("Decided: nobody's fault."))).toBe(true));
  });

  it("DEC-576: the words for each decision name the money and the strike", () => {
    const d = detail() as Parameters<typeof decisionWords>[0]["detail"];
    expect(decisionWords({ decision: "refund_buyer", fault: "buyer", strike: true, falseReporter: null, partCents: null, detail: d }))
      .toBe("The buyer gets the item price back, not the $4.80 buyer fee. The seller isn't paid. The buyer gets a strike. This moves real money and can't be undone.");
    expect(decisionWords({ decision: "refund_buyer", fault: "none", strike: false, falseReporter: null, partCents: null, detail: d }))
      .toMatch(/^The buyer gets \$36\.80 back, less the card fee\./);
    expect(decisionWords({ decision: "refund_part", fault: "none", strike: false, falseReporter: null, partCents: 725, detail: d }))
      .toMatch(/^The buyer gets \$7\.25 back and keeps the item\./);
    expect(decisionWords({ decision: "pay_seller", fault: "buyer", strike: false, falseReporter: "buyer", partCents: null, detail: d }))
      .toContain("The buyer gets a strike for a false report.");
    expect(decisionWords({ decision: "delivery_damage", fault: "none", strike: false, falseReporter: null, partCents: null, detail: null }))
      .toMatch(/^The buyer gets everything they paid back\./);
  });

  it("DEC-576: no decision uses the suppressed toast.success any more", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/admin/settings/DeclutterProblemsCard.tsx"), "utf8"));
    expect(src).not.toContain("toast.success(");
    // DEC-576 review: every decision's success line (decide, stuck, damage) goes through confirmConsequential.
    expect(src.match(/confirmConsequential\(/g)?.length).toBe(3);
    expect(src).not.toMatch(/(?<![.\w])toast\(/);
    expect(src.match(/onClick=\{\(\) => setAsk\("/g)?.length).toBe(6);
  });
});

const listedRow = (over: Record<string, unknown> = {}) => ({
  item_id: "i1", job_id: "j1", title: "Oak dresser", price_cents: 4000, floor_price_cents: 4000, helpr_first_name: "Dana", sent_at: null, photo_count: 1, ...over,
});

describe("Q3-37 DEC-537 / FTU-1183 / FTU-1240: one Waiting for your OK step, the box first", () => {
  it("DEC-537 / FTU-1240: titled Waiting for your OK, statements above the rows under Before anything goes on sale", async () => {
    st.windows = [{ weekday: 1, starts_local: "17:00:00", ends_local: "20:00:00" }];
    st.listed = [listedRow()];
    mount(<ListedForYouCard userId="s1" />);
    expect(await screen.findByRole("heading", { name: "Waiting for your approval" })).toBeTruthy();
    const box = await waitFor(() => { const el = document.querySelector("[data-approval-statements]"); if (!el) throw new Error("no box yet"); return el as HTMLElement; });
    const list = document.querySelector("[data-listed-row]") as HTMLElement;
    expect(within(box).getByText("Before anything goes on sale")).toBeTruthy();
    expect(box.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((list.querySelector("div") as HTMLElement).className).toContain("justify-end");
  });

  it("FTU-1183: Approve is tappable before the tick; tapped, it says to tick the box and sends nothing", async () => {
    st.windows = [{ weekday: 1, starts_local: "17:00:00", ends_local: "20:00:00" }];
    st.listed = [listedRow()];
    mount(<ListedForYouCard userId="s1" />);
    await screen.findByText("Oak dresser");
    const approve = await waitFor(() => { const b = screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement; if (b.disabled) throw new Error("disabled"); return b; });
    fireEvent.click(approve);
    expect((await screen.findByRole("alert")).textContent).toBe("Tick the box above to approve.");
    expect(st.calls).toEqual([]);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.queryByText("Tick the box above to approve.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(st.calls).toEqual([["approve", ["i1"]]]));
  });

  it("FTU-1183: when every waiting listing is free, the free statements show", async () => {
    st.windows = [{ weekday: 1, starts_local: "17:00:00", ends_local: "20:00:00" }];
    st.listed = [listedRow({ price_cents: 0, floor_price_cents: 0 })];
    mount(<ListedForYouCard userId="s1" />);
    await screen.findByText("Oak dresser");
    await waitFor(() => expect(document.querySelector('[data-tax-statements="free"]')).not.toBeNull());
  });

  it("DEC-537: a failed read shows an error with Try again, not nothing", async () => {
    st.listedFails = true;
    mount(<ListedForYouCard userId="s1" />);
    expect(await screen.findByText("We couldn't load listings waiting for you.")).toBeTruthy();
  });

  it("DEC-537: the manager card uses the same statements block above its rows", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/declutter/ManagerWaitingForOk.tsx"), "utf8"));
    expect(src.indexOf("<ApprovalStatements")).toBeGreaterThan(-1);
    expect(src.indexOf("<ApprovalStatements")).toBeLessThan(src.indexOf("<ul"));
    expect(src).not.toContain("<TaxStatementsCheck");
    expect(src).toContain("waiting.isError");
  });
});

const freeItem = (n: number, lat: number) => ({
  id: `f${n}`, seller_id: "s2", status: "live", title: `Free thing ${n}`, description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
  price_cents: 0, current_price_cents: 0, area_label: "Mid City", area_lat: lat, area_lng: -91.15, created_at: "2026-11-16", live_at: "2026-11-16",
  porch_ok: false, accepts_offers: false,
});

describe("Q3-37 DEC-391 / FTU-0710 / FTU-0711 / FTU-1304 / FTU-1075 / FTU-1329: the Free tab explains itself", () => {
  it("FTU-0711 / DEC-391: the empty Free tab has Give something away, which opens Sell with Free on", async () => {
    st.live = [];
    mount(<FreeView userId="me" />);
    fireEvent.click(await screen.findByRole("button", { name: "Give something away" }));
    expect((await screen.findByText(SELL_FREE_PATH)).hasAttribute("data-where")).toBe(true);
  });

  it("FTU-0710 / FTU-1304 / FTU-1329: the list opens with how free works, and far items sit under Farther away", async () => {
    st.origin = { status: "ready", lat: 30.45, lng: -91.15, approximate: false };
    st.live = [freeItem(1, 30.46), freeItem(2, 32.5)];
    mount(<FreeView userId="me" />);
    expect(await screen.findByText("Free from neighbors. Open one, pick a pickup time and ask. The giver picks who gets it. Nothing is charged.")).toBeTruthy();
    const near = screen.getByTestId("declutter-free-list");
    const far = screen.getByTestId("declutter-free-farther");
    expect(within(near).getByText(/Free thing 1/i)).toBeTruthy();
    expect(within(far).getByText(/Free thing 2/i)).toBeTruthy();
    expect(screen.getByText("Farther away")).toBeTruthy();
  });

  it("FTU-1304: on desktop (no floating pill) a Free list with items has Give something away by the miles row", async () => {
    st.desktop = true;
    st.live = [freeItem(1, 30.46)];
    mount(<FreeView userId="me" />);
    const btn = await screen.findByRole("button", { name: "Give something away" });
    expect(btn.hasAttribute("data-free-give-away")).toBe(true);
    expect(btn.parentElement?.querySelector("[data-miles-from]")).toBeTruthy();
    fireEvent.click(btn);
    expect((await screen.findByText(SELL_FREE_PATH)).hasAttribute("data-where")).toBe(true);
  });

  it("FTU-1304: on the phone the list leaves it to the floating pill (no second button)", async () => {
    st.live = [freeItem(1, 30.46)];
    mount(<FreeView userId="me" />);
    await screen.findByText(/Free thing 1/i);
    expect(screen.queryByRole("button", { name: "Give something away" })).toBeNull();
  });

  it("FTU-1075: a heart on Free says where saved items go", async () => {
    st.live = [freeItem(1, 30.46)];
    mount(<FreeView userId="me" />);
    const card = (await screen.findByText(/Free thing 1/i)).closest("li") as HTMLElement;
    fireEvent.click(card.querySelector("[data-card-heart]") as HTMLElement);
    await waitFor(() => expect(toasts().length).toBeGreaterThan(0));
  });

  it("DEC-391 / FTU-1304: on Free the floating pill reads Give (DBR-17: the longer words spilled out of the round button) and opens Sell with Free on; strings in both languages", async () => {
    const home = blankComments(readFileSync(resolve(__dirname, "../../components/declutter/DeclutterHomeView.tsx"), "utf8"));
    // One SectionCreateFab (audit1110BuilderOneEasy pins `const fab = desktop || ownMainButton ? undefined : <SectionCreateFab`); on Free it
    // drops the "Sell" text and takes the Give away label + Sell-with-Free path instead.
    expect(home).toMatch(/const fab = desktop \|\| ownMainButton \? undefined : <SectionCreateFab section="declutter" text=\{view === "free" \? undefined : t\("decl\.hv\.sell"\)\} add=\{view === "free" \? \{ label: t\("decl\.fv\.giveAwayLabel"\), cta: t\("decl\.fv\.giveAwayFab"\), path: SELL_FREE_PATH \} : undefined\}/);
    const { enDeclutter } = await import("@/lib/i18n/enDeclutter");
    const { enDeclBrowse } = await import("@/lib/i18n/enDeclBrowse");
    const { esDeclutter } = await import("@/lib/i18n/esDeclutter");
    const { enListForSeller } = await import("@/lib/i18n/enListForSeller");
    const { esListForSeller } = await import("@/lib/i18n/esListForSeller");
    expect(enDeclutter["decl.fv.giveAwayFab"]).toBe("Give");
    for (const k of ["decl.fv.intro", "decl.fv.giveAway", "decl.fv.farther"] as const) expect(esDeclutter[k], k).toBeTruthy();
    expect(enDeclBrowse["decl.fv.giveAway"]).toBe("Give something away");
    expect(esDeclutter["decl.fv.giveAwayFab"]).toBe("Dar");
    for (const k of ["lfs.ap.title", "lfs.ap.statementsTitle", "lfs.ap.tickFirst", "lfs.ap.loadFailed"] as const) {
      expect(enListForSeller[k], k).toBeTruthy();
      expect(esListForSeller[k], k).toBeTruthy();
    }
  });
});

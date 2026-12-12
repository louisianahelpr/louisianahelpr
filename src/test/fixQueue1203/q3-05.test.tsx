/**
 * Fix queue 12-03, packet Q3-05 (Jobs: HomeDashboard, GetStartedGuide, enOffer). One test per finding, named by its id.
 *
 * @mutate src/lib/i18n/enDeclOffers.ts |  Not ready? Tap Remove in your cart, no strike. | 
 * @mutate src/components/declutter/OfferSentWhatNext.tsx |  <span className="block">{t("osw.removeNoStrike")}</span></>, state: "later" }, | </>, state: "later" },
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (opts.tour) out.unshift("tour"); |
 * @mutate src/components/tour/TourReplayHost.tsx | onDone={() => { markTourSeen(userId); setOpen(false); }} | onDone={() => { setOpen(false); }}
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |     if (opts.fewJobs && picks.length === 0) out = | if (false) out =
 * @mutate src/pages/home/homeDashboard/ForSaleNearYou.tsx |   const heading = loc ? t("home.ns.forSale") : t("home.ns.forSaleNew"); |   const heading = t("home.ns.forSale");
 * @mutate src/pages/home/homeDashboard/homeFirstExtras.tsx | className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-1 last:pb-0 sm:flex-nowrap" | className="flex items-center gap-3 py-2.5 first:pt-1 last:pb-0"
 * @mutate src/pages/home/homeDashboard/comingUp.ts |   const ids = new Set(todoIds.flatMap((id) => (id.startsWith("dh-") ? [id, `d-${id.slice(3)}`] : [id]))); |   const ids = new Set(todoIds);
 * @mutate src/pages/home/homeDashboard/comingUp.ts |     return { ...td, meta: t(key, { day, time: r.time }), to: r.to }; |     return td;
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts |   const named = viewer === "poster" ? namedPosterTask(job, line.id, helperNames, line.deadline, now) : null; |   const named = null;
 * @mutate src/pages/home/homeDashboard/NewMemberHome.tsx | {t(onFile ? "home.ns.noJobs" : "home.ns.noJobsLa")} | {t("home.ns.noJobs")}
 * @mutate src/pages/home/homeDashboard/homePlace.ts |     enabled: !device && profileHasPlace, |     enabled: false,
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx | onClick={() => navigate("/fees")} | onClick={() => {}}
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx | onClick={() => navigate("/safety")} | onClick={() => navigate("/fees")}
 * @mutate src/lib/i18n/enDeclBuy.ts | the item goes back up for sale. 3 strikes pause buying and selling until one goes away. | the item goes back up for sale.
 * @mutate src/lib/i18n/esDeclPanels.ts | el artículo vuelve a la venta. 3 faltas pausan comprar y vender hasta que una se borre. | el artículo vuelve a la venta.
 * @mutate src/lib/i18n/enDeclOffers.ts |  3 strikes pause Declutter for you. Not ready? | Not ready? 
 * @mutate src/pages/home/homeDashboard/nextUpStates.ts |       label: who ? t("home.wait.on", { name: who }) : t("home.wait.reply"), |       label: who ? `Waiting on ${who}` : "Waiting on a reply",
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";

const db = vi.hoisted(() => ({
  counts: {} as Record<string, number>,
  rows: {} as Record<string, unknown[]>,
  loc: null as { lat: number; lng: number } | null,
  profile: null as Record<string, unknown> | null,
  rpcArgs: [] as Array<{ fn: string; args: unknown }>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const op of ["select", "eq", "neq", "in", "order", "limit", "or", "is", "not"]) c[op] = () => c;
    c.then = (ok: (v: unknown) => unknown) =>
      Promise.resolve({ data: db.rows[table] ?? [], count: db.counts[table] ?? 0, error: null, status: 200 }).then(ok);
    return c;
  };
  const storage = { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://photos.test/${p}` } }) }) };
  return { supabase: { from: (t: string) => chain(t), rpc: (fn: string, args?: unknown) => { db.rpcArgs.push({ fn, args }); return Promise.resolve({ data: db.rows[`rpc:${fn}`] ?? [], error: null }); }, storage } };
});
vi.mock("@/hooks/useUserLocation", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getCachedUserLocation: () => db.loc,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: db.profile, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: vi.fn(), gate: (_k: string, go: () => void) => go, gatedProps: () => ({}) }),
}));
vi.mock("@/lib/haptics", () => { const n = () => {}; return { hapticLight: n, hapticMedium: n, hapticSuccess: n }; });
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const { OfferSentWhatNext } = await import("@/components/declutter/OfferSentWhatNext");
const { GetStartedGuide, guideSteps } = await import("@/pages/home/homeDashboard/GetStartedGuide");
const { markTourSeen } = await import("@/components/tour/tourSeen");
const { NewMemberHome } = await import("@/pages/home/homeDashboard/NewMemberHome");
const ForSaleNearYou = (await import("@/pages/home/homeDashboard/ForSaleNearYou")).default;
const { sectionCardLines } = await import("@/pages/home/homeDashboard/useHomeSummary");
const { NeedsYouList } = await import("@/pages/home/homeDashboard/homeFirstExtras");
const { notInNeedsYou, withPickupTimes, deriveComingUp } = await import("@/pages/home/homeDashboard/comingUp");
const { deriveNeedsYouTodos } = await import("@/pages/home/homeDashboard/needsYouTodos");
const { deriveWaiting } = await import("@/pages/home/homeDashboard/nextUpStates");
const { en } = await import("@/lib/i18n/en");
const { es } = await import("@/lib/i18n/es");
const { setLang, ensureLangLoaded, t } = await import("@/lib/i18n/language");

const code = (f: string) => blankComments(readFileSync(f, "utf8"));
function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}
function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/home"]}>
        <Routes><Route path="*" element={<>{children}<Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
const ITEM = { id: "i1", seller_id: "s1", status: "live", title: "Oak rocking chair", category: "furniture", condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 4000, area_label: "Mid City", area_lat: 30.45, area_lng: -91.15, live_at: "2026-11-13" };
const forSaleRows = () => ({ declutter_items: [ITEM], declutter_item_photos: [{ item_id: "i1", storage_path: "s1/i1/a.jpg", position: 0 }] });

beforeEach(() => {
  db.counts = {};
  db.rows = {};
  db.loc = null;
  db.profile = null;
  db.rpcArgs = [];
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  setLang("en");
});

describe("Q3-05", () => {
  it("FTU-1050 FTU-0774 FTU-1766: before an offer goes, it says an accepted item not paid or removed is a strike, and Remove is not", () => {
    // FTUD-136: the offer box says the strike in one short line; what strikes lead to and Remove sit on the accepted screen.
    expect(en["offer.help"]).toContain("check out within 24 hours or you get a strike");
    expect(es["offer.help"]).toContain("recibe una falta");
    expect(en["dof.yo.checkoutBy"]).toContain("3 strikes pause Declutter for you. Not ready? Tap Remove in your cart, no strike.");
    expect(es["dof.yo.checkoutBy"]).toContain("3 faltas pausan Declutter para usted. ¿No está listo? Toque Quitar en su carrito, sin penalización");
    // FTU-0774 FTU-1766 (review): the cart's strike line says what strikes lead to, the same rule as the account page.
    expect(en["dbuy.checkOutBy"]).toBe("Check out by {by}. If you don't, you get a Declutter strike and the item goes back up for sale. 3 strikes pause buying and selling until one goes away.");
    expect(es["dbuy.checkOutBy"]).toBe("Pague antes de {by}. Si no, recibe una falta de Declutter y el artículo vuelve a la venta. 3 faltas pausan comprar y vender hasta que una se borre.");
    expect(en["acct.declutterStrikeEnds"]).toContain("At 3 strikes you can't buy or sell on Declutter until one goes away.");
    for (const k of ["dbuy.checkOutBy", "offer.help"] as const) expect(en[k], k).not.toMatch(/—|!/);
    expect(es["osw.removeNoStrike"]).toBeTruthy();
    render(wrap(<OfferSentWhatNext cents={2000} onClose={() => {}} onBrowse={() => {}} />));
    expect(screen.getByText("Not ready? Remove it from your cart, no strike.")).toBeTruthy();
    cleanup();
    render(wrap(<OfferSentWhatNext cents={2000} outcome={{ kind: "accepted", checkoutBy: new Date(Date.now() + 86_400_000).toISOString() }} onClose={() => {}} onBrowse={() => {}} />));
    expect(screen.getByText("Not ready? Remove it from your cart, no strike.")).toBeTruthy();
  });

  it("FTU-0106: Take a quick tour is Get started's first row, opens the tour, and ticks once the tour closes", async () => {
    expect(guideSteps([], true, false, false, { tour: true })[0]).toBe("tour");
    expect(guideSteps([], true, false, false)).not.toContain("tour");
    render(wrap(<GetStartedGuide userId="u1" fresh declutterOpen hasPhoto={false} alertsOff={false} tour />));
    const card = await screen.findByTestId("get-started");
    const first = card.querySelector("[data-checklist-step]")!;
    expect(first.getAttribute("data-checklist-step")).toBe("tour");
    expect(first.textContent).toContain("Take a quick tour");
    expect(first.hasAttribute("data-done")).toBe(false);
    fireEvent.click(first);
    expect(screen.getByTestId("where").textContent).toBe("/home?tour=1");
    act(() => markTourSeen("u1"));
    expect(card.querySelector('[data-checklist-step="tour"]')!.hasAttribute("data-done")).toBe(true);
    // The tour host writes it on Skip and on Done (both call onDone).
    expect(code("src/components/tour/TourReplayHost.tsx")).toContain("onDone={() => { markTourSeen(userId); setOpen(false); }}");
    // Help's link already reads "Take a quick tour" (Q3-03 FTU-0168), the same words as this row.
    expect(en["acct.help.tour"]).toBe("Take a quick tour");
    expect(es["home.gs.tour"]).toBe("Ver un recorrido rápido");
  });

  it("FTU-0071 (review): while Get started shows, one small line under it links to How fees work and Staying safe", async () => {
    expect(en["home.gs.fees"]).toBe("How fees work");
    expect(en["home.gs.safety"]).toBe("Staying safe");
    expect(es["home.gs.fees"]).toBe("Cómo funcionan las tarifas");
    expect(es["home.gs.safety"]).toBe("Cómo cuidarse");
    render(wrap(<GetStartedGuide userId="u1" fresh declutterOpen hasPhoto={false} alertsOff={false} tour />));
    const card = await screen.findByTestId("get-started");
    const help = card.querySelector("[data-get-started-help]")!;
    expect(help.textContent).toBe("How fees work · Staying safe");
    expect(card.querySelector('[data-checklist-step="tour"]')).not.toBeNull();
    fireEvent.click(help.querySelector("[data-get-started-fees]")!);
    expect(screen.getByTestId("where").textContent).toBe("/fees");
    fireEvent.click(help.querySelector("[data-get-started-safety]")!);
    expect(screen.getByTestId("where").textContent).toBe("/safety");
  });

  it("FTU-0068 V-084: Get started says what the app is, and each start step has a plain line saying what it means", async () => {
    expect(en["home.gs.sub"]).toBe("One account to hire help, find work, and buy or sell with neighbors. Start with what you came for.");
    render(wrap(<GetStartedGuide userId="u1" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    const card = await screen.findByTestId("get-started");
    expect(card.textContent).toContain(en["home.gs.sub"]);
    const sub = (k: string) => card.querySelector(`[data-checklist-step="${k}"] [data-checklist-step-sub]`)?.textContent;
    expect(sub("apply")).toBe("Earn money helping a neighbor with a task.");
    expect(sub("list")).toBe("Sell something you don't need on Declutter.");
    expect(sub("post")).toBe("Need a hand? Say what you need and your price. Pay by card and you're only charged when you hire.");
    for (const k of ["home.gs.applySub", "home.gs.listSub", "home.gs.postSub", "home.gs.shopSub", "home.gs.tourSub"] as const) {
      expect(es[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(/—|!/);
    }
  });

  it("FTU-0070: buyers get a step, and with almost no open jobs the buying step and the items for sale lead", async () => {
    expect(guideSteps([], true, false, false, { shop: true, fewJobs: true })).toEqual(["shop", "list", "apply", "skills", "post", "photo"]);
    expect(guideSteps([], true, false, false, { shop: true, fewJobs: false })).toEqual(["apply", "skills", "list", "shop", "post", "photo"]);
    expect(guideSteps([], false, false, false, { shop: true, fewJobs: true })).not.toContain("shop");
    // Home's guide with one open job: shop leads, and it ticks from a saved item.
    db.rows["rpc:get_ranked_open_jobs"] = [{ id: "j1", title: "Rake leaves", distance_band: null, budget: 50, pricing_mode: "fixed" }];
    render(wrap(<GetStartedGuide userId="u1" fresh declutterOpen hasPhoto={false} alertsOff={false} shop />));
    const card = await screen.findByTestId("get-started");
    expect(card.querySelector("[data-checklist-step]")!.getAttribute("data-checklist-step")).toBe("shop");
    expect(card.textContent).toContain("Find a deal on Declutter");
    cleanup();
    db.counts = { declutter_watchlist: 1 };
    render(wrap(<GetStartedGuide userId="u2" fresh declutterOpen hasPhoto={false} alertsOff={false} shop />));
    expect((await screen.findByTestId("get-started")).querySelector('[data-checklist-step="shop"]')!.hasAttribute("data-done")).toBe(true);
    cleanup();
    // New-member Home: for sale above the one job; with no jobs, one plain line where the strip would be.
    db.counts = {};
    db.rows = { ...forSaleRows(), "rpc:get_ranked_open_jobs": [{ id: "j1", title: "Rake leaves", distance_band: null, budget: 50, pricing_mode: "fixed" }] };
    const { container } = render(wrap(<NewMemberHome userId="me" sell guide={null} />));
    await screen.findByText("Oak rocking chair");
    await screen.findByText("Rake leaves");
    const order = [...container.querySelectorAll("[data-home-for-sale], [data-home-jobs-near]")].map((el) => (el.hasAttribute("data-home-for-sale") ? "sale" : "jobs"));
    expect(order).toEqual(["sale", "jobs"]);
    expect(container.querySelector("[data-home-no-jobs]")).toBeNull();
    cleanup();
    db.rows = { ...forSaleRows(), "rpc:get_ranked_open_jobs": [] };
    render(wrap(<NewMemberHome userId="me" sell guide={null} />));
    // No place known here (no device fix, no profile), so the line says Louisiana (FTU-0069 review).
    expect((await screen.findByText("No open jobs in Louisiana yet. We'll let you know when one is posted.")).hasAttribute("data-home-no-jobs")).toBe(true);
  });

  it("FTU-0069: with no place known Home never says near you: the sale row is New on Declutter and the Jobs card counts open jobs", async () => {
    db.rows = forSaleRows();
    render(wrap(<ForSaleNearYou userId="me" />));
    expect(await screen.findByText("New on Declutter")).toBeTruthy();
    expect(screen.queryByText("For sale near you")).toBeNull();
    cleanup();
    db.loc = { lat: 30.45, lng: -91.15 };
    render(wrap(<ForSaleNearYou userId="me" />));
    expect(await screen.findByText("For sale near you")).toBeTruthy();
    expect(sectionCardLines({ jobs: null, declutter: null }, 0, { jobs: 2 }).jobs).toBe("2 open jobs");
    expect(es["home.c.openJobs"]).toBe("{n} trabajos abiertos");
  });

  it("FTU-0069 (review): with no device fix, Home uses the profile's place; with no place at all the empty line says Louisiana", async () => {
    // A saved position on the profile and no device fix: the jobs read is sent it, and the sale row says near you.
    db.profile = { latitude: "30.2241", longitude: "-92.0198", zip_code: null, parish: null };
    db.rows = { ...forSaleRows(), "rpc:get_ranked_open_jobs": [] };
    render(wrap(<NewMemberHome userId="me" sell guide={null} />));
    expect(await screen.findByText("For sale near you")).toBeTruthy();
    expect((await screen.findByText("No open jobs near you yet. We'll let you know when one is posted.")).hasAttribute("data-home-no-jobs")).toBe(true);
    const sent = db.rpcArgs.filter((c) => c.fn === "get_ranked_open_jobs").map((c) => c.args as Record<string, unknown>);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((a) => a.p_lat === 30.2241 && a.p_lng === -92.0198)).toBe(true);
    cleanup();
    // Only a parish on file: its centre is the place.
    db.profile = { latitude: null, longitude: null, zip_code: null, parish: "Lafayette" };
    db.rpcArgs = [];
    render(wrap(<NewMemberHome userId="me" sell guide={null} />));
    await screen.findByText("No open jobs near you yet. We'll let you know when one is posted.");
    const parish = db.rpcArgs.filter((c) => c.fn === "get_ranked_open_jobs").map((c) => c.args as Record<string, unknown>);
    expect(parish.length).toBeGreaterThan(0);
    expect(parish.every((a) => typeof a.p_lat === "number" && typeof a.p_lng === "number")).toBe(true);
    cleanup();
    // No device fix and nothing on the profile: never "near you".
    db.profile = { latitude: null, longitude: null, zip_code: null, parish: null };
    db.rpcArgs = [];
    render(wrap(<NewMemberHome userId="me" sell guide={null} />));
    expect((await screen.findByText("No open jobs in Louisiana yet. We'll let you know when one is posted.")).hasAttribute("data-home-no-jobs")).toBe(true);
    expect(screen.queryByText(/near you/i)).toBeNull();
    expect(db.rpcArgs.filter((c) => c.fn === "get_ranked_open_jobs").every((c) => !("p_lat" in (c.args as object)))).toBe(true);
    expect(es["home.ns.noJobsLa"]).toBe("Todavía no hay trabajos abiertos en Luisiana. Le avisamos cuando se publique uno.");
  });

  it("V-076 V-077: on a phone a Needs you row puts its button under the words, and the job name is never cut", () => {
    const todos = [
      { id: "p-1", section: "jobs", title: "Confirm they arrived", meta: "You hired · SEED Repaint a porch railing on the back", to: "/jobs/1", action: "Open job" },
      { id: "p-2", section: "jobs", title: "Confirm they arrived", meta: "You hired · SEED TEST Clean gutters", to: "/jobs/2", action: "Open job" },
    ] as Parameters<typeof NeedsYouList>[0]["todos"];
    const { container } = render(<NeedsYouList todos={todos} total={2} rest={0} open={false} onToggle={() => {}} sectionOf={() => ({ Icon: () => null, label: "Jobs" })} onGo={() => {}} />);
    const row = container.querySelector('[data-next-up-row="0"]')!;
    expect(row.className.split(" ")).toEqual(expect.arrayContaining(["flex-wrap", "sm:flex-nowrap"]));
    expect(row.querySelector("div")!.className).toContain("basis-[calc(100%-2.25rem)]");
    expect(row.querySelector('[data-next-up-row-action="0"]')!.className.split(" ")).toEqual(expect.arrayContaining(["ml-9", "sm:ml-0"]));
    // The meta (with the job name) gets the full row width on a phone; FTU-0102 keeps it to 2 wrapped lines, never 1 cut line.
    for (const meta of container.querySelectorAll("[data-next-up-meta]")) expect(meta.className).not.toMatch(/truncate|line-clamp-1\b/);
    expect(screen.getByText("You hired · SEED Repaint a porch railing on the back")).toBeTruthy();
  });

  it("V-077 (review): two confirm-arrival rows each name their Helpr and job in the bold title; approve rows name the job", () => {
    const NOW = Date.parse("2054-11-07T22:00:00Z");
    const base = { pendingApplicantCounts: {}, appliedApps: [], shopOrders: [], backout: new Map() };
    // Arrived and waiting on the poster's confirm (collapsedStatusSentence's confirm_arrival fixture shape).
    const arrived = (id: string, title: string, helper: string) => ({
      id, title, status: "in_progress", payment_status: "escrow", customer_id: "me", helper_id: helper, date_needed: "2054-11-07", start_time: "15:00",
      helper_confirmed_at: "2054-11-07T18:00:00Z", poster_confirmed_at: "2054-11-01T00:00:00Z", helper_on_the_way_at: "2054-11-07T20:00:00Z", helper_arrived_at: "2054-11-07T21:00:00Z",
    }) as never;
    const jobs = [arrived("j1", "Repaint a porch railing", "h1"), arrived("j2", "Clean gutters", "h2")];
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      const todos = deriveNeedsYouTodos({ ...base, postedJobs: jobs, helperNames: { h1: "Hallie Hebert", h2: "Remy L." } }, NOW);
      const titles = todos.map((td) => td.title);
      expect(titles).toEqual(expect.arrayContaining(["Did Hallie arrive for Repaint a porch railing?", "Did Remy arrive for Clean gutters?"]));
      // No name known: "your Helpr", still with the job.
      expect(deriveNeedsYouTodos({ ...base, postedJobs: [jobs[0]] }, NOW).map((td) => td.title)).toEqual(["Did your Helpr arrive for Repaint a porch railing?"]);
      // Rendered, each row's bold title carries its own job.
      const { container } = render(<NeedsYouList todos={todos} total={todos.length} rest={0} open={false} onToggle={() => {}} sectionOf={() => ({ Icon: () => null, label: "Jobs" })} onGo={() => {}} />);
      const shown = [...container.querySelectorAll("[data-next-up-row]")].map((r) => r.textContent ?? "");
      expect(shown.some((s) => s.includes("Did Hallie arrive for Repaint a porch railing?"))).toBe(true);
      expect(shown.some((s) => s.includes("Did Remy arrive for Clean gutters?"))).toBe(true);
      // Approve: the job in the bold line, named Helpr when known.
      const done = { ...(jobs[0] as object), helper_completed_at: "2054-11-07T21:30:00Z", poster_confirmed_arrival_at: "2054-11-07T21:05:00Z" } as never;
      expect(deriveNeedsYouTodos({ ...base, postedJobs: [done], helperNames: { h1: "Hallie Hebert" } }, NOW)[0].title).toMatch(/^Approve Hallie's work on Repaint a porch railing/);
    } finally {
      vi.useRealTimers();
    }
    expect(es["todo.didArrive"]).toBe("¿Llegó {name} para {job}?");
    expect(es["todo.didArriveHelpr"]).toBeTruthy();
    expect(es["todo.approveOn"]).toBeTruthy();
    expect(es["todo.approveHelprOn"]).toBeTruthy();
  });

  it("V-082: a porch sale's Coming up row says to set the item out for the buyer's pickup", () => {
    expect(t("home.cu.putOut", { what: "Woven basket" })).toBe("Set out Woven basket for the buyer's pickup");
    expect(es["home.cu.putOut"]).toContain("{what}");
    expect(es["home.cu.putOut"]).not.toBe("Dejar afuera {what}");
  });

  it("V-086: a paid pickup says you paid and where to look, and is not listed again in Coming up", () => {
    expect(en["dt.pickUpMeta"]).toBe("You paid · open the order for the pickup time and place");
    expect(es["dt.pickUpMeta"]).not.toBe("Comprando · pagado, falta recogerlo");
    const row = (id: string) => ({ id, section: "declutter" as const, role: "buying" as const, title: "Pick up Woven basket", at: 1, day: "Sat, Dec 5", time: "9:00 AM", to: "/declutter" });
    const out = notInNeedsYou([row("d-o1"), row("d-o2")], ["dh-o1"], null);
    expect(out.rows.map((r) => r.id)).toEqual(["d-o2"]);
    expect(out.inNeedsYou).toBe(1);
  });

  it("V-086 (review): after the dedupe, the booked pickup day and time still show on Home, on the Needs you row, and it opens the order", () => {
    const now = Date.parse("2026-12-01T15:00:00Z");
    const slot = "2026-12-05T15:00:00Z";
    const line = (side: "buyer" | "seller", order: string, handover = "meet") => ({ id: `l-${order}`, status: "paid", order_id: order, order_status: "paid", handover, my_side: side, item_title: "Woven basket" }) as never;
    const cart = [line("buyer", "o1"), line("seller", "o2", "porch"), line("buyer", "o3")];
    const bookings = [{ order_id: "o1", slot_start: slot }, { order_id: "o2", slot_start: slot }] as never;
    const rows = deriveComingUp({ postedJobs: [], appliedApps: [], cart, bookings, myOrders: [], shopOrders: [] }, now);
    const todos = [
      { id: "dh-o1", section: "declutter", title: "Pick up Woven basket", meta: en["dt.pickUpMeta"], to: "/declutter?tab=buying", action: "Open order" },
      { id: "dh-o2", section: "declutter", title: "Hand over Woven basket", meta: en["dt.handOverMeta"], to: "/declutter?tab=selling", action: "Open sale" },
      { id: "dh-o3", section: "declutter", title: "Pick up Woven basket", meta: en["dt.pickUpMeta"], to: "/declutter?tab=buying", action: "Open order" },
    ];
    const out = withPickupTimes(todos, rows);
    const time = new Date(slot).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const day = new Date(slot).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    expect(out[0].meta).toBe(`You paid · pick it up ${day} at ${time}`);
    expect(out[0].to).toBe("/declutter?tab=buying&order=o1");
    expect(out[1].meta).toBe(`Sold · set it out by ${day} at ${time}`);
    expect(out[1].to).toBe("/declutter?tab=selling&order=o2");
    // No slot booked: the to-do keeps its own words and list.
    expect(out[2]).toBe(todos[2]);
    // The d- rows are left out of Coming up, and the time is on the to-do Home draws.
    expect(notInNeedsYou(rows, out.map((td) => td.id), null).rows).toEqual([]);
    const { container } = render(<NeedsYouList todos={out as never} total={3} rest={0} open={false} onToggle={() => {}} sectionOf={() => ({ Icon: () => null, label: "Declutter" })} onGo={() => {}} />);
    expect(container.textContent).toContain(`You paid · pick it up ${day} at ${time}`);
    expect(code("src/pages/home/homeDashboard/useHomeSummary.ts")).toContain("todos: withPickupTimes(todos, upcoming),");
    expect(es["home.cu.paidAt"]).toContain("{time}");
    expect(es["home.cu.soldPorchAt"]).toContain("{day}");
  });

  it("FTU-0069 (review): one open job reads 1 open job, in English and in Spanish", async () => {
    setLang("en");
    expect(sectionCardLines({ jobs: null, declutter: null }, 0, { jobs: 1 }).jobs).toBe("1 open job");
    expect(sectionCardLines({ jobs: null, declutter: null }, 0, { jobs: 3 }).jobs).toBe("3 open jobs");
    setLang("es");
    await ensureLangLoaded();
    expect(sectionCardLines({ jobs: null, declutter: null }, 0, { jobs: 1 }).jobs).toBe("1 trabajo abierto");
    expect(sectionCardLines({ jobs: null, declutter: null }, 0, { jobs: 3 }).jobs).toBe("3 trabajos abiertos");
    setLang("en");
  });

  it("FTU-0081: Home's waiting words, loading line and banner close read Spanish in Español", async () => {
    const job = { id: "j1", title: "Rake leaves", status: "open", helper_id: null } as never;
    const apps = [{ id: "a1", status: "pending", helper_id: "me", posterName: "Travis Broussard", job }] as never;
    setLang("es");
    await ensureLangLoaded();
    const w = deriveWaiting([], {}, apps);
    expect(w?.label).toBe("Esperando a Travis");
    expect(w?.title).toBe("Usted se postuló · Rake leaves");
    expect(t("home.wait.helprs")).toBe("Esperando a los Helprs");
    expect(t("home.loading")).toBe("Cargando…");
    setLang("en");
    expect(code("src/pages/home/homeDashboard/nextUpStates.ts")).not.toMatch(/`Waiting on|"Waiting on|"You applied|"Continuing another day"|side: "You/);
    expect(code("src/components/DashboardRouteSkeleton.tsx")).toContain('t("home.loading")');
    expect(code("src/components/GiftGuidesPromo.tsx")).toContain('wordInLang("yp.giftClose", "Close the gift guides banner")');
    expect(es["yp.giftClose"]).toBeTruthy();
    expect(es["yp.giveawayClose"]).toBeTruthy();
  });
});

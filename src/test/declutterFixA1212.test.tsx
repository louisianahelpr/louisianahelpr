/**
 * Declutter fix packets R1-R3 (12-12, branch dfix-a-1212): the sell screen's copy, back arrow, help panel and photo
 * problem; the Add a Helpr panel's words and buttons; the delivery stop's Picked up step and its "nobody there" hint.
 *
 * @mutate src/lib/i18n/enSellForm.ts | "sf.youGet": "You get at this price", | "sf.youGet": "You get if it sells today",
 * @mutate src/lib/i18n/enDeclutter.ts | never below your lowest price.", | never below your lowest price",
 * @mutate src/components/declutter/useSellBack.ts | hasInAppHistory(key) ? navigate(-1) : navigate("/declutter?tab=selling") | navigate("/declutter?tab=selling")
 * @mutate src/components/declutter/SellOneScreen.tsx | <AppPage title={tr(form.free ? "sf.giveItAway" : "sf.sellAnItem")} onBack={goBack} narrow> | <AppPage title={tr(form.free ? "sf.giveItAway" : "sf.sellAnItem")} backTo="/declutter?tab=selling" narrow>
 * @mutate src/components/help/HelpEntryPanel.tsx |           {onDeclutter && ( |           {false && (
 * @mutate src/components/declutter/SellOneScreen.tsx |           {problemAt("photos")}\n          {/* "Sell it for me" | {/* "Sell it for me"
 * @mutate src/lib/i18n/enDeclDeliver.ts | "ddw.add.moveBody2": "Post a quick job, and a local Helpr | "ddw.add.moveBody2": "Book a local Helpr, and a local Helpr
 * @mutate src/components/declutter/DeclutterAddHelpr.tsx | <Button key={k} asChild variant="outline" | <Button key={k} asChild variant="ghost"
 * @mutate src/components/declutter/StopActions.tsx |     if (now < new Date(slotStart).getTime() - PICKUP_OPENS_MIN_BEFORE * 60_000) return null;\n    return <p | return null; if (now) return <p
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RouteStop } from "@/lib/helprTasks/api";
import { blankComments } from "./helpers/blankNonCode";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => ({ lat: 30.5, lng: -91.15 }) }));
vi.mock("@/lib/helprTasks/api", () => ({
  fetchMyDeliveryStrikes: async () => 0,
  fetchTaskView: async () => ({ handed_over_at: null, stuck_stage: null, source_kind: "declutter_delivery" }),
  markPickedUp: vi.fn(), markDelivered: vi.fn(), reportPickupNoShow: vi.fn(), uploadTaskPhoto: vi.fn(),
}));

import { useSellBack } from "@/components/declutter/useSellBack";
import HelpEntryPanel from "@/components/help/HelpEntryPanel";
import { StopActions } from "@/components/declutter/StopActions";

const ROOT = resolve(__dirname, "../..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

describe("R1 sell screen", () => {
  it("FTU-0881 / FTU-1247: 'You get' reads as a sentence and the drop line ends with a period, in Spanish too", () => {
    expect(enSellForm["sf.youGet"]).toBe("You get at this price");
    expect(esSellForm["sf.youGet"]).toBe("Usted recibe a este precio");
    expect(enDeclutter["decl.lwn.dropDetail"].endsWith(".")).toBe(true);
    expect(esDeclutter["decl.lwn.dropDetail"].endsWith(".")).toBe(true);
  });

  it("FTU-1256: the tax box heading says what the tick is for", () => {
    expect(enSellForm["sf.taxHead"]).toBe("Before you post, confirm it's yours");
    expect(esSellForm["sf.taxHead"]).toBe("Antes de publicar, confirme que es suyo");
  });

  function Probe() {
    const back = useSellBack();
    const { pathname, search } = useLocation();
    return <button type="button" onClick={back}>{`at ${pathname}${search}`}</button>;
  }
  it("FTU-1254: back goes to where the member came from; a cold open falls back to Selling", () => {
    const warm = render(<MemoryRouter initialEntries={["/declutter", "/declutter/sell"]} initialIndex={1}><Probe /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "at /declutter/sell" }));
    expect(screen.getByRole("button", { name: "at /declutter" })).toBeTruthy();
    warm.unmount();
    render(<MemoryRouter initialEntries={["/declutter/sell"]}><Probe /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "at /declutter/sell" }));
    expect(screen.getByRole("button", { name: "at /declutter?tab=selling" })).toBeTruthy();
    // Both sell screens use it, never a fixed Selling tab.
    for (const f of ["src/components/declutter/SellOneScreen.tsx", "src/components/declutter/DeclutterSellChooser.tsx"]) {
      const src = code(f);
      expect(src, f).not.toContain('backTo="/declutter?tab=selling"');
      expect((src.match(/onBack=\{goBack\}/g) ?? []).length, f).toBeGreaterThan(0);
    }
  });

  it("FTU-1789: Help on a Declutter screen offers how Declutter works; elsewhere it doesn't", () => {
    const ref = { current: document.createElement("button") };
    document.body.appendChild(ref.current);
    const a = render(<MemoryRouter initialEntries={["/declutter/sell"]}><HelpEntryPanel anchorRef={ref} onClose={() => {}} onGetHelp={() => {}} /></MemoryRouter>);
    const link = screen.getByTestId("help-entry-declutter");
    expect(link.getAttribute("href")).toBe("/help#faq-declutter");
    expect(link.textContent).toBe("How Declutter works");
    a.unmount();
    render(<MemoryRouter initialEntries={["/jobs"]}><HelpEntryPanel anchorRef={ref} onClose={() => {}} onGetHelp={() => {}} /></MemoryRouter>);
    expect(screen.queryByTestId("help-entry-declutter")).toBeNull();
    expect(screen.getByTestId("help-entry-answers")).toBeTruthy();
  });

  it("FTU-1790: the photo problem sits under the photos, above the Sell it for me card", () => {
    const src = code("src/components/declutter/SellOneScreen.tsx");
    const problem = src.indexOf('problemAt("photos")');
    const sellForMe = src.indexOf("<SellItForMeEntry />");
    expect(problem).toBeGreaterThan(0);
    expect(sellForMe).toBeGreaterThan(0);
    expect(problem).toBeLessThan(sellForMe);
  });
});

describe("R3 Add a Helpr", () => {
  it("FTU-0994 / FTU-1167: it says a job is posted, says what a Helpr is, and uses the shared Button", () => {
    for (const k of ["ddw.add.moveBody2", "ddw.add.handBody2"] as const) {
      expect(enDeclDeliver[k]).toMatch(/^Post a quick job/);
      expect(enDeclDeliver[k]).toContain("(a neighbor who does odd jobs)");
      expect(enDeclDeliver[k]).not.toMatch(/\bBook\b/);
      expect(esDeclDeliver[k]).toMatch(/^Publique un trabajo rápido/);
      expect(enDeclDeliver[k]).not.toContain("—");
    }
    const src = code("src/components/declutter/DeclutterAddHelpr.tsx");
    expect(src).not.toMatch(/className=\{btn\}/);
    expect(src).toMatch(/<Button key=\{k\} asChild variant="outline"/);
  });
});

describe("R2 delivery stop", () => {
  const stop = (minsFromNow: number) => ({
    seq: 1, task_id: "t1", kind: "pickup", status: "accepted", title: "Blue mug", size: "small", area: "Downtown",
    address: "900 North 3rd Street", lat: 30.45, lng: -91.18, place: "door", items: [],
    slot_start: new Date(Date.now() + minsFromNow * 60_000).toISOString(), slot_end: new Date(Date.now() + (minsFromNow + 30) * 60_000).toISOString(),
    arrive_at: null, late: false, leg_miles: 1, address_shows_at: null, handed_over_at: null,
  }) as unknown as RouteStop;
  const show = (s: RouteStop) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<QueryClientProvider client={qc}><StopActions stop={s} userId="u1" /></QueryClientProvider>);
  };

  it("FTU-1289: at the pickup, before the no-show report opens, it says to wait and from when; the report link is not there yet", () => {
    show(stop(-5));
    const wait = document.querySelector("[data-seller-away-wait]");
    expect(wait?.textContent).toMatch(/^If nobody's there, wait\. From .+ you can report it here\.$/);
    expect(document.querySelector("[data-seller-away-link]")).toBeNull();
    expect((screen.getByRole("button", { name: "Picked up" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("FTU-1289: a day ahead there is no wait hint; after 15 minutes the report link replaces it", () => {
    const a = show(stop(24 * 60));
    expect(document.querySelector("[data-seller-away-wait]")).toBeNull();
    a.unmount();
    show(stop(-20));
    expect(document.querySelector("[data-seller-away-wait]")).toBeNull();
    expect(document.querySelector("[data-seller-away-link]")).not.toBeNull();
  });
});

/**
 * Vinted vs Declutter items 4-9 (owner OK 12-11 11 PM, ~/.lh-shots/vinted-vs-declutter-1211-ranked.md).
 * 4: the photo draft's box guess (box + piece count) is preselected in Ship it, marked as a guess, easy to change.
 * 5: a pickup-only category says why in one plain line instead of the Ship it row vanishing.
 * 6: "List another item" shows after posting even when the listing waits on a check.
 * 7: the seller's bundle discount shows at the price field, with a Change link.
 * 8: a safety line on Baby and kids and Toys and games listings (seller and buyer), blocking nothing.
 * 9: the review step says what the code does: a quick automatic check, most listings go live right away.
 *
 * @mutate src/lib/declutter/shipOptions.ts | pieces >= 4 ? at + 1 : at | at
 * @mutate src/components/declutter/ShipItRow.tsx | const [pending, setPending] = useState<ShipPreset \| null>(guess); | const [pending, setPending] = useState<ShipPreset \| null>(null);
 * @mutate src/components/declutter/ShipItRow.tsx |   if (on && small && pickupOnly) { |   if (false) {
 * @mutate src/components/declutter/ListedWhatNext.tsx |       secondary={{ label: t("decl.lwn.another"), onClick: () => navigate(SELL_START_PATH) }} |       secondary={shareable ? { label: t("decl.lwn.another"), onClick: () => navigate(SELL_START_PATH) } : undefined}
 * @mutate src/components/declutter/SellBundleLine.tsx |   if (!pct) return null; |   return null;
 * @mutate src/components/declutter/KidsSafetyLine.tsx | new Set(["baby_kids", "toys_games"]) | new Set(["baby_kids"])
 * @mutate src/lib/i18n/enDeclutter.ts | "We run a quick automatic check. Most listings go live right away." | "Someone from Louisiana Helpr checks it"
 * @mutate src/components/declutter/useSellFlowState.ts |       moveShipGuess(id);\n |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ ship: true, bundle: 10 as number | null, items: {} as Record<string, Record<string, unknown>> }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => (k === "declutter_shipping" ? state.ship : k === "declutter") }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/lib/declutter/sellBundlePct", async () => await vi.importActual("@/lib/declutter/sellBundlePct"));
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => state.bundle }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchShipOptions: async () => ({ preset: null }),
  setShipOptions: async (_id: string, preset: string | null) => ({ preset }),
  fetchItem: async (id: string) => state.items[id] ?? null,
  fetchItemDropState: async () => ({ sale_mode: null, last_price_drop_on: null }),
  fetchPhotos: async () => [],
}));

import { ShipItRow } from "@/components/declutter/ShipItRow";
import { ListedWhatNext } from "@/components/declutter/ListedWhatNext";
import { SellBundleLine } from "@/components/declutter/SellBundleLine";
import { KidsSafetyLine } from "@/components/declutter/KidsSafetyLine";
import { moveShipGuess, rememberShipGuess, shipGuessFor, suggestShipBox, PENDING_GUESS } from "@/lib/declutter/shipOptions";
import { sanitizeDraft } from "../../supabase/functions/declutter-ai-draft/sanitize";
import { en } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enListingParts";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const code = (f: string) => readFileSync(resolve(__dirname, "../..", f), "utf8");
const wrap = (ui: React.ReactNode, entry: Parameters<typeof MemoryRouter>[0]["initialEntries"] = ["/"]) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={entry}>{ui}</MemoryRouter></QueryClientProvider>);
};

beforeEach(() => {
  state.ship = true;
  state.bundle = 10;
  localStorage.clear();
});

describe("VD-4: a suggested box from the photo draft", () => {
  it("picks the draft's box, one size up for 4+ pieces, nothing for big or pickup-only items", () => {
    expect(suggestShipBox({ shipBox: "small_box", pieces: 1, deliverySize: "small", category: "kitchen" })).toBe("small_box");
    expect(suggestShipBox({ shipBox: "small_box", pieces: 4, deliverySize: "small", category: "kitchen" })).toBe("medium_box");
    expect(suggestShipBox({ shipBox: "large_box", pieces: 6, deliverySize: "small", category: "kitchen" })).toBe("large_box");
    expect(suggestShipBox({ shipBox: "envelope", pieces: 1, deliverySize: "large", category: "kitchen" })).toBeNull();
    expect(suggestShipBox({ shipBox: "small_box", pieces: 1, deliverySize: "small", category: "electronics" })).toBeNull();
    expect(suggestShipBox({ shipBox: "none", pieces: 1, deliverySize: "small", category: "kitchen" })).toBeNull();
  });

  it("the photo tool asks for the box and pieces, and its answer keeps them", () => {
    const src = code("supabase/functions/declutter-ai-draft/index.ts");
    expect(src).toMatch(/ship_box: \{ type: "string", enum: \["envelope", "small_box", "medium_box", "large_box", "none"\] \}/);
    expect(src).toMatch(/\$\{SHIP_BOX_RULE\}/);
    expect(src).toMatch(/shipBox: draft\.shipBox \?\? null,/);
    const d = sanitizeDraft({ title: "Mugs", description: "Four mugs", category: "kitchen", delivery_size: "small", condition_stars: 4, possibly_banned: false, price_dollars: 8, price_reason: "x", ship_box: "small_box", pieces: 4 }, 1);
    expect(d && { shipBox: d.shipBox, pieces: d.pieces }).toEqual({ shipBox: "small_box", pieces: 4 });
  });

  it("the guess rides from the form to the posted listing and starts picked, marked as a guess", async () => {
    expect(code("src/components/declutter/SellAiDraft.tsx")).toMatch(/rememberShipGuess\(PENDING_GUESS, suggestShipBox\(d\)\)/);
    expect(code("src/components/declutter/useSellFlowState.ts")).toMatch(/moveShipGuess\(id\);/);
    rememberShipGuess(PENDING_GUESS, "medium_box");
    moveShipGuess("i9");
    expect(shipGuessFor("i9")).toBe("medium_box");
    expect(shipGuessFor(PENDING_GUESS)).toBeNull();
    wrap(<ul><ShipItRow itemId="i9" small category="kitchen" rowClassName="row" /></ul>);
    const box = await screen.findByRole("radio", { name: "Medium box, 12 × 9 × 6 in, up to 3 lb" });
    expect(box.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Our guess from the photos. Tap another box to change it.")).toBeTruthy();
  });
});

describe("VD-5: pickup only says why", () => {
  it("electronics shows one plain line, not an empty space", async () => {
    const { container } = wrap(<ul><ShipItRow itemId="e1" small category="electronics" rowClassName="row" /></ul>);
    await waitFor(() => expect(container.querySelector("[data-ship-pickup-only]")).not.toBeNull());
    expect(container.textContent).toBe("Pickup only. We can't mail electronics or appliances yet, because many have batteries.");
  });
});

describe("VD-6 and VD-9: after posting a listing that waits on a check", () => {
  it("offers List another item, and the check step says it is automatic", async () => {
    state.items.c = { id: "c", title: "Chair", status: "pending_review", current_price_cents: 1500, live_at: null };
    wrap(<ListedWhatNext />, [{ pathname: "/declutter", search: "?tab=selling", state: { justListed: { itemId: "c", status: "pending_review" } } }]);
    expect(await screen.findByRole("button", { name: "List another item" })).toBeTruthy();
    const text = screen.getByTestId("what-next-sheet").textContent ?? "";
    expect(text).toContain("We run a quick automatic check. Most listings go live right away.");
    expect(text).not.toMatch(/Someone from Louisiana Helpr/);
  });

  it("Spanish says the same", async () => {
    setLang("es");
    await ensureLangLoaded();
    try {
      const { t } = await import("@/lib/i18n/language");
      expect(t("decl.lwn.checks")).toBe("Hacemos una revisión automática rápida. La mayoría de los anuncios salen enseguida.");
      expect(t("decl.lwn.another")).toBe("Publicar otro artículo");
    } finally {
      __resetLangForTests();
    }
  });
});

describe("VD-7: the bundle discount at the price field", () => {
  it("says Buy 2+, N% off with a Change link when on, nothing when off", async () => {
    const a = wrap(<SellBundleLine />);
    expect(await screen.findByText(/Your bundle discount is on: buy 2\+, 10% off\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Change" }).getAttribute("href")).toBe("/declutter/settings?from=sell");
    a.unmount();
    state.bundle = null;
    const b = wrap(<SellBundleLine />);
    await new Promise((r) => setTimeout(r, 30));
    expect(b.container.querySelector("[data-sell-bundle]")).toBeNull();
    expect(code("src/components/declutter/SellOneScreen.tsx")).toMatch(/<SellBundleLine \/><SellOffersToggle s=\{s\} \/>/);
  });
});

describe("VD-8: a safety line on kids and toy listings", () => {
  it("shows for baby_kids and toys_games, to seller and buyer, with the cpsc.gov recalls link; never elsewhere", () => {
    for (const cat of ["baby_kids", "toys_games"]) {
      const { container, unmount } = wrap(<KidsSafetyLine category={cat} seller={false} />);
      expect(container.textContent).toMatch(/batteries[\s\S]*small magnets[\s\S]*recalls/);
      expect(container.querySelector("a")?.getAttribute("href")).toBe("https://www.cpsc.gov/Recalls");
      unmount();
    }
    const seller = wrap(<KidsSafetyLine category="toys_games" seller />);
    expect(seller.container.querySelector('[data-kids-safety="seller"]')).not.toBeNull();
    seller.unmount();
    const other = wrap(<KidsSafetyLine category="furniture" seller={false} />);
    expect(other.container.textContent).toBe("");
    expect(code("src/components/declutter/SellOneScreen.tsx")).toMatch(/<KidsSafetyLine category=\{form\.category\} seller \/>/);
    expect(code("src/components/declutter/DeclutterItemView.tsx")).toMatch(/<KidsSafetyLine category=\{it\.category\} seller=\{false\} \/>/);
  });
});

describe("EN and ES stay in sync, plain words", () => {
  it("every new key has Spanish and no em dash", async () => {
    const keys = ["lp.sh.pickupOnly", "lp.sh.guess", "decl.bundle.sellLine", "decl.bundle.change", "decl.safety.seller", "decl.safety.buyer", "decl.safety.link", "decl.lwn.checks"] as const;
    expect(keys.length).toBeGreaterThan(5);
    setLang("es");
    await ensureLangLoaded();
    try {
      const { t } = await import("@/lib/i18n/language");
      for (const k of keys) {
        const es = t(k as never);
        expect(es).not.toBe((en as Record<string, string>)[k]);
        expect(`${es} ${(en as Record<string, string>)[k]}`).not.toMatch(/—/);
      }
    } finally {
      __resetLangForTests();
    }
  });
});

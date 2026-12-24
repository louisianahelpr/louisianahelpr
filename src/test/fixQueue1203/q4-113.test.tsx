/**
 * Fix queue 1203 Q4-113 (Declutter: Wanted posts). One test per finding, named by its id.
 *   DEC-416 an accepted reply that was never paid says what happened, the card's step says it fell through, the item is a match again
 *   DEC-423 each photo says "Checking" or "Hidden for a quick look" until sellers can see it
 *   DEC-426 the card's button and sheet say Close post, as every other place does
 *   DEC-431 with no known area Edit still opens, the notice tells a ZIP on file from none, and the alert link still opens
 *   V-222   the empty lists give an example and a way to what is for sale
 *   V-223   the phone tab row fades both edges (earlier packet; confirmed here)
 * Server proof: src/test/pglite/q4113WantedDealAndPhotos.pglite.mjs.
 *
 * @mutate src/lib/i18n/enDeclSell.ts | "dsl.wv.dealMissed": "Not paid in time", | "dsl.wv.dealMissed": "Accepted",
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WantedPost, WantedReply } from "@/lib/declutter/wanted";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const mine = { rows: [] as WantedPost[] };
const origin = { value: { status: "ready", lat: 30, lng: -92, source: "device", approximate: false } as Record<string, unknown> };
const fromAlert = { calls: [] as unknown[][] };
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: origin.value, askDevice: () => {}, asked: false, asking: false, deviceNote: null }),
}));
vi.mock("@/lib/declutter/wanted", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/wanted")>()),
  fetchMyWanted: async () => mine.rows,
  fetchWantedNear: async () => [],
  fetchWantedFromAlert: async (...a: unknown[]) => { fromAlert.calls.push(a); return null; },
}));

const { WantedView } = await import("@/components/declutter/DeclutterWantedViews");
const { dealWords, photoStateWords, wantedNextStep, unansweredMatches } = await import("@/components/declutter/wantedCardWords");

const reply = (over: Partial<WantedReply>): WantedReply => ({
  offer_id: "o1", item_id: "i1", item_title: "Red bike", seller_name: "Sam G.", amount_cents: 2500, status: "accepted",
  awaiting: "buyer", created_at: "2026-12-01", paid: false, checkout_by: null, ...over,
});
const post = (over: Partial<WantedPost> = {}): WantedPost => ({
  id: "w9", what: "Kids bike", category: "baby_kids", max_price_cents: 3000, radius_miles: 10, status: "open",
  expires_at: new Date(Date.now() + 20 * 86_400_000).toISOString(), created_at: "2026-12-01", matches: [], public: true,
  photo_paths: [], replies: [], ...over,
});
const open = (url = "/declutter?tab=wanted") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}><WantedView /></MemoryRouter>
  </QueryClientProvider>,
);
const read = (p: string) => readFileSync(resolve(__dirname, "../../../", p), "utf8");
// DEC-430 (20261215211502) restated declutter_my_wanted: read the NEWEST definition the database runs.
const myWanted = () => effectiveDefs(resolve(__dirname, "../../../supabase/migrations")).get("declutter_my_wanted")?.stmt ?? "";

beforeEach(() => {
  mine.rows = [];
  fromAlert.calls.length = 0;
  origin.value = { status: "ready", lat: 30, lng: -92, source: "device", approximate: false };
});

describe("DEC-416: a deal that fell through is not Accepted", () => {
  it("DEC-416 a missed, cancelled or removed cart line says so in the reply row", () => {
    expect(dealWords(reply({ deal: "missed" }))).toBe("Not paid in time");
    expect(dealWords(reply({ deal: "cancelled_by_seller" }))).toBe("Seller cancelled");
    expect(dealWords(reply({ deal: "removed" }))).toBe("Removed from your cart");
    expect(dealWords(reply({ deal: "paid" }))).toBeNull();
    expect(dealWords(reply({ deal: "in_cart" }))).toBeNull();
    expect(dealWords(reply({}))).toBeNull(); // a server before the migration: still Accepted
  });

  it("DEC-416 the card shows the reply row, the fell-through step and the item as a match again", async () => {
    mine.rows = [post({
      replies: [reply({ deal: "missed" })],
      matches: [{ id: "i1", title: "Red bike", price_cents: 2500 }],
    })];
    const { container } = open();
    const row = await waitFor(() => { const r = container.querySelector('[data-wanted-reply="o1"]'); if (!r) throw new Error("no row"); return r; });
    expect(row.textContent).toContain("Not paid in time");
    expect(row.textContent).not.toContain("Accepted");
    const card = row.closest("[data-wanted-post]") as HTMLElement;
    expect(card.textContent).toContain("that one fell through. The item is back up: buy it again or wait for other sellers");
    expect(card.textContent).not.toContain("Waiting on sellers near you");
    expect(within(card).getByText("For sale now at or under your price:", { exact: false })).toBeInTheDocument();
    expect(card.querySelectorAll('a[href="/declutter/item/i1"]').length).toBe(2); // the reply's link and the match
  });

  it("DEC-416 a reply still open, or accepted and in the cart or paid, keeps its listing out of the matches", () => {
    const m = [{ id: "i1", title: "Red bike", price_cents: 2500 }];
    for (const r of [reply({ status: "open" }), reply({ deal: "in_cart" }), reply({ deal: "paid" }), reply({})]) {
      expect(unansweredMatches(post({ replies: [r], matches: m }))).toEqual([]);
    }
    expect(unansweredMatches(post({ replies: [reply({ deal: "cancelled_by_seller" })], matches: m }))).toEqual(m);
    expect(wantedNextStep(post({ replies: [reply({ deal: "removed" })] }), false).text).toContain("fell through");
    expect(wantedNextStep(post({ replies: [reply({ deal: "paid", paid: true })] }), true).text).not.toContain("fell through");
  });

  it("DEC-416 a cancelled deal whose item is not a match never says the item is back up", () => {
    const gone = wantedNextStep(post({ replies: [reply({ deal: "cancelled_by_seller" })], matches: [] }), false).text;
    expect(gone).toContain("fell through");
    expect(gone).not.toContain("back up");
    const back = wantedNextStep(post({ replies: [reply({ deal: "cancelled_by_seller" })], matches: [{ id: "i1", title: "Red bike", price_cents: 2500 }] }), false).text;
    expect(back).toContain("back up");
  });

  it("DEC-416 the migration returns the newest cart line's status as deal", () => {
    const sql = myWanted();
    expect(sql).toMatch(/'deal', \(SELECT c\.status FROM public\.declutter_cart_items c\s+WHERE c\.offer_id = o\.id AND c\.buyer_id = v_uid\s+ORDER BY c\.created_at DESC LIMIT 1\)/);
  });
});

describe("DEC-423: the poster sees which photos sellers cannot see", () => {
  it("DEC-423 held reads Hidden for a quick look, not yet checked reads Checking, cleared says nothing", () => {
    const p = post({ photo_paths: ["a", "b", "c"], photos_held: ["b"], photos_cleared: ["a"] });
    expect(photoStateWords(p, "a")).toBeNull();
    expect(photoStateWords(p, "b")).toBe("Hidden for a quick look");
    expect(photoStateWords(p, "c")).toBe("Checking");
    expect(photoStateWords(post({ photo_paths: ["a"] }), "a")).toBeNull(); // a server before the migration
  });

  it("DEC-423 the tiles under the card carry the words", async () => {
    mine.rows = [post({ photo_paths: ["u1/wanted/w9/a.jpg", "u1/wanted/w9/b.jpg"], photos_held: ["u1/wanted/w9/b.jpg"], photos_cleared: ["u1/wanted/w9/a.jpg"] })];
    const { container } = open();
    await waitFor(() => expect(container.querySelectorAll("[data-wanted-photo-state]").length).toBe(1));
    expect(container.querySelector("[data-wanted-photo-state]")!.textContent).toBe("Hidden for a quick look");
  });

  it("DEC-423 the migration returns photos_held and photos_cleared, and the types declare them", () => {
    expect(myWanted()).toContain("w.photos_held,\n           w.photos_cleared");
    expect(read("src/integrations/supabase/types.ts")).toMatch(/declutter_my_wanted: \{[\s\S]*?photos_cleared: string\[\]\s+photos_held: string\[\]/);
  });
});

describe("DEC-426: one word for one action", () => {
  it("DEC-426 the card's button and its sheet say Close post", async () => {
    mine.rows = [post()];
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Close post" }));
    const sheet = await screen.findByRole("dialog");
    expect(sheet.getAttribute("data-confirm-sheet")).toBe("wanted-stop");
    expect(sheet.textContent).toContain("Close this post?");
    expect(screen.queryByText("Stop looking")).toBeNull();
  });

  it("DEC-426 Spanish says cerrar too", async () => {
    const es = (await import("@/lib/i18n/esDeclSell")).esDeclSell;
    expect(es["dsl.wv.stop"]).toBe("Cerrar publicación");
    expect(es["dsl.wv.stopTitle"]).toBe("¿Cerrar esta publicación?");
  });
});

describe("DEC-431: no known area", () => {
  it("DEC-431 Edit opens the form with no area (an edit needs none)", async () => {
    origin.value = { status: "none", zipOnFile: true };
    mine.rows = [post()];
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Item")).toHaveValue("Kids bike");
  });

  it("DEC-431 a ZIP on file that did not place is not told to add one; it can try again", async () => {
    origin.value = { status: "none", zipOnFile: true };
    open();
    expect(await screen.findByText("We couldn't place your ZIP code just now.")).toBeInTheDocument();
    expect(screen.queryByText(/add your ZIP code in your profile/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("DEC-431 no ZIP at all gets a link to the profile", async () => {
    origin.value = { status: "none", zipOnFile: false };
    open();
    expect(await screen.findByRole("link", { name: "Add my ZIP code" })).toHaveAttribute("href", "/profile?tab=profile"); // FTUD L7: the profile tab itself
  });

  it("DEC-431 a seller's alert link still reads the post and listing with no area", async () => {
    origin.value = { status: "none", zipOnFile: false };
    open("/declutter?tab=wanted&answer=w1&item=i1");
    await waitFor(() => expect(fromAlert.calls).toEqual([["w1", "i1"]]));
  });
});

describe("V-222: the empty Wanted lists are not dead ends", () => {
  it("V-222 an example in Your requests and a way to what is for sale under the neighbors' list", async () => {
    const { container } = open();
    const empty = await waitFor(() => { const e = container.querySelector("[data-wanted-mine-empty]"); if (!e) throw new Error("no empty"); return e; });
    expect(empty.textContent).toContain("Like \"a kids' bike, under $40, Lafayette area\"");
    const link = await waitFor(() => { const l = container.querySelector("[data-wanted-browse-link]"); if (!l) throw new Error("no link"); return l; });
    expect(link.textContent).toBe("Meanwhile, browse what's for sale →");
    expect(link.getAttribute("href")).toBe("/declutter");
  });
});

describe("V-223: the phone tab row", () => {
  it("V-223 a row of five or more tabs fades its right edge, and both once scrolled, and keeps the selected tab whole", () => {
    const src = read("src/components/sections/SectionTabs.tsx");
    expect(src).toContain('const TABS_EDGE_FADE = "pr-10 [mask-image:linear-gradient(to_right,#000_calc(100%-40px),transparent)]"');
    expect(src).toContain("TABS_BOTH_FADE = ");
    expect(src).toContain("(offStart ? TABS_BOTH_FADE : TABS_EDGE_FADE)");
    expect(src).toContain("if (t.right > right) list.scrollLeft += t.right - right + 16;");
    expect(read("src/test/sectionTabsNeverCutAWord.test.tsx")).toContain("Declutter");
  });
});

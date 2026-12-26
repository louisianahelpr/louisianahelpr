/**
 * VD-10 Bump (owner OK 2026-12-11, "$1 a day or $5 for 7 days"; on for everyone). Three layers a member sees:
 *   1. Browse and search: a listing with a running bump sorts first in every sort; an ended bump and an item on hold
 *      do not (applyBrowseFilters' bumpedFirst).
 *   2. Manage listing: a live listing offers "1 day, $1" and "7 days, $5", sends only the DAYS (the price is SQL's),
 *      and says "Bumped until <date>" while bumped, in English and Spanish.
 *   3. The receipt email's words in both languages (bumpReceiptWords).
 * The server side is src/test/pglite/declutterListingBump.pglite.mjs (price, who, once-only, RLS).
 *
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | nearestFirst(withBumps(others, bumps.data), | nearestFirst((others),
 * @mutate src/lib/declutter/bump.ts |   return items.map((i) => (bumps.has(i.id) ? { ...i, bumped_until: bumps.get(i.id) } : i)); |   return items;
 * @mutate src/lib/declutter/browseFilters.ts |   return bumpedFirst(heldLast(byWordRank(kept, query)), now); |   return heldLast(byWordRank(kept, query));
 * @mutate src/lib/declutter/browseFilters.ts |     return Number.isFinite(at) && at > nowMs ? 1 : 0; |     return Number.isFinite(at) ? 1 : 0;
 * @mutate src/lib/declutter/browseFilters.ts |     if (i.status === "reserved" \|\| !i.bumped_until) return 0; |     if (!i.bumped_until) return 0;
 * @mutate src/components/declutter/DeclutterManageListing.tsx |               <BumpRow item={item} rowClassName={ROW} /> | 
 * @mutate src/components/declutter/BumpRow.tsx |   if (item.status !== "live" \|\| boostPurchasePausedHere()) return null; |   if (boostPurchasePausedHere()) return null;
 * @mutate src/components/declutter/BumpRow.tsx |   if (item.status !== "live" \|\| boostPurchasePausedHere()) return null; |   if (item.status !== "live") return null;
 * @mutate src/lib/declutter/bump.ts |   const data = await invokeDeclutter("declutter-checkout", { action: "bump", item_id: itemId, days, bump_attempt_id: attemptId, platform: runtimePlatform(), |   const data = await invokeDeclutter("declutter-checkout", { action: "bump", item_id: itemId, days, cents: days * 100, bump_attempt_id: attemptId, platform: runtimePlatform(),
 * @mutate supabase/functions/_shared/declutterBumpReceipt.ts |       subject: "Su artículo está destacado", |       subject: "Your listing is bumped",
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NO_FILTERS, applyBrowseFilters } from "@/lib/declutter/browseFilters";
import { bumpReceiptWords } from "../../supabase/functions/_shared/declutterBumpReceipt";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const sent: Record<string, unknown>[] = [];
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/declutter/api", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/api")>();
  return { ...real, invokeDeclutter: async (_fn: string, body: Record<string, unknown>) => { sent.push(body); return { url: "https://checkout.stripe.com/c/pay/cs_test_x" }; } };
});
const opened: string[] = [];
const bumpState = { until: null as string | null };
vi.mock("@/lib/declutter/bump", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/bump")>();
  return { ...real, fetchBumpedUntil: async ({ itemId }: { itemId?: string } = {}) => new Map(bumpState.until && itemId ? [[itemId, bumpState.until]] : []) };
});
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async (url: string) => { opened.push(url); } }));

import { BumpRow } from "@/components/declutter/BumpRow";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const NOW = new Date("2026-12-12T12:00:00Z");
const item = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: `Item ${id}`, status: "live", category: "furniture", condition_stars: 4, current_price_cents: 4000,
  porch_ok: true, live_at: "2026-12-10T12:00:00Z", created_at: "2026-12-10T12:00:00Z", bumped_until: null as string | null, ...over,
});
const ids = (all: ReturnType<typeof item>[], f = NO_FILTERS, q = "") =>
  applyBrowseFilters(all.map((i) => ({ item: i, miles: null })), f, q, undefined, NOW).map((r) => r.item.id);

describe("Bump: browse and search order", () => {
  const all = [
    item("a", { current_price_cents: 1000, live_at: "2026-12-11T12:00:00Z" }),
    item("b", { current_price_cents: 9000, bumped_until: "2026-12-13T12:00:00Z" }),
    item("c", { current_price_cents: 5000, bumped_until: "2026-12-12T11:00:00Z" }), // ended an hour ago
    item("d", { status: "reserved", bumped_until: "2026-12-19T12:00:00Z" }),
  ];
  it("a running bump is first in every sort; an ended bump and an item on hold are not", () => {
    expect(ids(all)[0]).toBe("b");
    expect(ids(all, { ...NO_FILTERS, sort: "price_low" })).toEqual(["b", "a", "c", "d"]);
    expect(ids(all, { ...NO_FILTERS, sort: "price_high" })).toEqual(["b", "c", "a", "d"]);
    expect(ids(all, { ...NO_FILTERS, sort: "newest" })[0]).toBe("b");
    expect(ids(all, { ...NO_FILTERS, sort: "newest" }).slice(-1)[0]).toBe("d");
  });
  it("Browse fills each listing's running bump in before it sorts (withBumps into nearestFirst)", async () => {
    const { withBumps } = await vi.importActual<typeof import("@/lib/declutter/bump")>("@/lib/declutter/bump");
    const filled = withBumps([item("x"), item("y")], new Map([["y", "2026-12-13T00:00:00Z"]]));
    expect(ids(filled.map((i) => ({ ...i, bumped_until: i.bumped_until ?? null })))[0]).toBe("y");
    const src = blankComments(readFileSync(resolve(__dirname, "../components/declutter/DeclutterBrowseView.tsx"), "utf8"));
    expect(src.match(/nearestFirst\(withBumps\(others, bumps\.data\)/g) ?? []).toHaveLength(1);
  });
  it("search results put the bumped match first", () => {
    expect(ids(all, NO_FILTERS, "item")[0]).toBe("b");
  });
});

function show(over: Record<string, unknown> = {}) {
  bumpState.until = (over.bumped_until as string | null | undefined) ?? null;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ul><BumpRow item={{ id: "i1", status: "live", ...over }} rowClassName="row" /></ul></QueryClientProvider>);
}

describe("Bump: Manage listing row", () => {
  beforeEach(() => { sent.length = 0; opened.length = 0; });
  it("offers 1 day for $1 and 7 days for $5 and sends only the days", async () => {
    show();
    expect(screen.getByText("Bump to the top")).toBeTruthy();
    expect(document.querySelector("[data-bump-help]")?.textContent).toBe("Your listing shows first in Browse and search. $1 for 1 day, or $5 for 7 days.");
    fireEvent.click(screen.getByRole("button", { name: "7 days, $5" }));
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ action: "bump", item_id: "i1", days: 7 });
    expect(Object.keys(sent[0]).sort()).toEqual(["action", "bump_attempt_id", "days", "item_id", "platform"]);
    expect(sent[0].platform).toBe("web");
    expect(screen.getByRole("button", { name: "1 day, $1" })).toBeTruthy();
  });
  it("says Bumped until <date> while bumped", async () => {
    show({ bumped_until: "2099-12-18T21:05:00Z" });
    await vi.waitFor(() => expect(document.querySelector("[data-bump-until]")?.textContent).toBe("Bumped until Fri, Dec 18, 3:05 PM"));
  });
  it("is mounted in Manage listing for the listing being managed", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../components/declutter/DeclutterManageListing.tsx"), "utf8"));
    expect(src.match(/<BumpRow item=\{item\} rowClassName=\{ROW\} \/>/g) ?? []).toHaveLength(1);
  });
  it("is not offered on a listing that is not live", () => {
    const { container } = show({ status: "paused" });
    expect(container.querySelector("[data-bump-row]")).toBeNull();
  });
  it("is not offered in the iPhone app (roadmap F5, IOS-04, MON-01), and still is on Android and the website", () => {
    const w = window as { Capacitor?: unknown };
    const before = w.Capacitor;
    try {
      for (const [platform, shown] of [["ios", false], ["android", true], ["web", true]] as const) {
        w.Capacitor = { getPlatform: () => platform };
        const { container, unmount } = show();
        expect(container.querySelector("[data-bump-row]") !== null, platform).toBe(shown);
        unmount();
      }
    } finally { w.Capacitor = before; }
  });
  it("reads in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    try {
      show({ bumped_until: "2099-12-18T21:05:00Z" });
      expect(screen.getByText("Destacar arriba")).toBeTruthy();
      await vi.waitFor(() => expect(document.querySelector("[data-bump-until]")?.textContent).toMatch(/^Destacado hasta el /));
      expect(screen.getByRole("button", { name: "7 días, $5" })).toBeTruthy();
    } finally { __resetLangForTests(); }
  });
});

describe("Bump: receipt email words", () => {
  it("English and Spanish, with the paid amount and the end time", () => {
    const en = bumpReceiptWords(7, 500, "2026-12-18T21:05:00Z", "Mug", "en");
    expect(en.subject).toBe("Your listing is bumped");
    expect(en.body).toBe('"Mug" shows first on Declutter until Fri, Dec 18, 3:05 PM.');
    expect(en.receipt).toEqual({ lines: [["Bump, 7 days", "$5.00"]], total: ["Total paid", "$5.00"] });
    const es = bumpReceiptWords(1, 100, "2026-12-18T21:05:00Z", "Taza", "es");
    expect(es.subject).toBe("Su artículo está destacado");
    expect(es.receipt).toEqual({ lines: [["Destacar, 1 día", "$1.00"]], total: ["Total pagado", "$1.00"] });
    expect(es.actionLabel).toBe("Abrir Vendiendo");
  });
});

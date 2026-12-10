/**
 * Fix queue 12-03, packet Q4-79 (Declutter: Listing an item (Sell)), second pass. One test per finding, named by its id.
 * The first pass (DEC-309, DEC-328, FTU-1239, DEC-307) is in q4-79.test.tsx.
 *
 * FTU-1234: Set up selling (in front of Sell a bunch and the moving sale) started with no pickup day picked, so a
 *   first-timer built a weekly schedule before any photo step, while the one-item screen starts at a shown every day
 *   5-8 PM. It now starts there too: one line with Change, the day chips behind Change.
 * DEC-305: each time the Sell a bunch screen opened again it sent every sorted photo into the same listing folder under
 *   a new name and forgot the earlier copy, which nothing ever deleted. The copies that are up are now kept with the
 *   work (BunchItem.staged) and attached, not sent again.
 *
 * @mutate src/components/declutter/SellerSetup.tsx |   const [windows, setWindows] = useState<PickupWindow[]>(FIRST_SALE_WINDOWS); |   const [windows, setWindows] = useState<PickupWindow[]>([]);
 * @mutate src/components/declutter/SellerSetup.tsx |             {changing && <PickupTimesEditor windows={windows} setWindows={pickTimes} />} |             <PickupTimesEditor windows={windows} setWindows={pickTimes} />
 * @mutate src/lib/declutter/bunchStage.ts |         if (kept && kept.split("/")[2] === id && keptCopyFresh(kept)) { |         if (false) {
 * @mutate src/lib/declutter/bunchStage.ts |           if (path && this.staged.has(at)) this.onStaged?.(itemKey, k, path); |           if (false) this.onStaged?.(itemKey, k, path);
 * @mutate src/lib/declutter/bunchStage.ts |         if (kept && kept.split("/")[2] === id && keptCopyFresh(kept)) { |         if (kept && keptCopyFresh(kept)) {
 * @mutate src/lib/declutter/bunchStage.ts |         if (kept && kept.split("/")[2] === id && keptCopyFresh(kept)) { |         if (kept && kept.split("/")[2] === id) {
 * @mutate src/lib/declutter/photos.ts |   return at <= now + 3_600_000 && now - at < KEPT_COPY_MAX_AGE_MS; |   return at <= now + 3_600_000;
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "seller-1" }, profile: null }) }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/porchPlaces")>()),
  fetchMyPorchPlaces: async () => [],
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyPickupWindows: async () => [],
}));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerDefaults")>()),
  fetchSellerDefaults: async () => null,
}));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main> }));

import { SellerSetupGate } from "@/components/declutter/SellerSetup";
import { blankItem, type BunchItem } from "@/lib/declutter/bunch";
import { BunchStager } from "@/lib/declutter/bunchStage";
import { KEPT_COPY_MAX_AGE_MS, keptCopyFresh, stagedPhotoNonce } from "@/lib/declutter/photos";

function item(key: string, photoKeys: string[], appId: string): BunchItem {
  return { ...blankItem(photoKeys), key, appId, title: `Item ${key}`, category: "home", price: "10" };
}

/** Everything queued on the stager has settled. */
async function settled(stager: BunchStager, items: readonly BunchItem[]): Promise<(string | null)[]> {
  return Promise.all(items.flatMap((it) => it.photoKeys.map((k) => stager.path(it.appId!, k))));
}

describe("Q4-79 second pass: Declutter sell screens", () => {
  it("FTU-1234: Set up selling starts at the one-item screen's shown every day 5-8 PM, the day chips behind Change", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><SellerSetupGate><p>form</p></SellerSetupGate></MemoryRouter>
      </QueryClientProvider>,
    );
    const line = await waitFor(() => {
      const el = document.querySelector("[data-setup-times-line]");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(line.textContent).toBe("Every day 5:00 PM–8:00 PM");
    expect(document.querySelector("[data-setup-times-label]")!.textContent).toBe(enSellForm["sf.fs.setupTimesNone"]);
    // No blank week to fill in: the chips are not on screen until the seller asks for them.
    expect(document.querySelectorAll("[data-day-chip]").length).toBe(0);
    expect(document.querySelector("[data-setup-no-times]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(document.querySelectorAll("[data-day-chip][aria-pressed='true']").length).toBe(7);
    expect(enSellForm["sf.fs.setupTimesNone"]).toBe("No pickup times yet. If you save now, buyers can come:");
    expect((esSellForm as Record<string, string>)["sf.fs.setupTimesNone"]).toMatch(/^Todavía no tiene horarios de recogida\. Si guarda ahora/);
  });

  it("DEC-305: the bunch screen opened twice with the same kept items sends each photo once, and attaches the kept copy", async () => {
    const stageOne = vi.fn(async (_s: string, id: string, f: File): Promise<string | null> => `seller/declutter/${id}/${stagedPhotoNonce()}-${f.name}-${stageOne.mock.calls.length}`);
    const drop = vi.fn(async () => {});
    let items = [item("a", ["a1", "a2"], "11111111-1111-4111-8111-111111111111"), item("b", ["b1"], "22222222-2222-4222-8222-222222222222")];
    const files = new Map(["a1", "a2", "b1"].map((k) => [k, new File([k], `${k}.jpg`, { type: "image/jpeg" })]));
    // What the screen does with onStaged (useBunchStager): keep each landed copy on its item, saved with the work.
    const keep = (s: BunchStager) => {
      s.onStaged = (itemKey, photoKey, path) => {
        items = items.map((it) => (it.key === itemKey ? { ...it, staged: { ...it.staged, [photoKey]: path } } : it));
      };
    };
    const first = new BunchStager("seller", stageOne, drop, () => "unused");
    keep(first);
    first.sync(items, files);
    const firstPaths = await settled(first, items);
    expect(stageOne).toHaveBeenCalledTimes(3);
    expect(items.map((it) => Object.keys(it.staged ?? {}).sort())).toEqual([["a1", "a2"], ["b1"]]);

    // The page opens again twice (reload, the phone restarting it): a new stager each time, the same kept items.
    for (let n = 0; n < 2; n++) {
      const again = new BunchStager("seller", stageOne, drop, () => "unused");
      keep(again);
      again.sync(items, files);
      expect(await settled(again, items)).toEqual(firstPaths);
    }
    expect(stageOne).toHaveBeenCalledTimes(3);
    expect(drop).not.toHaveBeenCalled();
  });

  it("DEC-305: a kept copy from another folder (the item got another id) is never attached; the photo goes up again", async () => {
    const stageOne = vi.fn(async (_s: string, id: string, f: File): Promise<string | null> => `seller/declutter/${id}/${f.name}`);
    const it1 = { ...item("a", ["a1"], "33333333-3333-4333-8333-333333333333"), staged: { a1: `seller/declutter/44444444-4444-4444-8444-444444444444/${stagedPhotoNonce()}.jpg` } };
    const files = new Map([["a1", new File(["a1"], "a1.jpg", { type: "image/jpeg" })]]);
    const s = new BunchStager("seller", stageOne, vi.fn(async () => {}), () => "unused");
    s.sync([it1], files);
    expect(await s.path(it1.appId!, "a1")).toBe("seller/declutter/33333333-3333-4333-8333-333333333333/a1.jpg");
    expect(stageOne).toHaveBeenCalledTimes(1);
  });

  it("DEC-305: a kept copy past its age (the server sweep may have removed it) is never attached; the photo goes up again", async () => {
    const old = `seller/declutter/55555555-5555-4555-8555-555555555555/${stagedPhotoNonce(Date.now() - KEPT_COPY_MAX_AGE_MS - 60_000)}.jpg`;
    expect(keptCopyFresh(old)).toBe(false);
    // A name with no time in it (not made by stagedPhotoNonce) is never trusted either.
    expect(keptCopyFresh("seller/declutter/55555555-5555-4555-8555-555555555555/0f0e0d0c-0b0a-4908-8706-0504030201ff.jpg")).toBe(false);
    expect(keptCopyFresh(`seller/declutter/55555555-5555-4555-8555-555555555555/${stagedPhotoNonce()}.jpg`)).toBe(true);
    const stageOne = vi.fn(async (_s: string, id: string): Promise<string | null> => `seller/declutter/${id}/${stagedPhotoNonce()}.jpg`);
    const it1 = { ...item("a", ["a1"], "55555555-5555-4555-8555-555555555555"), staged: { a1: old } };
    const s = new BunchStager("seller", stageOne, vi.fn(async () => {}), () => "unused");
    s.sync([it1], new Map([["a1", new File(["a1"], "a1.jpg", { type: "image/jpeg" })]]));
    const path = await s.path(it1.appId!, "a1");
    expect(path).not.toBe(old);
    expect(stageOne).toHaveBeenCalledTimes(1);
  });
});

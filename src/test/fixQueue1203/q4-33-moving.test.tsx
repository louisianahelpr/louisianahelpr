/**
 * Fix queue 1203 Q4-33, DEC-327 (moving sale on Sell a bunch): a new date typed over a running sale moves the sale to
 * it BEFORE the new items are listed, so one sale keeps one date (the banner and reminders read max(move_out_on)).
 * The real BunchFlow, with the same mocks as src/components/declutter/declutterBunchReview1030.test.tsx.
 *
 * @mutate src/components/declutter/bunchSaleSave.ts |   if (moveDate && saleDate && moveDate !== saleDate) await setMoveOutDate(moveDate); |   void saleDate;
 * @mutate src/components/declutter/DeclutterBunchView.tsx |       track("declutter_bunch_sorted", { photos: batch.length, items: res.items.length, moving }); |       void res;
 * @mutate src/components/declutter/DeclutterBunchView.tsx |       track("declutter_bunch_listed", { listed: | void ({ listed:
 * @mutate src/components/declutter/DeclutterBunchMovingSale.tsx |       {!current && myDate.isSuccess && first && ( |       {false && first && (
 * @mutate src/components/declutter/bunchSaleSave.ts |     const n = await setMovingSale(name, saleStart \|\| null); |     const n = 1 as number \| "not_deployed";
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BunchChoices, BunchItem } from "@/lib/declutter/bunch";

const state = vi.hoisted(() => ({
  steps: [] as string[],
  moveOutOn: null as string | null,
  listed: [] as (BunchChoices | undefined)[],
  events: [] as { event: string; props: Record<string, unknown> }[],
}));

// TICK-1: a seller who never confirmed the statements, so the box is asked (once: src/test/fixQueue1203/tick-1.test.tsx).
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
vi.mock("@/lib/analytics", async (orig) => ({
  ...(await orig<object>()),
  track: (event: string, props: Record<string, unknown> = {}) => void state.events.push({ event, props }),
}));

vi.mock("@/lib/declutter/bunchStage", () => ({
  BunchStager: class {
    idFor() { return undefined; }
    path() { return Promise.resolve(null); }
    used() {}
    sync() { return new Map(); }
  },
}));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/components/declutter/useBunchSaved", () => ({
  useBunchSaved: () => ({ note: null, restoredCount: 0, dismissRestored: () => {}, applyStep: () => {}, clearSaved: () => {} }),
}));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: React.ReactNode }) => (<main><h1>{title}</h1>{children}</main>),
}));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => ({ status: "exact", lat: 30.4, lng: -91.1 }) }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [] }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<object>()), fetchSellerDefaults: async () => null, saveSellerDefaults: async () => true }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyItems: async () => [],
  fetchPhotos: async () => [],
  fetchMyPickupWindows: async () => [],
  setPickupWindows: async () => 1,
  requestAiDraftFromPhotos: vi.fn(),
}));
vi.mock("@/lib/declutter/moves", async (orig) => ({
  ...(await orig<object>()),
  fetchMyMoveItems: async () => [],
  fetchMyMoveOutDate: async () => state.moveOutOn,
  fetchMyMovingSale: async () => null,
  louisianaToday: () => "2026-10-30",
  setMoveOutDate: async (d: string | null) => { state.steps.push(`move:${d}`); return 2; },
  setMovingSale: async (name: string, startsOn: string | null) => { state.steps.push(`name:${name}|${startsOn}`); return 2; },
  publishMany: async (ids: string[]) => ids.map((id) => ({ id, status: "live" })),
}));
vi.mock("@/lib/declutter/photos", async (orig) => ({
  ...(await orig<object>()),
  bunchThumbnail: async () => new Blob(["small"], { type: "image/jpeg" }),
  cleanListingPhoto: async (f: File) => f,
}));
vi.mock("@/lib/declutter/bunch", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/bunch")>();
  const sorted = (key: string, photoKeys: string[], extra: Partial<BunchItem>): BunchItem => ({ ...real.blankItem(photoKeys), key, sizeUnknown: false, description: "Solid.", category: "furniture", conditionStars: 4, ...extra });
  return {
    ...real,
    groupPhotos: async (photos: { key: string }[], onProgress: (d: number, t: number, made: BunchItem[]) => void) => {
      const made = [
        sorted("i1", photos.slice(0, 1).map((p) => p.key), { title: "Oak chair", price: "40", aiPrice: "40" }),
        sorted("i2", photos.slice(1, 2).map((p) => p.key), { title: "Brass lamp", price: "15", aiPrice: "15" }),
      ];
      onProgress(1, 1, made);
      return { items: made, failed: [], unusable: [] };
    },
    listBunch: async (_s: string, items: BunchItem[], _p: unknown, _pl: unknown, _w: unknown, _o: unknown, _d: unknown, _st: unknown, choices?: BunchChoices) => {
      state.steps.push(`list:${choices?.moveOutOn ?? null}`);
      state.listed.push(choices);
      return items.map((i) => ({ key: i.key, title: i.title, status: "live", id: `id-${i.key}` }));
    },
  };
});

import BunchFlow from "@/components/declutter/DeclutterBunchView";

beforeAll(() => {
  let n = 0;
  URL.createObjectURL = () => `blob:test/${++n}`;
  URL.revokeObjectURL = () => {};
});
beforeEach(() => {
  state.steps = [];
  state.moveOutOn = null;
  state.listed = [];
  state.events = [];
});
afterEach(cleanup);

async function openMoving() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><BunchFlow moving /></MemoryRouter></QueryClientProvider>);
  const files = [0, 1].map((i) => new File([`${i}`], `${i}.jpg`, { type: "image/jpeg" }));
  fireEvent.change(document.getElementById("bunch-files")!, { target: { files } });
  await screen.findByRole("heading", { name: /^\d\. Check each item/ });
}

async function listWithDate(date: string) {
  fireEvent.change(document.getElementById("bunch-move-date")!, { target: { value: date } });
  fireEvent.change(screen.getByLabelText("Pickup address"), { target: { value: "1 Main St, Baton Rouge" } });
  const list = await screen.findByRole("button", { name: "Post 2 items" });
  await waitFor(() => expect((list as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(list);
  await waitFor(() => expect(state.listed).toHaveLength(1));
}

describe("Q4-33 DEC-327: one moving sale, one date", () => {
  it("DEC-327: a new date over a running sale moves the sale first, then lists the new items on that date", async () => {
    state.moveOutOn = "2026-11-20";
    await openMoving();
    await waitFor(() => expect((document.getElementById("bunch-move-date") as HTMLInputElement).value).toBe("2026-11-20"));
    await listWithDate("2026-11-27");
    expect(state.steps).toEqual(["move:2026-11-27", "list:2026-11-27"]);
  });

  it("DEC-327 control: the sale's own date, or no sale yet, lists without moving anything", async () => {
    state.moveOutOn = "2026-11-20";
    await openMoving();
    await waitFor(() => expect((document.getElementById("bunch-move-date") as HTMLInputElement).value).toBe("2026-11-20"));
    await listWithDate("2026-11-20");
    expect(state.steps).toEqual(["list:2026-11-20"]);
    cleanup();
    state.steps = [];
    state.listed = [];
    state.moveOutOn = null;
    await openMoving();
    await listWithDate("2026-11-14");
    expect(state.steps).toEqual(["list:2026-11-14"]);
  });

  it("DEC-327: a first-time mover names the sale before the first List, and the name is saved right after it", async () => {
    await openMoving();
    // FTUD-91: the name and start date are folded under "Add a name (optional)".
    fireEvent.click(await waitFor(() => document.querySelector("[data-bunch-move-add-name]") as HTMLElement));
    const name = await waitFor(() => {
      const el = document.getElementById("move-sale-name") as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    expect(document.querySelector('[data-moving-sale-details="first"]')).not.toBeNull();
    fireEvent.change(name, { target: { value: "Moving to Lafayette" } });
    fireEvent.change(document.getElementById("move-sale-start")!, { target: { value: "2026-11-07" } });
    await listWithDate("2026-11-14");
    await waitFor(() => expect(state.steps).toEqual(["list:2026-11-14", "name:Moving to Lafayette|2026-11-07"]));
  });

  // FTUD-91: on the moving sale page the move-out date is the one required question, so Post with no date lists
  // nothing and saves nothing typed: it says to pick the date, beside the date.
  it("DEC-327 control (FTUD-91): with no date nothing is listed and nothing typed is saved", async () => {
    await openMoving();
    fireEvent.click(await waitFor(() => document.querySelector("[data-bunch-move-add-name]") as HTMLElement));
    const name = await waitFor(() => document.getElementById("move-sale-name") as HTMLInputElement);
    fireEvent.change(name, { target: { value: "Moving to Lafayette" } });
    fireEvent.change(screen.getByLabelText("Pickup address"), { target: { value: "1 Main St, Baton Rouge" } });
    const list = await screen.findByRole("button", { name: "Post 2 items" });
    await waitFor(() => expect((list as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(list);
    await waitFor(() => expect(document.querySelector("[data-bunch-problem-list]")?.textContent).toBe("Pick your move-out date."));
    expect(state.listed).toHaveLength(0);
    expect(state.steps).toEqual([]);
  });

  it("FTU-1232: Sell a bunch records its sort and list steps (counts only)", async () => {
    await openMoving();
    expect(state.events.find((e) => e.event === "declutter_bunch_sorted")?.props).toEqual({ photos: 2, items: 2, moving: true });
    await listWithDate("2026-11-14");
    await waitFor(() => expect(state.events.find((e) => e.event === "declutter_bunch_listed")?.props).toEqual({ listed: 2, total: 2, moving: true }));
  });
});

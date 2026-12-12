/**
 * Declutter first-time-user audit 12-11, FTUD-19 (owner: AI is optional, single AND bulk): Sell several at once has
 * "Fill them in myself". Each photo becomes a blank item, nothing is sent to be sorted or written, and a split made
 * in that mode stays blank (no photo-tool call). The real BunchFlow with the mocks of
 * src/test/fixQueue1203/q4-33-moving.test.tsx.
 *
 * @mutate src/components/declutter/DeclutterBunchView.tsx |     const blanks = usable.map((p) => blankItem([p.key])); |     const blanks = [blankItem(usable.map((p) => p.key))];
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
  grouped: 0,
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
      state.grouped += 1;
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
import { requestAiDraftFromPhotos } from "@/lib/declutter/api";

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
  state.grouped = 0;
  vi.mocked(requestAiDraftFromPhotos).mockClear();
});
afterEach(cleanup);


async function openSelf() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><BunchFlow /></MemoryRouter></QueryClientProvider>);
  const input = await waitFor(() => {
    const el = document.getElementById("bunch-files-self");
    expect(el).not.toBeNull();
    return el!;
  });
  expect(screen.getByText("Fill them in myself")).toBeTruthy();
  const files = [0, 1, 2].map((i) => new File([`${i}`], `${i}.jpg`, { type: "image/jpeg" }));
  fireEvent.change(input, { target: { files } });
  await screen.findByRole("heading", { name: /^\d\. Check each item/ });
}

describe("FTUD-19: Sell several at once without the photo tool", () => {
  it("each photo is a blank item, and nothing is sorted or written", async () => {
    await openSelf();
    await waitFor(() => expect(document.querySelectorAll("[data-bunch-row]").length).toBe(3));
    expect(state.grouped).toBe(0);
    expect(vi.mocked(requestAiDraftFromPhotos)).not.toHaveBeenCalled();
    expect(document.querySelector("[data-bunch-not-sorted]")).toBeNull();
  });

  it("control: Add photos still sorts with the photo tool", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><BunchFlow /></MemoryRouter></QueryClientProvider>);
    const files = [0, 1].map((i) => new File([`${i}`], `${i}.jpg`, { type: "image/jpeg" }));
    fireEvent.change(document.getElementById("bunch-files")!, { target: { files } });
    await screen.findByRole("heading", { name: /^\d\. Check each item/ });
    expect(state.grouped).toBe(1);
  });
});

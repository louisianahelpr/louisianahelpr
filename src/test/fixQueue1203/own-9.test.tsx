/**
 * OWN-9 (owner 12-11: can people list by hand, without AI, one at a time AND in bulk?). Sell a bunch gets the one-item
 * form's "Fill it in myself". With it on, no photo goes to the photo tool (askGroup's 'group' call, the check across
 * batches, a written listing); the photos are only checked, and wait in one pile. The seller taps the photos of one
 * thing and "These are one item", again with the rest; each item starts blank, and "Write my listing" stays on its card.
 * The choice is kept with the bunch on the device. The real bunch module runs here: only the server calls are doubled.
 *
 * @mutate src/components/declutter/DeclutterBunchView.tsx |     if (byHand) return void (await pileByHand(added, note)); // OWN-9: no photo tool |
 * @mutate src/components/declutter/DeclutterBunchView.tsx |       if (!byHand) void writeItem( |       void writeItem(
 * @mutate src/components/declutter/DeclutterBunchView.tsx | {...(byHand ? { onPick: | {...(false ? { onPick:
 * @mutate src/components/declutter/useBunchByHand.ts |     const { photos: usable, unusable } = await keepCleanablePhotos(added, []); |     const { photos: usable, unusable } = { photos: added, unusable: [] };
 * @mutate src/components/declutter/useBunchByHand.ts |   return [...rest.filter((it) => it.photoKeys.length > 0), blankItem(take)]; |   return [...rest.filter((it) => it.photoKeys.length > 0), ...take.map((k) => blankItem([k]))];
 * @mutate src/components/declutter/DeclutterBunchPile.tsx | {onPick ? t("lp.bp.byHand") : item.sortReason} | {item.sortReason}
 * @mutate src/components/declutter/useBunchSaved.ts | moveDate: s.moveDate, byHand: s.byHand, items: s.items } | moveDate: s.moveDate, items: s.items }
 * @mutate src/components/declutter/useBunchSaved.ts | byHand: found.saved.byHand === true, | byHand: false,
 * @mutate src/lib/i18n/enListingParts.ts | Tap Write my listing, or fill it in below. | Tap Write it for me, or fill it in below.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ ai: [] as string[], cleaned: [] as string[], disk: new Map<string, unknown>() }));

vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
vi.mock("@/lib/declutter/bunchStage", () => ({
  BunchStager: class { idFor() { return undefined; } path() { return Promise.resolve(null); } used() {} sync() { return new Map(); } },
}));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("idb-keyval", () => ({
  get: async (k: string) => h.disk.get(k),
  set: async (k: string, v: unknown) => void h.disk.set(k, v),
  del: async (k: string) => void h.disk.delete(k),
  delMany: async (ks: string[]) => ks.forEach((k) => h.disk.delete(k)),
  keys: async () => [...h.disk.keys()],
  createStore: () => ({}),
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { onboarding_fee_paid: true }, isAdmin: false, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<object>()), useOnboardingFeeQuery: () => ({ isSuccess: true, data: null }) }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => ({ status: "exact", lat: 30.4, lng: -91.1 }) }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<object>()), fetchSellerDefaults: async () => null, saveSellerDefaults: async () => true }));
// Every photo-tool call the bunch can make: the 'group' sort and the cross-batch check (invokeAiBody), and a written listing.
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()), fetchMyItems: async () => [], fetchMyPickupWindows: async () => [], fetchHasAgreedSales: async () => false, fetchItemStatuses: async () => new Map(),
  invokeAiBody: async (body: { mode?: string }) => { h.ai.push(`invokeAiBody:${body?.mode}`); return { items: [], leftover: [] }; },
  requestAiDraftFromPhotos: async () => { h.ai.push("requestAiDraftFromPhotos"); throw new Error("ai_unavailable"); },
}));
vi.mock("@/lib/declutter/photos", async (orig) => ({
  ...(await orig<object>()),
  bunchThumbnail: async (f: File) => f,
  blobToBase64: async () => "x",
  cleanListingPhoto: async (f: File) => { h.cleaned.push(f.name); return f; },
}));

import BunchFlow from "@/components/declutter/DeclutterBunchView";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";

beforeAll(() => {
  let n = 0;
  URL.createObjectURL = () => `blob:test/${++n}`;
  URL.revokeObjectURL = () => {};
});
beforeEach(() => { h.ai = []; h.cleaned = []; h.disk.clear(); });
afterEach(() => { cleanup(); __resetLangForTests(); });

const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><BunchFlow /></MemoryRouter></QueryClientProvider>);
const addPhotos = (names: string[]) =>
  fireEvent.change(document.getElementById("bunch-files")!, { target: { files: names.map((k) => new File([k], `${k}.jpg`, { type: "image/jpeg" })) } });
const pile = () => document.querySelector<HTMLElement>("[data-bunch-not-sorted]");
const items = () => [...document.querySelectorAll<HTMLElement>("[data-bunch-item]:not([data-bunch-not-sorted])")];
const choose = (n: number[]) => n.forEach((i) => fireEvent.click(pile()!.querySelectorAll<HTMLElement>("[data-bunch-pick]")[i]));

describe("OWN-9: Sell a bunch by hand", () => {
  it("control: without the choice the photos go to the photo tool (so the spy below sees the real path)", async () => {
    show();
    await screen.findByText("Fill it in myself");
    addPhotos(["a", "b"]);
    await waitFor(() => expect(h.ai).toContain("invokeAiBody:group"));
    // The tool placed nothing: the pile says so. Switched to by hand, the same pile says how to group it, with no Sort again.
    await waitFor(() => expect(within(pile()!).queryByRole("button", { name: "Sort again" })).toBeTruthy());
    expect(within(pile()!).getByRole("alert").textContent).not.toMatch(/Tap the photos of one thing/);
    fireEvent.click(screen.getByRole("checkbox", { name: "Fill it in myself" }));
    expect(within(pile()!).getByRole("alert").textContent).toBe("Tap the photos of one thing, then tap These are one item. Do the same with the rest.");
    expect(within(pile()!).queryByRole("button", { name: "Sort again" })).toBeNull();
    expect(pile()!.querySelectorAll("[data-bunch-pick]")).toHaveLength(2);
  });

  it("by hand: no photo-tool call; the photos are checked and wait together; chosen photos make one blank item", async () => {
    show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Fill it in myself" }));
    expect(document.querySelector("[data-bunch-privacy]")!.textContent).toMatch(/^Nothing is sent to sort your photos or write your listings\./);
    addPhotos(["a", "b", "c", "d", "e"]);
    await waitFor(() => expect(pile()).toBeTruthy());
    expect(h.cleaned.sort()).toEqual(["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"]);
    // Never one item per photo: all five wait in one pile, with what to do, and no Sort again.
    expect(items()).toHaveLength(0);
    expect(within(pile()!).getByRole("alert").textContent).toBe("Tap the photos of one thing, then tap These are one item. Do the same with the rest.");
    expect(within(pile()!).queryByRole("button", { name: "Sort again" })).toBeNull();
    const make = within(pile()!).getByRole("button", { name: "These are one item" }) as HTMLButtonElement;
    expect(make.disabled).toBe(true);

    choose([0, 1]);
    expect(pile()!.querySelectorAll('[aria-pressed="true"]')).toHaveLength(2);
    fireEvent.click(make);
    await waitFor(() => expect(items()).toHaveLength(1));
    expect(pile()!.querySelectorAll("[data-bunch-pick]")).toHaveLength(3);
    choose([0, 1, 2]);
    fireEvent.click(within(pile()!).getByRole("button", { name: "These are one item" }));
    await waitFor(() => expect(pile()).toBeNull());
    expect(items()).toHaveLength(2);

    // Blank, every field the seller's; Write my listing is offered, and nothing is written until it is tapped.
    document.querySelectorAll<HTMLElement>('[data-bunch-expand][aria-expanded="false"]').forEach((b) => fireEvent.click(b));
    const first = items()[0];
    expect((within(first).getByLabelText("Title") as HTMLInputElement).value).toBe("");
    expect(within(first).getByText("This one has no words yet. Tap Write my listing, or fill it in below.")).toBeTruthy();
    expect(within(first).getByRole("button", { name: /Write my listing/ })).toBeTruthy();

    // Splitting a photo off makes a blank item and asks the photo tool for nothing.
    fireEvent.click(first.querySelector<HTMLElement>("[data-bunch-tick]")!);
    fireEvent.click(within(first).getByRole("button", { name: "Split into a new item" }));
    await waitFor(() => expect(items()).toHaveLength(3));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(h.ai).toEqual([]);

    // The seller can still ask: the one tap is the one call.
    fireEvent.click(within(items()[1]).getByRole("button", { name: /Write my listing/ }));
    await waitFor(() => expect(h.ai).toEqual(["requestAiDraftFromPhotos"]));
  });

  it("the choice is kept with the bunch after a reload", async () => {
    show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Fill it in myself" }));
    addPhotos(["a", "b"]);
    await waitFor(() => expect(pile()).toBeTruthy());
    await waitFor(() => expect((h.disk.get("lh-bunch-v1") as { byHand?: boolean } | undefined)?.byHand).toBe(true), { timeout: 3000 });
    cleanup();
    show();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Fill it in myself" }).getAttribute("aria-checked")).toBe("true"));
    await waitFor(() => expect(pile()).toBeTruthy());
    expect(within(pile()!).queryByRole("button", { name: "Sort again" })).toBeNull();
    addPhotos(["c"]);
    await waitFor(() => expect(pile()!.querySelectorAll("[data-bunch-pick]")).toHaveLength(3));
    expect(h.ai).toEqual([]);
  });

  it("reads in Spanish, and the no-words line names the button it means in both", async () => {
    expect(enListingParts["lp.bc.writeForMe"]).toBe("Write my listing");
    expect(enListingParts["lp.bc.noWords"]).toContain("Tap Write my listing");
    expect(esListingParts["lp.bc.noWords"]).toContain(`Toque ${esListingParts["lp.bc.writeForMe"]}`);
    setLang("es");
    await ensureLangLoaded();
    show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Llenarlo yo mismo" }));
    addPhotos(["a", "b"]);
    await waitFor(() => expect(pile()).toBeTruthy());
    expect(within(pile()!).getByRole("alert").textContent).toBe(esListingParts["lp.bp.byHand"]);
    expect(within(pile()!).getByRole("button", { name: "Estas son un solo artículo" })).toBeTruthy();
    expect(within(pile()!).getAllByRole("button", { name: /^Elegir foto [12]$/ })).toHaveLength(2);
    expect(document.querySelector("[data-bunch-privacy]")!.textContent).toBe(esListingParts["lp.bv.byHandPrivacy"]);
  });
});

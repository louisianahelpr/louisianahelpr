/**
 * Shops audit 12-03, Medium/Low lane 03 (owner 12-15): the item editor and the items list.
 *   SHO-116 Publish waits at most PUBLISH_CHECK_WAIT_MS for the photo check; a live photo change refreshes at once.
 *   SHO-124 a not-approved item says what to do; its Options wait for Save draft.
 *   SHO-126 ticking "I have some ready now" moves an untouched 1-day lead time to 0 and names it notice before pickup.
 *   SHO-130 Publish is off when this year's home-kitchen limit is reached.
 *   SHO-131 the kind picked before the first save is kept for the saved draft (onCreated carries it).
 *   SHO-133 the live-photo line names the 30-day hold.
 *   SHO-134 the kind and stock refusals match the screen; no call site maps rental_not_available ("coming later").
 *   SHO-137 an odd price is refused, never rounded.
 *   SHO-138 a new item starts on the kind its shop's group sells; the empty list names every kind.
 *   SHO-140 the start-photos line says 3 to 12; the next-step line counts the photos picked.
 *   SHO-141 / SHO-142 rows: a pill for the status, a thumbnail, Delete for anything not listed.
 *   SHO-136 deleting a download draft removes its files first.
 *   SHO-123 the add screen says up front what the shop needs; selling off and no open days hold Publish.
 *   SHO-121 a saved item's photos can be put in order (Make cover, Move earlier).
 *   SHO-129 a service's price is for one booking, a rental's for one rental, each with a hint; "$" in the box.
 *   SHO-132 a saved item's picker takes several photos and counts them as they upload.
 *
 * @mutate src/components/shops/shopItemPublishBlockers.ts |   if (x.cottageReached) out.push( |   if (false) out.push(
 * @mutate src/components/shops/ShopItemEditor.tsx |             if (v === true && !leadTouched && d.lead === "1") set("lead", "0"); |             if (false) set("lead", "0");
 * @mutate src/components/shops/shopItemEditorInputs.ts |   if (!/^\d+(\.\d{1,2})?$/.test(t)) throw new Error("invalid_price"); |   if (false) throw new Error("invalid_price");
 * @mutate src/components/shops/ShopItemsSection.tsx | export const itemIsDeleted = (status: ShopItemStatus) => status !== "live"; | export const itemIsDeleted = (status: ShopItemStatus) => status === "draft";
 * @mutate src/components/shops/ShopItemEditor.tsx |       if (!id) onCreated(savedId, { kindPicked }); |       if (!id) onCreated(savedId, { kindPicked: false });
 * @mutate src/components/shops/ShopItemEditor.tsx |   for (const n of needs) if (n.blocks) blockers.push(n.words); |   void needs;
 * @mutate src/components/shops/ShopItemEditor.tsx | {d.kind === "service" ? wordInLang("sed.ie.priceService", "Price for one booking ($)") : d.kind === "rental" | {d.kind === "rental" ? wordInLang("sed.ie.priceService", "Price for one booking ($)") : d.kind === "service"
 * @mutate src/components/shops/ShopItemPhotosSection.tsx | onClick={() => onReorder([p.id, ...photos.filter((x) => x.id !== p.id).map((x) => x.id)])}> | onClick={() => onReorder(photos.map((x) => x.id))}>
 * @mutate src/components/shops/ShopItemPhotosSection.tsx |             multiple\n            disabled={busy \|\| full} |             disabled={busy \|\| full}
 */
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const api = vi.hoisted(() => ({
  fetchCottageStatus: vi.fn(),
  fetchMyItemReview: vi.fn(),
  createShopItem: vi.fn(),
  updateShopItem: vi.fn(),
  attestShopItem: vi.fn(),
  publishShopItem: vi.fn(),
  requestShopItemAiCheck: vi.fn(),
  fetchShopItems: vi.fn(),
  withdrawShopItem: vi.fn(),
  itemPhotoUrl: (p: string) => `https://x/${p}`,
}));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...api }));
const files = vi.hoisted(() => ({ fetchMyDigitalFiles: vi.fn(), removeDigitalFile: vi.fn() }));
vi.mock("@/lib/shops/digitalFiles", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/digitalFiles")>()), ...files }));
vi.mock("@/lib/shops/variants", () => ({ fetchItemOptions: async () => new Set<string>() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Set<string>() }));
vi.mock("@/components/shops/ShopDailyCap", () => ({ default: () => null }));

import ShopItemEditor, { PUBLISH_CHECK_WAIT_MS, publishBlockers } from "@/components/shops/ShopItemEditor";
import ShopItemsSection, { itemIsDeleted } from "@/components/shops/ShopItemsSection";
import { cents, fromItem, newItemKind } from "@/components/shops/shopItemEditorInputs";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";
import { enShopEdit } from "@/lib/i18n/enShopEdit";

const item = (over: Partial<ShopItem> = {}): ShopItem => ({
  id: "it1", kind: "made", subtype: "crafts", status: "draft", title: "Cypress bowl", description: "Turned by hand.",
  price_cents: 4500, lead_time_days: 1, stock_count: null, home_kitchen: false, photos: [], at_buyer: false, ...over,
});
function renderWith(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const code = (rel: string) => blankComments(readFileSync(rel, "utf8"));

beforeEach(() => {
  for (const f of Object.values(api)) if (typeof f === "function" && "mockReset" in f) (f as ReturnType<typeof vi.fn>).mockReset();
  files.fetchMyDigitalFiles.mockReset(); files.removeDigitalFile.mockReset();
  toast.mockReset(); toast.success.mockReset(); toast.error.mockReset();
  api.fetchCottageStatus.mockResolvedValue({ confirmed: true, reached: false, warn: false, sales_cents: 0, cap_cents: 2000000 });
  api.fetchMyItemReview.mockResolvedValue(null);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("SHO-137: the price box is read as typed", () => {
  it("refuses 3 decimals and exponents, keeps plain amounts", () => {
    expect(cents("18")).toBe(1800);
    expect(cents("$1,200.5")).toBe(120050);
    expect(() => cents("12.345")).toThrow("invalid_price");
    expect(() => cents("1e3")).toThrow("invalid_price");
    expect(() => cents("")).toThrow("invalid_price");
  });
});

describe("SHO-130: the home-kitchen limit holds Publish", () => {
  it("names the limit in the To publish list", () => {
    const base = { photos: 3, title: "Pralines", price: "8", unticked: 0, cottageNeedsTick: false, cottageUnknown: false };
    expect(publishBlockers(base)).toEqual([]);
    expect(publishBlockers({ ...base, cottageReached: true })).toEqual(["Home-kitchen items can be listed again in January."]);
  });
});

describe("SHO-126: ready now means no making time", () => {
  it("ticking it moves an untouched 1 to 0 and relabels the box; a typed lead time is kept", () => {
    renderWith(<ShopItemEditor ownerId="u1" item={null} onCreated={() => {}} onDone={() => {}} />);
    expect((screen.getByLabelText("Days you need to make it") as HTMLInputElement).value).toBe("1");
    fireEvent.click(screen.getByLabelText(/I have some ready now/));
    expect((screen.getByLabelText("Days' notice before pickup") as HTMLInputElement).value).toBe("0");
    expect(screen.getByText("0 means buyers can pick it up today, on a day you're open.")).toBeTruthy();
    cleanup();
    renderWith(<ShopItemEditor ownerId="u1" item={null} onCreated={() => {}} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText("Days you need to make it"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Days you need to make it"), { target: { value: "1" } });
    fireEvent.click(screen.getByLabelText(/I have some ready now/));
    expect((screen.getByLabelText("Days' notice before pickup") as HTMLInputElement).value).toBe("1");
  });
});

describe("SHO-131 / SHO-138: the kind survives the first save; a new item starts on the shop's kind", () => {
  it("onCreated carries the pick, and a remount with it keeps a suggestion off the kind", async () => {
    api.createShopItem.mockResolvedValue("new1");
    const created = vi.fn();
    renderWith(<ShopItemEditor ownerId="u1" item={null} onCreated={created} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText("What kind of item"), { target: { value: "home_food" } });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Fig jam" } });
    fireEvent.change(screen.getByLabelText("Price (dollars)"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(created).toHaveBeenCalledWith("new1", { kindPicked: true }));
    expect(code("src/components/shops/ShopItemsSection.tsx")).toMatch(/initialKindPicked=\{pickedBeforeSave\}/);
  });
  it("maps a service group to A service I do, food to order to home-kitchen food, anything else to Made by me", () => {
    expect(newItemKind("beauty")).toBe("service");
    expect(newItemKind("food_to_order")).toBe("home_food");
    expect(newItemKind("made_locally")).toBe("made");
    expect(newItemKind(undefined)).toBe("made");
    expect(fromItem(null, "service").kind).toBe("service");
    expect(fromItem(null, "service").subtype).toBe("home_service");
    expect(enShopEdit["sed.it.none"]).toMatch(/a service, a rental or a download/);
  });
});

describe("SHO-140: the start-photos words", () => {
  it("say 3 to 12, and the next step counts the photos picked", () => {
    expect(enShopEdit["sed.ie.startPhotosBody"]).toMatch(/^Add 3 to 12 photos\./);
    expect(enShopEdit["sed.ie.nextHeld"]).toBe("Saves it as a draft with your {n} photos. Next: tick the confirmations, then Publish.");
    expect(code("src/components/shops/ShopItemNextSteps.tsx")).toMatch(/held\.length >= 3\s*\?/);
  });
});

describe("SHO-133 / SHO-134: words that match the rules", () => {
  it("the live-photo line names the 30-day hold; refusals name the list and the tick-box", () => {
    expect(enShopEdit["sed.ie.liveCheck"]).toMatch(/turned down in the last 30 days/);
    expect(SHOPS_ERROR_COPY.invalid_kind).toBe("Choose what kind of item this is from the list.");
    expect(SHOPS_ERROR_COPY.invalid_stock).toMatch(/untick "I have some ready now"/);
    expect(SHOPS_ERROR_COPY.rental_not_available).not.toMatch(/coming later/);
    expect(code("src/lib/shops/rpcErrorCopy.ts")).not.toMatch(/rental_not_available/);
  });
});

describe("SHO-124: a not-approved item says what to do", () => {
  it("shows the next step under the admin's note", async () => {
    api.fetchMyItemReview.mockResolvedValue({ review_note: "The photo is blurry.", ai_flagged: false, text_flagged: false });
    renderWith(<ShopItemEditor ownerId="u1" item={item({ status: "rejected" })} onCreated={() => {}} onDone={() => {}} />);
    expect((await screen.findByTestId("item-rejected-next")).textContent).toMatch(/then tap Save draft/);
    expect(code("src/components/shops/ShopItemsSection.tsx")).toMatch(/open\.status === "rejected" \? \(\s*<p[^>]*data-testid="shop-item-options-rejected"/);
  });
});

describe("SHO-116: Publish never waits long for the photo check", () => {
  it("publishes after PUBLISH_CHECK_WAIT_MS when the check has not answered, saying Checking your photos first", async () => {
    expect(PUBLISH_CHECK_WAIT_MS).toBeLessThanOrEqual(6000);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.requestShopItemAiCheck.mockReturnValue(new Promise(() => {}));
    api.attestShopItem.mockResolvedValue(undefined);
    api.publishShopItem.mockResolvedValue("live");
    const photos = [1, 2, 3].map((n) => ({ id: `p${n}`, storage_path: `u1/shop-items/it1/${n}.jpg`, position: n }));
    renderWith(<ShopItemEditor ownerId="u1" item={item({ photos } as Partial<ShopItem>)} onCreated={() => {}} onDone={() => {}} />);
    for (const box of screen.getAllByRole("checkbox").filter((b) => b.id.startsWith("stmt-"))) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByRole("button", { name: "Checking your photos…" })).toBeTruthy();
    expect(api.publishShopItem).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PUBLISH_CHECK_WAIT_MS + 10);
    await waitFor(() => expect(api.publishShopItem).toHaveBeenCalledWith("it1"));
  });
  it("a live photo add or remove refreshes before the check (the check is not awaited in the mutation)", () => {
    const src = code("src/components/shops/useShopItemPhotos.ts");
    expect(src).toMatch(/await addShopItemPhoto\(ownerId, id as string, files\[i\]\);[\s\S]{0,120}\},\s*onSuccess: \(\) => \{ refresh\(\); void recheckLive\(\); \}/);
    expect(src).toMatch(/mutationFn: \(photoId: string\) => removeShopItemPhoto\(photoId\),\s*onSuccess: \(\) => \{ refresh\(\); void recheckLive\(\); \}/);
  });
});

describe("SHO-141 / SHO-142 / SHO-136: the items list", () => {
  it("rows show a status pill and a thumbnail; anything not listed says Delete", async () => {
    expect(itemIsDeleted("draft") && itemIsDeleted("pending_review") && itemIsDeleted("rejected")).toBe(true);
    expect(itemIsDeleted("live")).toBe(false);
    api.fetchShopItems.mockResolvedValue([
      item({ id: "a", status: "live", photos: [{ id: "p", storage_path: "u1/a.jpg", position: 0 }] } as Partial<ShopItem>),
      item({ id: "b", status: "pending_review", title: "Waiting one" }),
      item({ id: "c", status: "draft", title: "Draft one", photos: [{ id: "q", storage_path: "u1/c.jpg", position: 0 }] } as Partial<ShopItem>),
    ]);
    renderWith(<ShopItemsSection shopId="s1" ownerId="u1" />);
    await screen.findByText("Waiting one");
    expect(screen.getAllByTestId("shop-item-status").map((e) => e.textContent)).toEqual(["Listed", "Waiting for a review", "Draft"]);
    expect(screen.getAllByTestId("shop-item-thumb")).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: "Take down" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Delete" })).toHaveLength(2);
    expect(screen.getByTestId("shop-item-needs").textContent).toBe("Add 2 more photos (3 to 12).");
  });
  it("deleting a download draft removes its files, then the draft", async () => {
    api.fetchShopItems.mockResolvedValue([item({ id: "d", kind: "digital", subtype: "digital_book", title: "Coloring book" })]);
    files.fetchMyDigitalFiles.mockResolvedValue([{ id: "f1" }, { id: "f2" }]);
    files.removeDigitalFile.mockResolvedValue(undefined);
    api.withdrawShopItem.mockResolvedValue(undefined);
    renderWith(<ShopItemsSection shopId="s1" ownerId="u1" />);
    await screen.findByText("Coloring book");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("It and its photos are deleted.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" }).slice(-1)[0] as HTMLElement);
    await waitFor(() => expect(api.withdrawShopItem).toHaveBeenCalledWith("d"));
    expect(files.removeDigitalFile.mock.calls.map((c) => c[0])).toEqual(["f1", "f2"]);
    expect(files.removeDigitalFile.mock.invocationCallOrder[1]).toBeLessThan(api.withdrawShopItem.mock.invocationCallOrder[0]);
  });
});

describe("SHO-132: several photos per pick, counted", () => {
  it("the saved item's picker takes several, passes them together, and the button counts them", async () => {
    const { default: ShopItemPhotosSection } = await import("@/components/shops/ShopItemPhotosSection");
    const onAdd = vi.fn();
    const photos = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ id: `p${n}`, storage_path: `u/${n}.jpg`, position: n }));
    const { container, rerender } = render(<ShopItemPhotosSection photos={photos} draft busy={false} suggesting={false} onSuggest={() => {}} onAdd={onAdd} onRemove={() => {}} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    const f = (n: string) => new File(["x"], n, { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [f("a.jpg"), f("b.jpg"), f("c.jpg")] } });
    expect(onAdd.mock.calls[0][0].map((x: File) => x.name)).toEqual(["a.jpg", "b.jpg"]);
    expect(toast).toHaveBeenCalledWith("An item can have up to 12 photos. 1 of them was left out.");
    rerender(<ShopItemPhotosSection photos={photos} draft busy suggesting={false} onSuggest={() => {}} onAdd={onAdd} onRemove={() => {}} progress={{ done: 2, total: 8 }} />);
    expect(screen.getAllByText("Adding photo 3 of 8").length).toBeGreaterThan(0);
  });
});

describe("SHO-123: Before you can sell", () => {
  it("lists the shop's needs with links; selling off and no open days hold Publish, a missing pickup address only says so", async () => {
    const photos = [1, 2, 3].map((n) => ({ id: `p${n}`, storage_path: `u/${n}.jpg`, position: n }));
    renderWith(<ShopItemEditor ownerId="u1" item={item({ photos } as Partial<ShopItem>)} onCreated={() => {}} onDone={() => {}}
      shopNeeds={{ sellingOff: true, noHours: true, noPickup: true }} />);
    const list = screen.getByTestId("item-shop-needs");
    expect(list.textContent).toMatch(/Turn on 'Buy from your price list'/);
    expect(list.textContent).toMatch(/Add the days your shop fills orders\./);
    expect(list.textContent).toMatch(/Add your pickup address/);
    expect([...list.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/shops/mine", "/shops/mine#shop-hours", "/shops/mine#pickup"]);
    for (const box of screen.getAllByRole("checkbox").filter((b) => b.id.startsWith("stmt-"))) fireEvent.click(box);
    const blockers = screen.getByTestId("item-publish-blockers").textContent ?? "";
    expect(blockers).toMatch(/Buy from your price list/);
    expect(blockers).toMatch(/fills orders/);
    expect(blockers).not.toMatch(/pickup address/);
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("a download needs neither open days nor a pickup address", () => {
    renderWith(<ShopItemEditor ownerId="u1" item={item({ kind: "digital", subtype: "digital_book" })} onCreated={() => {}} onDone={() => {}}
      shopNeeds={{ sellingOff: false, noHours: true, noPickup: true }} />);
    expect(screen.queryByTestId("item-shop-needs")).toBeNull();
  });
});

describe("SHO-121: put the photos in order", () => {
  it("Make cover moves a photo first; Move earlier swaps it with the one before; the first says Cover", async () => {
    const { default: ShopItemPhotosSection } = await import("@/components/shops/ShopItemPhotosSection");
    const onReorder = vi.fn();
    const photos = ["a", "b", "c"].map((n, i) => ({ id: n, storage_path: `u/${n}.jpg`, position: i }));
    render(<ShopItemPhotosSection photos={photos} draft={false} busy={false} suggesting={false} onSuggest={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={onReorder} />);
    expect(screen.getByText("Cover")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Make photo 3 the cover" }));
    expect(onReorder).toHaveBeenLastCalledWith(["c", "a", "b"]);
    fireEvent.click(screen.getByRole("button", { name: "Move photo 3 earlier" }));
    expect(onReorder).toHaveBeenLastCalledWith(["a", "c", "b"]);
    expect(screen.queryByRole("button", { name: "Make photo 1 the cover" })).toBeNull();
    expect(code("src/components/shops/ShopItemEditor.tsx")).toMatch(/onReorder=\{\(ids\) => reorderPhotos\.mutate\(ids\)\}/);
    expect(code("src/lib/shops/items.ts")).toMatch(/supabase\.rpc\("shops_reorder_item_photos", \{ p_item_id: itemId, p_photo_ids: photoIds \}\)/);
  });
});

describe("SHO-129: what a service or rental price buys", () => {
  it("a service asks for the price of one booking, a rental of one rental, each with a hint; a made item keeps Price (dollars)", () => {
    const { unmount } = renderWith(<ShopItemEditor ownerId="u1" item={item({ kind: "service", subtype: "cleaning" })} onCreated={() => {}} onDone={() => {}} />);
    expect(screen.getByLabelText("Price for one booking ($)")).toBeTruthy();
    expect(screen.getByTestId("item-price-hint").textContent).toMatch(/what one booking includes/);
    unmount();
    const r = renderWith(<ShopItemEditor ownerId="u1" item={item({ kind: "rental", subtype: "party_rental" })} onCreated={() => {}} onDone={() => {}} />);
    expect(screen.getByLabelText("Price for one rental ($)")).toBeTruthy();
    expect(screen.getByTestId("item-price-hint").textContent).toMatch(/when it comes back/);
    r.unmount();
    renderWith(<ShopItemEditor ownerId="u1" item={item()} onCreated={() => {}} onDone={() => {}} />);
    expect(screen.getByLabelText("Price (dollars)")).toBeTruthy();
    expect(screen.queryByTestId("item-price-hint")).toBeNull();
  });
});

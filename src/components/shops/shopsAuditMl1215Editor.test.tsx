/**
 * Shops deep audit 12-03, Medium/Low lane ml-sho-04 (owner 12-15): Add an item / Edit item (ShopItemEditor).
 *
 * SHO-143: "Save stock only (keeps it in review)" shows only on a waiting item, never on a live item (its Save changes
 *          saves stock too) and never for a service.
 * SHO-144: changing a live item's kind or type asks first; Keep it listed saves nothing; after the change the toast
 *          says it is off the shop.
 * SHO-145: the AI-flag toast and the rejected notice say "Our team", not "an admin".
 * SHO-148: the lead and stock boxes open the number pad; a farm item asks for notice; the lead box says what 0 and 60 mean.
 * SHO-150: the sales-tax statement has its help line.
 * SHO-151: the "Where do you do this work?" choice says Saved.
 * SHO-152: a contact-detail refusal shows under the field it names, not as a toast.
 *
 * @mutate src/components/shops/ShopItemEditor.tsx |         {id && status === "pending_review" && !digital && d.kind !== "service" && ( |         {id && status !== "draft" && status !== "rejected" && !digital && (
 * @mutate src/components/shops/ShopItemEditor.tsx | onClick={() => (kindChangesLive ? setConfirmKind(true) : save.mutate())}> | onClick={() => save.mutate()}>
 * @mutate src/components/shops/ShopItemEditor.tsx | toast.success(status === "live" ? wordInLang("sed.ie.offShop", "Off your shop until you publish it again.") : | toast.success(false ? wordInLang("sed.ie.offShop", "Off your shop until you publish it again.") :
 * @mutate src/components/shops/ShopItemEditor.tsx | wordInLang("sed.ie.notApproved", "Our team didn't approve this item.") | wordInLang("sed.ie.notApprovedX", "An admin didn't approve this item.")
 * @mutate src/components/shops/ShopItemEditor.tsx | <Input id="item-lead" type="number" inputMode="numeric" | <Input id="item-lead" type="number"
 * @mutate src/components/shops/ShopItemEditor.tsx | d.kind === "service" \|\| d.kind === "rental" \|\| d.kind === "farm" ? | d.kind === "service" \|\| d.kind === "rental" ?
 * @mutate src/components/shops/ShopItemEditor.tsx |                 {k === "sales_tax_registered" && <span | {false && <span
 * @mutate src/components/shops/ShopItemEditor.tsx |       toast.success(wordInLang("sed.ie.savedShort", "Saved.")); |
 * @mutate src/components/shops/shopItemEditorInputs.ts |     if (where === "title" \|\| where === "description") return where; |     if (false) return where;
 */
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { CottageStatus, ShopItem } from "@/lib/shops/items";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const api = vi.hoisted(() => ({
  fetchCottageStatus: vi.fn(),
  fetchMyItemReview: vi.fn(),
  createShopItem: vi.fn(),
  updateShopItem: vi.fn(),
  setShopItemStock: vi.fn(),
  setShopItemAtBuyer: vi.fn(),
  requestShopItemAiDraft: vi.fn(),
}));
vi.mock("@/lib/shops/items", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/items")>()),
  ...api,
  itemPhotoUrl: (p: string) => `https://cdn/${p}`,
}));

import ShopItemEditor from "./ShopItemEditor";
import { itemFieldOfError } from "./shopItemEditorInputs";

const item = (over: Partial<ShopItem> = {}): ShopItem => ({
  id: "it1", kind: "made", subtype: "candles", status: "live", title: "Fig candle", description: "Soy wax.",
  price_cents: 1800, lead_time_days: 2, stock_count: 4, home_kitchen: false, photos: [], ...over,
} as ShopItem);
const cottage = { year: 2026, cap_cents: 3000000, sales_cents: 0, warn: false, reached: false, confirmed: true } as CottageStatus;

function renderWith(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const editor = (over: Partial<ShopItem> = {}) =>
  renderWith(<ShopItemEditor ownerId="u1" item={item(over)} onCreated={() => undefined} onDone={() => undefined} />);

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  api.fetchCottageStatus.mockResolvedValue(cottage);
  api.fetchMyItemReview.mockResolvedValue(null);
});

describe("SHO-143: the stock-only save is for a waiting item", () => {
  it("a live item has only Save changes", () => {
    editor();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Save stock/ })).toBeNull();
  });
  it("a waiting item has the stock-only save, which never takes it out of review", async () => {
    api.setShopItemStock.mockResolvedValue(undefined);
    editor({ status: "pending_review" });
    fireEvent.click(screen.getByRole("button", { name: "Save stock only (keeps it in review)" }));
    await waitFor(() => expect(api.setShopItemStock).toHaveBeenCalledTimes(1));
    expect(api.updateShopItem).not.toHaveBeenCalled();
  });
  it("never for a service", () => {
    editor({ status: "pending_review", kind: "service", subtype: "home_service", stock_count: null });
    expect(screen.queryByRole("button", { name: /Save (stock|notice|ready)/ })).toBeNull();
  });
});

describe("SHO-144: a live item's new kind asks first", () => {
  it("Keep it listed saves nothing; Save and take it off saves and says it is off the shop", async () => {
    api.updateShopItem.mockResolvedValue("draft");
    editor();
    fireEvent.change(screen.getByLabelText("What kind of item"), { target: { value: "farm" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Take it off your shop to change the kind?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it listed" }));
    // Keep it listed closes the dialog at once (it was there just above).
    expect(screen.queryByText("Take it off your shop to change the kind?")).toBeNull();
    expect(api.updateShopItem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save and take it off" }));
    await waitFor(() => expect(api.updateShopItem).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Off your shop until you publish it again."));
  });
  it("a live edit that keeps the kind saves at once", async () => {
    api.updateShopItem.mockResolvedValue("live");
    editor();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Fig candle, big" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateShopItem).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Take it off your shop to change the kind?")).toBeNull();
  });
});

describe("SHO-145, SHO-148, SHO-150, SHO-151, SHO-152", () => {
  it("SHO-145: 'Our team' in both the flag toast and the rejected notice (both languages)", async () => {
    expect(enShopEdit["sed.ie.suggestedFlagged"]).toBe("Suggested. Our team may take a quick look before it's listed.");
    expect(esShopEdit["sed.ie.notApproved"]).toBe("Nuestro equipo no aprobó este artículo.");
    api.fetchMyItemReview.mockResolvedValue({ review_note: "Blurry photos.", ai_flagged: false, text_flagged: false, photo_flagged: false, hold_until: null });
    editor({ status: "draft" });
    expect(await screen.findByText("Our team didn't approve this item.")).toBeTruthy();
  });

  it("SHO-148: the number pad, a farm item's notice label, and the lead hint", () => {
    editor({ status: "draft", kind: "farm", subtype: "eggs" });
    const lead = screen.getByLabelText("Days' notice you need");
    expect(lead.getAttribute("inputmode")).toBe("numeric");
    // (train) an item with a ready count reads the pickup-notice hint (sed.ie.pickupNoticeHint); "Up to 60" is the others'.
    expect(screen.getByText("0 means buyers can pick it up today, on a day you're open.")).toBeTruthy();
    expect(screen.getByLabelText("How many are ready").getAttribute("inputmode")).toBe("numeric");
  });

  it("SHO-150: the sales-tax statement explains itself", () => {
    editor({ status: "draft", kind: "home_food", subtype: "baked_goods" });
    expect(screen.getByTestId("stmt-sales-tax-help").textContent).toContain("Not yet? That office can register you.");
  });

  it("SHO-151: the service place choice says Saved", async () => {
    api.setShopItemAtBuyer.mockResolvedValue(undefined);
    editor({ kind: "service", subtype: "home_service", stock_count: null, at_buyer: false } as Partial<ShopItem>);
    fireEvent.change(document.getElementById("item-where") as HTMLSelectElement, { target: { value: "buyer" } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved."));
  });

  it("SHO-152: a phone number in the description is said under Description; in the title, under Title", async () => {
    const leak = (where: string) => Object.assign(new Error(`A phone number in the ${where}. Keep phone numbers, emails, websites and social accounts off your items; Louisiana Helpr does not allow contact details in Shops.`), { code: "23514" });
    expect(itemFieldOfError(leak("description"))).toBe("description");
    expect(itemFieldOfError(leak("title"))).toBe("title");
    api.updateShopItem.mockRejectedValue(leak("description"));
    editor();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Call 337-555-0100" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.getByLabelText("Description").getAttribute("aria-invalid")).toBe("true"));
    expect(document.getElementById("item-description-error")?.textContent).toMatch(/^A phone number in the description\./);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

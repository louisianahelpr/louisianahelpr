/**
 * Fix queue 12-03, packet Q4-75: Shops "Open a shop" / "Edit my shop" (/shops/mine, ShopEditView).
 *
 * SHO-053  the About hint (and the questions' help) name what the filter refuses: social names, payment apps, "cash only".
 * SHO-056  the hours legend says they are the days buyers can get their orders; no day ticked says what that costs.
 * SHO-057  the parish follows New Orleans / Baton Rouge / Metairie (parishForTown); chips say "Orleans Parish";
 *          the list is no longer a 192px scroll box inside the page.
 * SHO-058  photos: "Adding your photo…" while one goes up, 44px pickers that grey out and ring, the cover previewed as
 *          the wide strip it is, "Change logo/cover", "Add a photo (n of 12)" off at 12, Remove asks first.
 * SHO-059  an existing shop's form is the "Shop details" card with "Save shop details"; closing is in the last card.
 * SHO-127  a row's Edit opens /shops/mine#edit-item=<id>, its own "Edit item" screen.
 * SHO-128  the add-item screen does not wait on the shop page, categories or custom orders.
 *
 * @mutate src/components/shops/ShopEditView.tsx |     const fromTown = parishForTown(form.areaLabel)?.name ?? null; |     const fromTown = null as string \| null;
 * @mutate src/components/shops/ShopParishesField.tsx |               {label(name)}\n |               {name}\n
 * @mutate src/components/shops/ShopParishesField.tsx |       <div className="rounded-xl border border-border p-3 grid | <div className="max-h-48 overflow-y-auto rounded-xl border border-border p-3 grid
 * @mutate src/components/shops/ShopEditView.tsx |       <p className="text-ds-11 text-muted-foreground">{t("sed.aboutRules")}</p> |       <p className="text-ds-11 text-muted-foreground">{t("sed.aboutHint")}</p>
 * @mutate src/components/shops/ShopHoursFields.tsx |   const noDays = !Object.values(hours).some((h) => h.open); |   const noDays = false;
 * @mutate src/components/shops/ShopEditPhotos.tsx |       {adding && ( |       {false && (
 * @mutate src/components/shops/ShopEditPhotos.tsx | busy={busy \|\| galleryFull} | busy={busy}
 * @mutate src/components/shops/ShopEditPhotos.tsx |         onPrimary={() => { if (asking) onRemove(asking); setAsking(null); }} |         onPrimary={() => setAsking(null)}
 * @mutate src/components/shops/ShopEditView.tsx |       {myId.data && <ShopCloseCard | {false && <ShopCloseCard
 * @mutate src/components/shops/ShopEditView.tsx |   const startEditing = editHash ? decodeURIComponent(editHash[1]) : null; |   const startEditing = null as string \| null;
 * @mutate src/components/shops/ShopEditView.tsx |   if (itemScreen && myId.data && user?.id) { |   if (itemScreen && myId.data && user?.id && !shop.isLoading && !categories.isLoading) {
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";
import { enShopOrders } from "@/lib/i18n/enShopOrders";
import { esShopOrders } from "@/lib/i18n/esShopOrders";
import { blankComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })) } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const account = { user: { id: "u1" }, profile: {}, isLoading: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: vi.fn() }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, onBack, children }: { title: string; onBack?: () => void; children: ReactNode }) => (
    <main><button type="button" onClick={onBack}>Go back</button><h1>{title}</h1>{children}</main>
  ),
}));
vi.mock("@/components/shops/ShopPickupAddressSection", () => ({ default: () => <section data-testid="stub-pickup" /> }));
vi.mock("@/components/shops/ShopPermitSection", () => ({ default: () => <section data-testid="stub-permit" /> }));
vi.mock("@/components/shops/ShopNotificationsRow", () => ({ ShopNotificationsRow: () => null }));
// The items section is its own test (q4-75-items); here it shows which screen the page asked it for.
vi.mock("@/components/shops/ShopItemsSection", () => ({
  default: (p: { startAdding?: boolean; startEditing?: string | null; onEdit?: (id: string) => void }) => (
    <section data-testid="stub-items" data-adding={p.startAdding ? "yes" : "no"} data-editing={p.startEditing ?? ""}>
      {p.onEdit && <button type="button" onClick={() => p.onEdit?.("i 1")}>Stub edit</button>}
    </section>
  ),
}));

const api = vi.hoisted(() => ({
  fetchShop: vi.fn(),
  fetchMyShopId: vi.fn(async () => "s1" as string | null),
  saveMyShopAll: vi.fn(async () => "s1"),
}));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_slug: "food", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), fetchCustomOrders: async () => "off" }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), fetchShopItems: async () => [] }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: async () => [] }));
vi.mock("@/lib/shops/faqs", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/faqs")>()), fetchShopFaqs: async () => [] }));

import ShopEditView from "@/components/shops/ShopEditView";
import ShopEditPhotos from "@/components/shops/ShopEditPhotos";
import { ShopHoursFields } from "@/components/shops/ShopHoursFields";
import { EMPTY_HOURS } from "@/components/shops/shopEditForm";

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u1", name: "Bayou Bakes", about: "Kolaches.", category: "bakery", parishes_served: ["Lafayette"],
  area_label: "Broussard", storefront: false, pin_lat: 30.15, pin_lng: -91.96, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: true, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-15", ...over,
});

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shops/mine" element={<ShopEditView />} />
          <Route path="/shops/:id" element={<p>Shop page</p>} />
          <Route path="/shops" element={<p>Shops home</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchMyShopId.mockResolvedValue("s1");
  api.fetchShop.mockResolvedValue(page());
});

const noDash = (s: string) => expect(s).not.toMatch(/—/);

describe("Q4-75 copy", () => {
  it("SHO-053: the About hint names social names, payment apps and 'cash only', and points to the social boxes", async () => {
    renderAt("/shops/mine");
    await screen.findByRole("button", { name: "Save shop details" }, { timeout: 8000 });
    const hint = screen.getByText(enShopEdit["sed.aboutRules"]);
    for (const w of [/phone numbers/, /emails/, /websites/, /Instagram/, /@yourname/, /Venmo/, /Cash App/, /Zelle/, /PayPal/, /cash only/]) {
      expect(hint.textContent).toMatch(w);
    }
    expect(screen.queryByText(enShopEdit["sed.aboutHint"])).toBeNull();
    // The questions' help names the same rule list.
    for (const w of [/Venmo/, /Zelle/, /cash only/, /social media/]) expect(enShopEdit["sed.faq.helpRules"]).toMatch(w);
    expect(src("src/components/shops/ShopFaqsEditor.tsx")).toContain('t("sed.faq.helpRules")');
    for (const k of ["sed.aboutRules", "sed.faq.helpRules"] as const) {
      expect(esShopEdit[k]).not.toBe(enShopEdit[k]);
      noDash(enShopEdit[k]);
      noDash(esShopEdit[k]);
    }
  });

  it("SHO-056: the hours say what they do, a new shop hears its starting days, and no day ticked warns in red", () => {
    const none = EMPTY_HOURS(); // every day unticked
    const weekdays = Object.fromEntries(Object.entries(none).map(([d, h]) => [d, { ...h, open: Number(d) >= 1 && Number(d) <= 5 }])) as typeof none;
    const { rerender } = render(<ShopHoursFields hours={weekdays} isNew storefront errors={{}} onChange={() => {}} />);
    expect(screen.getByRole("group", { name: /^Days and hours buyers can get their orders/ })).toBeTruthy();
    expect(screen.getByTestId("shop-hours-help").textContent).toBe(`${enShopEdit["sed.hoursHelp"]} ${enShopEdit["sed.hoursNewStart"]}`);
    expect(screen.queryByTestId("shop-hours-none")).toBeNull();
    rerender(<ShopHoursFields hours={none} isNew={false} storefront errors={{}} onChange={() => {}} />);
    expect(screen.getByTestId("shop-hours-help").textContent).toBe(enShopEdit["sed.hoursHelp"]);
    const warn = screen.getByTestId("shop-hours-none");
    expect(warn.textContent).toBe("With no days picked, buyers can't order and items can't go live. Pick at least one day.");
    expect(warn.className).toContain("text-destructive-ink");
    // The folded one-line view (no storefront) warns too.
    rerender(<ShopHoursFields hours={none} isNew={false} storefront={false} errors={{}} onChange={() => {}} />);
    expect(screen.getByTestId("shop-hours-folded")).toBeTruthy();
    expect(screen.getByTestId("shop-hours-none")).toBeTruthy();
    for (const k of ["sed.hoursLegend", "sed.hoursHelp", "sed.hoursNewStart", "sed.hoursNoDays"] as const) {
      expect(esShopEdit[k]).not.toBe(enShopEdit[k]);
      noDash(enShopEdit[k]);
      noDash(esShopEdit[k]);
    }
  });
});

describe("SHO-057: parishes", () => {
  it("SHO-057: typing New Orleans on a new shop picks Orleans Parish, and chips and rows say 'Parish'", async () => {
    api.fetchMyShopId.mockResolvedValue(null);
    renderAt("/shops/mine");
    await screen.findByRole("button", { name: "Open my shop" }, { timeout: 8000 });
    expect(screen.getByText(enShopEdit["sed.parishesNoneYet"])).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Town or neighborhood"), { target: { value: "New Orleans" } });
    const chips = await screen.findByRole("list", { name: enShopEdit["sed.parishesPicked"] });
    expect(within(chips).getByText("Orleans Parish")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Town or neighborhood"), { target: { value: "Baton Rouge" } });
    await waitFor(() => expect(within(screen.getByRole("list", { name: enShopEdit["sed.parishesPicked"] })).getByText("East Baton Rouge Parish")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: enShopEdit["sed.parishesAdd"] }));
    const list = screen.getByTestId("shop-parish-list");
    expect(list.className).not.toMatch(/max-h-48|overflow-y-auto/);
    expect(within(list).getByText("Acadia Parish")).toBeTruthy();
    expect(esShopOrders["shv.parishLabel"]).toBe("Parroquia {name}");
    expect(enShopOrders["shv.parishLabel"]).toBe("{name} Parish");
    expect(src("src/components/shops/ShopView.tsx")).toContain('t("shv.parishLabel", { name: p })');
  });
});

describe("SHO-058: photos", () => {
  const ph = (id: string, kind: "logo" | "cover" | "gallery") => ({ id, kind, storage_path: `${id}.jpg` });

  it("SHO-058: a photo on its way up says so, and the pickers are 44px, grey out and ring on focus", () => {
    render(<ShopEditPhotos photos={[]} busy adding onAdd={() => {}} onRemove={() => {}} />);
    expect(screen.getByRole("status").textContent).toContain("Adding your photo");
    const span = screen.getAllByText("Choose cover").find((e) => e.getAttribute("aria-hidden") === "true") as HTMLElement;
    for (const c of ["min-h-11", "peer-disabled:opacity-50", "peer-disabled:cursor-not-allowed", "peer-focus-visible:ring-2"]) expect(span.className).toContain(c);
    expect((span.previousElementSibling as HTMLInputElement).className).toContain("peer");
    expect((span.previousElementSibling as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole("heading", { name: enShopEdit["sed.photos"] }).className).toContain("text-base font-semibold");
  });

  it("SHO-058: the cover previews as the wide strip, logo as a square, 'Change' labels, the count, and off at 12", () => {
    const gallery = Array.from({ length: 12 }, (_, i) => ph(`g${i}`, "gallery"));
    render(<ShopEditPhotos photos={[ph("c", "cover"), ph("l", "logo"), ...gallery]} busy={false} onAdd={() => {}} onRemove={() => {}} />);
    const coverImg = screen.getByTestId("shop-photo-cover").querySelector("img") as HTMLImageElement;
    expect(coverImg.className).toContain("h-40 w-full");
    expect(screen.getByText(enShopEdit["sed.coverHelp"])).toBeTruthy();
    expect((screen.getByTestId("shop-photo-logo").querySelector("img") as HTMLImageElement).className).toContain("h-20 w-20");
    expect(screen.getByText(enShopEdit["sed.logoHelp"])).toBeTruthy();
    expect(screen.getAllByText("Change cover").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Change logo").length).toBeGreaterThan(0);
    const add = screen.getAllByText("Add a photo (12 of 12)").find((e) => e.getAttribute("aria-hidden") === "true") as HTMLElement;
    expect((add.previousElementSibling as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(enShopEdit["sed.galleryFull"])).toBeTruthy();
  });

  it("SHO-058: Remove is a 44px target and asks before it deletes", async () => {
    const onRemove = vi.fn();
    render(<ShopEditPhotos photos={[ph("g1", "gallery")]} busy={false} onAdd={() => {}} onRemove={onRemove} />);
    expect(screen.getAllByText("Add a photo (1 of 12)").length).toBeGreaterThan(0);
    const remove = screen.getByRole("button", { name: "Remove" });
    expect(remove.className).toContain("h-11"); // size="sm" is the 44px button
    fireEvent.click(remove);
    expect(onRemove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(onRemove).toHaveBeenCalledWith("g1");
  });
});

describe("SHO-059: layout", () => {
  it("SHO-059: the form is the 'Shop details' card, and closing sits in the last card, after the items", async () => {
    renderAt("/shops/mine");
    const save = await screen.findByRole("button", { name: "Save shop details" }, { timeout: 8000 });
    const form = save.closest("form") as HTMLFormElement;
    expect(within(form).getByRole("heading", { name: "Shop details" })).toBeTruthy();
    expect(form.className).toContain("rounded-2xl border border-border bg-card p-4");
    expect(within(form).queryByRole("button", { name: "Close my shop" })).toBeNull();
    expect(within(form).queryByRole("heading", { name: enShopEdit["sed.photos"] })).toBeNull();
    const card = await screen.findByTestId("shop-close-card");
    expect(within(card).getByRole("heading", { name: "Take a break or close" })).toBeTruthy();
    const close = within(card).getByRole("button", { name: "Close my shop" });
    expect(close.className).toContain("text-destructive-ink");
    expect(within(card).getByText(enShopEdit["sed.closeCardBody"])).toBeTruthy();
    // Order: details, photos, pickup, questions, permit, items, then the close card last.
    const order = [form, document.getElementById("photos"), screen.getByTestId("stub-pickup"), document.getElementById("questions"),
      screen.getByTestId("stub-permit"), screen.getByTestId("stub-items"), card] as HTMLElement[];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    for (const k of ["sed.detailsTitle", "sed.saveDetails", "sed.closeCardTitle", "sed.closeCardBody"] as const) {
      expect(esShopEdit[k]).not.toBe(enShopEdit[k]);
      noDash(enShopEdit[k]);
    }
  });
});

describe("SHO-127 / SHO-128: item screens", () => {
  it("SHO-127: a row's Edit opens its own 'Edit item' screen for that item", async () => {
    renderAt("/shops/mine");
    fireEvent.click(await screen.findByRole("button", { name: "Stub edit" }, { timeout: 8000 }));
    expect(await screen.findByRole("heading", { name: "Edit item" })).toBeTruthy();
    const items = screen.getByTestId("stub-items");
    expect(items.getAttribute("data-editing")).toBe("i 1");
    expect(screen.queryByRole("button", { name: "Save shop details" })).toBeNull();
  });

  it("SHO-128: the add-item screen opens without waiting for the shop page, and its placeholder is titled 'Add an item'", async () => {
    api.fetchShop.mockReturnValue(new Promise(() => {}));
    let release: (v: string) => void = () => {};
    api.fetchMyShopId.mockReturnValue(new Promise<string>((r) => { release = r; }));
    renderAt("/shops/mine#add-item");
    expect(screen.getByRole("heading", { name: "Add an item" })).toBeTruthy();
    expect(screen.getByTestId("shop-item-screen-skeleton")).toBeTruthy();
    release("s1");
    const items = await screen.findByTestId("stub-items");
    expect(items.getAttribute("data-adding")).toBe("yes");
    expect(screen.queryByText("My shop")).toBeNull();
  });
});

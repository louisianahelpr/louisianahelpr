/**
 * Social pages (owner 12-03, slice L2): in the admin reports queue a reported shop's links show as plain text (never
 * a link an admin could open), each with "Remove", plus "Remove all links"; each asks for a reason (at least 3
 * characters, as the server) and calls shops_admin_clear_links through clearShopLinks. The report stays open.
 *
 * @mutate src/components/admin/adminReports/ShopReportPanel.tsx |         await api.clearShopLinks(shop.shop_id, linkTarget, note.trim()); |         await api.clearShopLinks(shop.shop_id, "all", note.trim());
 * @mutate src/components/admin/adminReports/ShopReportPanel.tsx |   if (!shop \|\| shop.kind !== "shop") return []; |   if (!shop) return [];
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReportedShop } from "@/lib/shops/reports";

const clearShopLinks = vi.fn();
const hideReportedShop = vi.fn();
vi.mock("@/lib/shops/reports", () => ({
  clearShopLinks: (...a: unknown[]) => clearShopLinks(...a),
  hideReportedShop: (...a: unknown[]) => hideReportedShop(...a),
  takeDownShopItem: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

import { toast } from "sonner";
import { ShopReportPanel } from "./ShopReportPanel";

const SHOP: ReportedShop = {
  reported_id: "s1",
  kind: "shop",
  shop_id: "s1",
  owner_id: "o1",
  label: "Bayou Bakes",
  status: "open",
  shop_hidden: false,
  is_seed: true,
  instagram_url: "https://www.instagram.com/bayoubakes",
  facebook_url: null,
  tiktok_url: "https://www.tiktok.com/@bayoubakes",
};

beforeEach(() => {
  clearShopLinks.mockReset().mockResolvedValue(1);
  hideReportedShop.mockReset();
});
afterEach(() => cleanup());

const renderPanel = (shop: ReportedShop = SHOP, open = true) =>
  render(
    <MemoryRouter>
      <ShopReportPanel shop={shop} reportId="r1" content="Bayou Bakes" open={open} onDone={vi.fn()} />
    </MemoryRouter>,
  );

describe("ShopReportPanel: a reported shop's links", () => {
  it("lists the set links as plain text, never as links", () => {
    renderPanel();
    const box = screen.getByTestId("shop-report-links");
    expect(box.textContent).toContain("Instagram: https://www.instagram.com/bayoubakes");
    expect(box.textContent).toContain("TikTok: https://www.tiktok.com/@bayoubakes");
    expect(box.textContent).not.toContain("Facebook");
    expect(within(box).queryAllByRole("link")).toHaveLength(0);
    expect(within(box).getAllByRole("button", { name: "Remove" })).toHaveLength(2);
    expect(within(box).getByRole("button", { name: "Remove all links" })).toBeTruthy();
  });

  it("Remove asks for a reason, then takes that one link off", async () => {
    renderPanel();
    fireEvent.click(within(screen.getByTestId("shop-report-links")).getAllByRole("button", { name: "Remove" })[1]);
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Remove this link?")).toBeTruthy();
    const confirm = within(dialog).getByRole("button", { name: "Remove" });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Reason the owner reads"), { target: { value: "Not their page" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(clearShopLinks).toHaveBeenCalledWith("s1", "tiktok", "Not their page"));
    await waitFor(() => expect(screen.getByTestId("shop-report-links").textContent).not.toContain("TikTok"));
    expect(hideReportedShop).not.toHaveBeenCalled();
  });

  it("Remove all links takes every link off with one reason", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Remove all links" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Remove all links?")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Reason the owner reads"), { target: { value: "Unsafe links" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove all links" }));
    await waitFor(() => expect(clearShopLinks).toHaveBeenCalledWith("s1", "all", "Unsafe links"));
    // The confirmation is what the wait is for; the links block is gone with it.
    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith("Links removed. The owner was told why.");
      expect(screen.queryByTestId("shop-report-links")).toBeNull();
    });
  });

  it("shows no Remove once the report is closed, and no links block for an item report or a shop with none", () => {
    renderPanel(SHOP, false);
    expect(within(screen.getByTestId("shop-report-links")).queryAllByRole("button")).toHaveLength(0);
    cleanup();
    renderPanel({ ...SHOP, kind: "shop_item", reported_id: "i1", status: "live" });
    expect(screen.queryByTestId("shop-report-links")).toBeNull();
    cleanup();
    renderPanel({ ...SHOP, instagram_url: null, tiktok_url: null });
    expect(screen.queryByTestId("shop-report-links")).toBeNull();
  });
});

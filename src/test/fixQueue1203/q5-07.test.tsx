/**
 * Fix queue 12-03, packet Q5-07 (Declutter item page): DEC-066, DEC-590, V-218, V-219, FTU-0788, FTU-0796.
 * V-217 (the bubble is the labeled "Ask" button, FTU-0471) and V-220 (one breadcrumb from lg, desktopHidesHeader) were
 * already fixed on the train.
 *
 * @mutate src/components/declutter/DeclutterItemView.tsx |     && item.data.status === "live"); | && (item.data.status === "live" \|\| item.data.status === "reserved"));
 * @mutate src/components/declutter/DeclutterItemView.tsx | (boughtByMe ? <Suspense fallback={null}><ItemOrderProblemLink /></Suspense> : <DeclutterReportListing itemId={itemId} />) | <DeclutterReportListing itemId={itemId} />
 * @mutate src/components/declutter/DeclutterItemView.tsx | {isAdmin && !ownListing && it.status === "live" && | {false && !ownListing && it.status === "live" &&
 * @mutate src/components/declutter/DeclutterItemRows.tsx | lg:w-[calc((100%-3rem)/5)] | lg:w-[18%]
 * @mutate src/components/declutter/DeclutterItemRows.tsx | : wordInLang("ip.rows.similar", "More from this category")} items={similarRows} | : wordInLang("ip.rows.similar", "Similar items")} items={similarRows}
 * @mutate src/components/declutter/DeclutterItemRows.tsx | <Row title={wordInLang("ip.rows.similar", "More from this category")} items={rows} | <Row title={wordInLang("ip.rows.similar", "Similar items")} items={rows}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const h = vi.hoisted(() => ({ cart: [] as unknown[], takeDown: vi.fn(async () => "ok") }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/declutter/api")>("@/lib/declutter/api")),
  fetchMyCart: async () => h.cart,
  takeDownListing: h.takeDown,
}));
vi.mock("@/lib/declutter/paidCents", () => ({ fetchMyPaidCents: async (ids: string[]) => new Map(ids.map((i) => [i, 3150])) }));

import { ItemBoughtNotice, ItemOrderProblemLink } from "@/components/declutter/ItemBoughtNotice";
import { AdminItemTakeDown } from "@/components/admin/adminReports/DeclutterTakeDown";
import { enItemPage } from "@/lib/i18n/enItemPage";
import { esItemPage } from "@/lib/i18n/esItemPage";

afterEach(cleanup);
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const line = (status: string) => ({ line_id: "l1", item_id: "i1", my_side: "buyer", status: "paid", order_id: "o1", order_status: status, price_cents: 3000 });

describe("Q5-07", () => {
  it("DEC-066: a bought item says what the buyer paid and links to their order", async () => {
    h.cart = [line("paid")];
    wrap(<ItemBoughtNotice itemId="i1" free={false} />);
    expect(await screen.findByText("You paid $31.50")).toBeTruthy();
    expect(screen.getByRole("link", { name: /buying/i }).getAttribute("href")).toBe("/declutter?tab=buying&order=o1");
  });

  it("DEC-066: once handed over it says Picked up with the review link, not the pickup line", async () => {
    h.cart = [line("handed_over")];
    wrap(<ItemBoughtNotice itemId="i1" free={false} />);
    expect(await screen.findByText(/Picked up\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Leave a review" }).getAttribute("href")).toBe("/declutter?tab=buying&order=o1&review=1");
    expect(screen.queryByText(/your pickup and messages/i)).toBeNull();
  });

  it("DEC-590: an admin can take a listing down with no report (reportId null)", async () => {
    wrap(<AdminItemTakeDown itemId="i9" title="Lamp" onDone={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Admin: take this listing down" }));
    fireEvent.change(await screen.findByLabelText("Reason the seller reads"), { target: { value: "Not allowed" } });
    fireEvent.click(screen.getByRole("button", { name: "Take It Down" }));
    await waitFor(() => expect(h.takeDown).toHaveBeenCalledWith("i9", "Not allowed", null));
  });

  it("DEC-590: the item page shows the admin action only to an admin who is not the seller", () => {
    const s = [src("src/components/declutter/DeclutterItemView.tsx"), src("src/components/declutter/declutterItemLazy.tsx"), src("src/components/declutter/useItemSellerReads.ts")].join("\n");
    expect(s).toContain('{isAdmin && !ownListing && it.status === "live" && ');
    expect(s).toContain("AdminItemTakeDown");
  });

  it("FTU-0788: a bought item points to Buying instead of the moderation report", () => {
    wrap(<ItemOrderProblemLink />);
    expect(screen.getByRole("link", { name: "Problem with your order? Report it in Buying" }).getAttribute("href")).toBe("/declutter?tab=buying");
    expect([src("src/components/declutter/DeclutterItemView.tsx"), src("src/components/declutter/declutterItemLazy.tsx"), src("src/components/declutter/useItemSellerReads.ts")].join("\n")).toContain("boughtByMe ? <Suspense fallback={null}><ItemOrderProblemLink /></Suspense> : <DeclutterReportListing");
  });

  it("FTU-0796: the bundle line and box are read only for a live item", () => {
    const s = [src("src/components/declutter/DeclutterItemView.tsx"), src("src/components/declutter/declutterItemLazy.tsx"), src("src/components/declutter/useItemSellerReads.ts")].join("\n");
    expect(s).toMatch(/useBundleSummary\([^]*?&& item\.data\.status === "live"\);/);
  });

  it("V-218: from lg the row shows five whole cards, never a sliced one", () => {
    expect(src("src/components/declutter/DeclutterItemRows.tsx")).toContain("lg:w-[calc((100%-3rem)/5)]");
  });

  it("V-218: the row has previous/next arrows from lg, shown only when there is more to scroll", () => {
    const rows = src("src/components/declutter/DeclutterItemRows.tsx");
    expect(rows).toContain("<DeclutterRowArrows scroller={scroller} />");
    const arrows = src("src/components/declutter/DeclutterRowArrows.tsx");
    // noNewHandMadeControls (12-12): the arrows are the shared RoundIconButton at its 36px size (w-9 h-9).
    expect(arrows).toContain('<RoundIconButton size="sm"');
    expect(arrows).toContain("z-10 hidden");
    expect(arrows).toContain("lg:flex");
    expect(arrows).toContain("scrollBy");
    expect(esItemPage["ip.rows.next"]).toBeTruthy();
  });

  it("DEC-066: the bought notice does not pull in the checkout dictionary (first paint)", () => {
    expect(src("src/components/declutter/ItemBoughtNotice.tsx")).not.toContain("enDeclBuy");
  });

  it("V-219: the row says what it is, not 'Similar items', in both languages", () => {
    expect(enItemPage["ip.rows.similar"]).toBe("More from this category");
    expect(enItemPage["ip.rows.similarNear"]).toBe("More from this category near you");
    expect(esItemPage["ip.rows.similar"]).toBe("Más de esta categoría");
    expect(src("src/components/declutter/DeclutterItemRows.tsx")).not.toContain("Similar items");
    expect(Object.keys(enItemPage).filter((k) => k in esItemPage).length).toBeGreaterThan(104);
    for (const k of ["ip.youPaid", "ip.pickedUp", "ip.orderProblem"] as const) expect(esItemPage[k]).toBeTruthy();
  });
});

/**
 * Q4-79 DEC-311: Moving sales are visible to guests, so "Share sale" lands on a profile that shows the sale.
 *
 * @mutate src/components/profile/publicProfile/PublicProfileMovingSale.tsx | <MovingSaleBanner guestHandle={handle} /> | {null}
 * @mutate src/components/declutter/MovingSaleBanner.tsx | const on = guest \|\| (declutter && moving); | const on = declutter && moving;
 * @mutate src/components/declutter/MovingSaleBanner.tsx | guestHandle ? `/u/${guestHandle}` | `/user/${sellerId}`
 * @mutate src/lib/declutter/movingSale.ts | declutter_public_moving_sale | declutter_seller_moving_sale
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const rpc = vi.fn();
const shareNative = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: () => { throw new Error("no table read for a guest"); } } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/lib/declutter/api", () => ({ fetchPhotos: async () => [], fetchWatching: async () => new Set(), photoPublicUrl: (p: string) => p, setWatch: vi.fn() }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: (a: unknown) => shareNative(a) }));
vi.mock("@/lib/hireMe", () => ({ hireTargetByHandle: vi.fn() }));

const { PublicProfileMovingSale } = await import("@/components/profile/publicProfile/PublicProfileMovingSale");

const SALE = {
  move_out_on: "2099-01-31", sale_name: "Eli's moving sale", sale_starts_on: null,
  items: [{ id: "i1", status: "live", title: "Couch", current_price_cents: 2500, area_label: "Lafayette", category: "furniture" }],
};
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><PublicProfileMovingSale handle="eli-b" currentUserId={null} isMe={false} /></MemoryRouter>
    </QueryClientProvider>,
  );

describe("DEC-311: a guest sees the moving sale on /u/<handle>", () => {
  beforeEach(() => { rpc.mockReset(); shareNative.mockReset(); });

  it("DEC-311: a signed-out visitor reads the sale by handle (no switches, no member id) and sees its items", async () => {
    rpc.mockResolvedValue({ data: SALE, error: null });
    show();
    expect(await screen.findByText("Eli's moving sale")).toBeInTheDocument();
    expect(screen.getByText("Couch")).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("declutter_public_moving_sale", { p_handle: "eli-b" });
    // A guest's Follow sale goes to sign-up and comes back to this page.
    expect(screen.getByRole("link", { name: "Follow sale" })).toHaveAttribute("href", "/signup?redirect=%2Fu%2Feli-b");
  });

  it("DEC-311: Share sale from a guest's view shares the profile's own /u/<handle> link", async () => {
    rpc.mockResolvedValue({ data: SALE, error: null });
    show();
    (await screen.findByRole("button", { name: /Share sale/ })).click();
    await waitFor(() => expect(shareNative).toHaveBeenCalled());
    expect((shareNative.mock.calls[0][0] as { url: string }).url).toMatch(/\/u\/eli-b$/);
  });

  it("DEC-311: while sign-in is still settling, no guest read and no guest banner", async () => {
    rpc.mockResolvedValue({ data: SALE, error: null });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><PublicProfileMovingSale handle="eli-b" currentUserId={null} isMe={false} authReady={false} /></MemoryRouter>
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(rpc).not.toHaveBeenCalled();
    expect(screen.queryByText("Eli's moving sale")).toBeNull();
  });

  it("DEC-311: no sale (the server answers null): the guest sees nothing", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    show();
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByTestId("moving-sale-banner")).toBeNull();
  });

  it("DEC-311: the migration is anon-callable, address-free and behind both switches set to everyone", () => {
    const sql = readFileSync("supabase/migrations/20261211060000_q4_79_declutter_public_moving_sale.sql", "utf8");
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.declutter_public_moving_sale\(text\) TO anon/);
    expect(sql).toMatch(/declutter_open_to_guests\(\)/);
    expect(sql).toMatch(/key = 'declutter_moving_out' AND s\.audience = 'everyone'/);
    expect(blankComments(readFileSync("src/lib/declutter/movingSale.ts", "utf8"))).toMatch(/declutter_public_moving_sale/);
    expect(sql.replace(/--.*$/gm, "")).not.toMatch(/pickup_address|'seller_id'/);
  });
});

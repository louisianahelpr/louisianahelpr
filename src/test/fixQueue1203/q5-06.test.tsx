/**
 * Q5-06 Declutter free items and donations.
 * DEC-408 was already fixed (DeclutterGuestFreeHow, src/test/declutterGuestFreeHow1207.test.tsx).
 * DEC-065 is skipped: it needs a new public read of a seller's delivery terms.
 *
 * @mutate src/components/declutter/DeclutterPriceDrop.tsx | text-[hsl(var(--sienna-ink))]" | text-[hsl(var(--burnt-sienna))]"
 * @mutate src/components/declutter/DeclutterYourOffer.tsx | &offer=${encodeURIComponent(offer.offer_id)} | 
 * @mutate src/components/declutter/DeclutterGuest.tsx | gw("g.sellerLabel") | wordInLang("ip.soldBy", "Sold by")
 * @mutate src/components/declutter/DeclutterGuest.tsx | /signup?redirect=${encodeURIComponent("/declutter?tab=wanted&post=1")} | /login?redirect=${here(location)}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { enGuest } from "@/lib/i18n/enGuest";
import { esGuest } from "@/lib/i18n/esGuest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string) =>
      Promise.resolve({
        data: fn === "declutter_guest_seller_card" ? [{ display_name: "Ann S.", avg_rating: null, review_count: 0, pickup_count: 0, handle: null, member_since: null }] : null,
        error: null,
      }),
  },
}));

import { DeclutterGuestBrowseJoin, DeclutterGuestSeller } from "@/components/declutter/DeclutterGuest";
import { PriceDropBanner } from "@/components/declutter/DeclutterPriceDrop";
import { YourOfferBox } from "@/components/declutter/DeclutterYourOffer";
import type { MyOffer } from "@/lib/declutter/api";

afterEach(cleanup);

describe("Q5-06", () => {
  it("FTU-0731 + FTU-1337: a guest's Wanted link goes to sign-up, in plain words", () => {
    render(
      <MemoryRouter initialEntries={["/declutter?tab=wanted"]}>
        <DeclutterGuestBrowseJoin />
      </MemoryRouter>,
    );
    const a = screen.getByText(enGuest["g.want.wantedPost"]).closest("a")!;
    expect(a.getAttribute("href")).toBe(`/signup?redirect=${encodeURIComponent("/declutter?tab=wanted&post=1")}`);
    expect(enGuest["g.want.wantedPost"]).toBe("Looking for something? Join free to post what you want");
    expect(enGuest["g.want.wantedPost"]).not.toMatch(/Wanted|—/);
    expect(esGuest["g.want.wantedPost"]).toBeTruthy();
  });

  it("FTU-0785: the guest seller card says Seller, not Sold by, on a paid item; Given by stays for free", async () => {
    const wrap = (free: boolean) =>
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter><DeclutterGuestSeller itemId="43e6f8f0-7c96-416e-be5c-01767e6ff4c9" free={free} /></MemoryRouter>
        </QueryClientProvider>,
      );
    wrap(false);
    expect(await screen.findByText("Seller")).toBeTruthy();
    expect(screen.queryByText("Sold by")).toBeNull();
    cleanup();
    wrap(true);
    expect(await screen.findByText("Given by")).toBeTruthy();
    expect(esGuest["g.sellerLabel"]).toBe("Vendedor");
  });

  it("DEC-074: the price-drop banner text uses the legible sienna ink, the fill keeps burnt sienna", () => {
    const { container } = render(
      <MemoryRouter><PriceDropBanner lowestCents={2000} at={new Date("2026-12-20T12:00:00Z")} /></MemoryRouter>,
    );
    const cls = container.querySelector("[data-price-drop]")!.className;
    expect(cls).toContain("text-[hsl(var(--sienna-ink))]");
    expect(cls).toContain("bg-[hsl(var(--burnt-sienna)/0.10)]");
    expect(cls).not.toContain("text-[hsl(var(--burnt-sienna))]");
  });

  it("DEC-116: 'Answer it' carries the offer id so Buying scrolls to the card", () => {
    const offer = {
      offer_id: "o-123", item_id: "i1", item_title: "Lamp", my_side: "buyer", amount_cents: 1200, awaiting: "buyer", status: "open",
      respond_by: new Date(Date.now() + 20 * 3600_000).toISOString(), counter_count: 0, current_price_cents: 1500,
    } as unknown as MyOffer;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter><YourOfferBox offer={offer} onChange={() => undefined} /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("link", { name: "Answer it" }).getAttribute("href")).toBe("/declutter?tab=buying&offer=o-123");
  });
});

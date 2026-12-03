/**
 * Fix queue 12-03 Q4-30, DEC-429: an open Wanted in its last 3 days has "Keep it up 30 more days" on its card, which
 * calls declutter_reopen_wanted (20261203233703 keeps an open post up from now) and says the new end. Earlier than
 * that, the card has only Edit and Stop looking. Server proof: src/test/pglite/declutterWantedKeepUp.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterWantedViews.tsx |   const endsSoon = post.status === "open" && leftMs > 0 && leftMs <= KEEP_UP_WINDOW_MS; |   const endsSoon = false;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WantedPost } from "@/lib/declutter/wanted";

const mine = { rows: [] as WantedPost[] };
const reopened: string[] = [];
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: { status: "ready", lat: 30, lng: -92, approximate: false }, askDevice: () => {}, asked: false, asking: false, deviceNote: null }),
}));
vi.mock("@/lib/declutter/wanted", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/wanted")>()),
  fetchMyWanted: async () => mine.rows,
  fetchWantedNear: async () => [],
  reopenWanted: async (id: string) => { reopened.push(id); return "2027-01-01T18:00:00Z"; },
}));

const { toast } = await import("sonner");
const { WantedView } = await import("@/components/declutter/DeclutterWantedViews");

const DAY = 86_400_000;
const post = (id: string, daysLeft: number): WantedPost => ({
  id, what: id === "soon" ? "Crib" : "Stroller", category: "baby_kids", max_price_cents: 3000, radius_miles: 10, status: "open",
  expires_at: new Date(Date.now() + daysLeft * DAY).toISOString(), created_at: "2026-11-05", matches: [], public: true,
  photo_paths: [], replies: [],
});

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/declutter?tab=wanted"]}><WantedView /></MemoryRouter>
  </QueryClientProvider>,
);

describe("DEC-429: keep an open Wanted up from its card", () => {
  beforeEach(() => { reopened.length = 0; vi.mocked(toast).mockClear(); });

  it("DEC-429 a post with 2 days left offers Keep it up 30 more days and says the new end; one with 20 days left does not", async () => {
    mine.rows = [post("soon", 2), post("later", 20)];
    const { container } = open();
    await screen.findByText("Crib");
    const buttons = [...container.querySelectorAll("[data-wanted-keep-up]")];
    expect(buttons).toHaveLength(1);
    expect(buttons[0].closest("[data-wanted-post]")?.getAttribute("data-wanted-post")).toBe("soon");
    expect(buttons[0].textContent).toBe("Keep it up 30 more days");
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(reopened).toEqual(["soon"]));
    await waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith("Kept up until Fri, Jan 1."));
  });

  it("DEC-429 a post already past its end is not offered the keep-up (Post again is the way back)", async () => {
    mine.rows = [post("soon", -1)];
    const { container } = open();
    await screen.findByText("Crib");
    expect(container.querySelector("[data-wanted-keep-up]")).toBeNull();
  });
});

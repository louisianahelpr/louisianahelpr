// @mutate src/components/declutter/DeclutterWantedViews.tsx | {noPostsYet && nearSection} | {!noPostsYet && nearSection}
/** Fix queue 1203 Q5-34 (Declutter: Wanted posts, part 2). FTU-1328: order of the two Wanted sections. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WantedPost } from "@/lib/declutter/wanted";

const mine = { rows: [] as WantedPost[] };
const origin = { value: { status: "ready", lat: 30, lng: -92, source: "device", approximate: false } as Record<string, unknown>, asked: false, canAskAgain: false };
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: origin.value, askDevice: () => {}, asked: origin.asked, asking: false, canAskAgain: origin.canAskAgain, deviceNote: null }),
}));
vi.mock("@/lib/declutter/wanted", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/wanted")>()),
  fetchMyWanted: async () => mine.rows,
  fetchWantedNear: async () => [],
  fetchWantedFromAlert: async () => null,
}));

const { WantedView } = await import("@/components/declutter/DeclutterWantedViews");
const { en } = await import("@/lib/i18n/en");

const post = (over: Partial<WantedPost> = {}): WantedPost => ({
  id: "w9", what: "Dresser", category: "furniture", max_price_cents: 4000, radius_miles: 10, status: "open",
  expires_at: new Date(Date.now() + 20 * 86_400_000).toISOString(), created_at: "2026-12-01", matches: [], public: true,
  photo_paths: [], replies: [], ...over,
});
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/declutter?tab=wanted"]}><WantedView /></MemoryRouter>
  </QueryClientProvider>,
);
const order = async () => {
  open();
  const mineH = await screen.findByRole("heading", { name: en["dsl.wh.mine"] });
  const nearH = await screen.findByRole("heading", { name: en["dsl.wh.near"] });
  return mineH.compareDocumentPosition(nearH);
};

describe("Q5-34", () => {
  beforeEach(() => { mine.rows = []; });
  it("FTU-1328 no posts yet: Wanted near you comes before Your Wanted posts", async () => {
    // DOCUMENT_POSITION_PRECEDING: near is before mine
    expect((await order()) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
  it("FTU-1328 once they have posts: Your Wanted posts stays first", async () => {
    mine.rows = [post()];
    expect((await order()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

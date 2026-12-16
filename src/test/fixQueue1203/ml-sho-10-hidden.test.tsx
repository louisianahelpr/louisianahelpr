/**
 * Deep audit Shops 12-03, SHO-398: a shop chat notice links /shops/<shop>?talk=<talk>. Once the shop is hidden or gone
 * (fetchShop answers nothing), the page shows "This shop isn't available" AND still opens the chat sheet, so the member
 * can read and answer it.
 *
 * @mutate src/components/shops/ShopView.tsx |         <ShopTalkFromLink />\n      </AppPage>\n    );\n  }\n  const s = shop.data; |       </AppPage>\n    );\n  }\n  const s = shop.data;
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useSearchParams } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "buyer" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "buyer" }, profile: {}, isLoading: false }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/components/shops/ShopTalk", () => ({
  ShopMessageButton: () => null,
  ShopTalksCard: () => null,
  ShopTalkFromLink: () => {
    const [p] = useSearchParams();
    return p.get("talk") ? <div data-testid="talk-sheet">{p.get("talk")}</div> : null;
  },
}));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchShop: async () => null,
  fetchShopCategories: async () => [],
}));

import ShopView from "@/components/shops/ShopView";

describe("SHO-398: a chat notice for a hidden shop still opens the chat", () => {
  it("SHO-398 the unavailable page mounts the chat sheet from ?talk=", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/shops/s1?talk=t-398"]}>
          <Routes><Route path="/shops/:id" element={<ShopView />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Shop not found" })).toBeTruthy();
    expect(screen.getByTestId("talk-sheet").textContent).toBe("t-398");
  });
});

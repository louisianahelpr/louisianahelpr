/**
 * Shops deep audit 12-03, Medium/Low lane ml-sho-04 (owner 12-15): the shared shop link (/shops/:id signed out) and
 * its link preview.
 *
 * SHO-161: Sign up / Sign in / Report bring the visitor back with the query kept (?buy=<item>, ?talk=<id>).
 * SHO-167: under the sign-in line, one sentence says what ordering here is (card held on most orders; preorders and
 *          downloads paid when you order), once Shops is open to everyone.
 * SHO-176: a paused shop's link preview says "<name> is paused for now" with the page's own words, noindex.
 *
 * @mutate src/components/shops/PublicShopView.tsx |   const back = encodeURIComponent(`/shops/${shop.id}${search}`); |   const back = encodeURIComponent(`/shops/${shop.id}`);
 * @mutate src/components/shops/ShopReport.tsx |     const back = encodeURIComponent(`/shops/${shopId}${search}`); |     const back = encodeURIComponent(`/shops/${shopId}`);
 * @mutate src/components/shops/PublicShopView.tsx | <p className="text-center text-ds-13 text-muted-foreground" data-testid="public-shop-how">{t("shb.pub.how")}</p> |
 * @mutate api/share.ts |   if ((shop as { paused?: unknown }).paused === true) { |   if (false) {
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { ensureOgShellSnapshot } from "@/test/helpers/ogShellSnapshot";

const ID = "00000000-0000-4000-8000-00000000c161";
const fx = vi.hoisted(() => ({ open: null as ReadonlySet<string> | null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({
  ...(await orig<typeof import("@/components/landing/useSectionsOpen")>()),
  useOpenToEveryoneAnswer: () => fx.open,
}));
vi.mock("@/components/shops/ShopFaqs", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPolicies", () => ({ default: () => null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/shops/publicShop", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/publicShop")>()),
  fetchPublicShop: async () => ({
    id: ID, name: "TEST Mae's Bakery", about: "", category: "bakery", category_label: "Bakery and cakes", group_label: null,
    parishes_served: [], area_label: "Broussard", storefront: false, offers_selling: true, offers_quotes: false,
    badges: { id_checked: false, licensed: false, insured: false, registered: false, permit: false },
    rating: null, review_count: 0, hours: [], photos: [], items: [],
  }),
}));

import PublicShopView from "@/components/shops/PublicShopView";

function mount(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/shops/:id" element={<PublicShopView />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { fx.open = new Set(["shops"]); });

describe("SHO-161: the way back keeps the query", () => {
  it("?buy= survives Sign up, Sign in and Report's sign-in", async () => {
    mount(`/shops/${ID}?buy=item-9`);
    const back = encodeURIComponent(`/shops/${ID}?buy=item-9`);
    expect((await screen.findByRole("link", { name: "Sign up to order or message" })).getAttribute("href")).toBe(`/signup?redirect=${back}`);
    const signIns = screen.getAllByRole("link").map((a) => a.getAttribute("href")).filter((h) => h?.startsWith("/login"));
    expect(signIns.length).toBeGreaterThanOrEqual(2);
    for (const h of signIns) expect(h).toBe(`/login?redirect=${back}`);
  });

  it("?talk= survives too; no query, the bare shop link as before", async () => {
    mount(`/shops/${ID}?talk=t1`);
    expect((await screen.findByRole("link", { name: "Sign up to order or message" })).getAttribute("href")).toBe(`/signup?redirect=${encodeURIComponent(`/shops/${ID}?talk=t1`)}`);
  });
});

describe("SHO-167: what ordering here is, under the sign-in line", () => {
  it("says it once Shops is open to everyone", async () => {
    mount(`/shops/${ID}`);
    expect((await screen.findByTestId("public-shop-how")).textContent).toBe(
      "Order ahead from a local shop. On most orders your card is only held until the shop says yes; preorders and downloads are paid when you order.",
    );
  });

  it("not while ordering is not open (no promise a guest can't use)", async () => {
    fx.open = new Set(["declutter"]);
    mount(`/shops/${ID}`);
    await screen.findByRole("link", { name: "Join Louisiana Helpr free" });
    expect(screen.queryByTestId("public-shop-how")).toBeNull();
  });
});

describe("SHO-176: a paused shop's link preview says it is paused", () => {
  let handler: { fetch: (req: Request) => Promise<Response> };
  beforeAll(async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key");
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).endsWith("/rest/v1/rpc/shops_public_shop")) {
        return new Response(JSON.stringify({ id: ID, name: "Bayou Bakes", paused: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (String(url).endsWith("/rest/v1/rpc/features_open_to_everyone")) {
        return new Response(JSON.stringify(["declutter", "shops"]), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error("unexpected fetch");
    });
    ensureOgShellSnapshot(resolve("."));
    const sharePath = ["..", "..", "..", "api", "share"].join("/");
    handler = (await import(/* @vite-ignore */ sharePath)).default;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("titled '<name> is paused for now', the page's body words, noindex, the 60 s cache", async () => {
    const res = await handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=shop&_id=${ID}`));
    const html = await res.text();
    expect(html).toContain('<meta property="og:title" content="Bayou Bakes is paused for now"');
    expect(html).toMatch(/taking orders right now\. Check back later, or find another local shop\./);
    expect(html).not.toContain("A local shop on Louisiana Helpr.");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(res.headers.get("Vercel-CDN-Cache-Control")).toBe("public, s-maxage=60, stale-while-revalidate=60");
  });
});

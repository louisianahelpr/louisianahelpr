/**
 * Fix queue 12-03, Q2-03, SHO-012 (review): "Use my location" on Shops Browse opens the location explainer with Shops'
 * words, not Declutter's. The real useDeclutterOrigin, useUserLocation and sheet (q2-03.test.tsx mocks the first).
 *
 * @mutate src/components/shops/ShopsHomeView.tsx |   const ask = useDeclutterOrigin(null, "shops_location"); |   const ask = useDeclutterOrigin();
 * @mutate src/components/declutter/useDeclutterOrigin.ts |   const device = useUserLocation(asked, rationale, attempts); |   const device = useUserLocation(asked, "declutter_location", attempts);
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const account = vi.hoisted(() => ({ user: { id: "u1" }, profile: { full_name: "Test Member" }, isLoading: false }));
vi.mock("@/components/sections/useSectionPrefs", async (orig) => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { ...(await orig<object>()), useSectionPrefs: () => ({ prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, visible: SECTIONS, setHidden: vi.fn(() => true), move: vi.fn(), putFirst: vi.fn() }) };
});
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/NotificationPanel", () => ({ default: () => null }));
vi.mock("@/components/notificationPanel/NotificationBell", () => ({ default: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", async (orig) => ({ ...(await orig<object>()), useAuthReady: () => ({ user: account.user, isReady: true }) }));
vi.mock("@/lib/needsYouStore", async (orig) => ({ ...(await orig<object>()), useNeedsYouCounts: () => ({ shops: 0 }) }));
vi.mock("@/lib/persistUserLocation", () => ({ persistUserLocation: async () => undefined }));
vi.mock("@/lib/errorLogger", async (orig) => ({ ...(await orig<object>()), report: () => {} }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyShopId: () => Promise.resolve(null),
  browseShops: () => Promise.resolve([]),
  fetchShopCategories: () => Promise.resolve([]),
  fetchShopCardExtras: () => Promise.resolve(new Map()),
}));

import ShopsHomeView from "@/components/shops/ShopsHomeView";
import { PermissionRationaleDialog } from "@/components/PermissionRationaleDialog";
import { __resolveRationale } from "@/hooks/usePermissionRationale";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: vi.fn() } });
});
afterEach(() => {
  delete (navigator as { geolocation?: unknown }).geolocation;
  act(() => __resolveRationale(false));
  cleanup();
  act(() => __resetLangForTests());
});

async function openSheet(button: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/shops"]}><ShopsHomeView /></MemoryRouter>
      <PermissionRationaleDialog />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: button }));
  return (await screen.findByRole("alertdialog")).textContent ?? "";
}

describe("SHO-012: the location explainer opened from Shops talks about shops", () => {
  it("SHO-012: English", async () => {
    const text = await openSheet("Use my location");
    expect(text).toContain("how far away each shop is");
    expect(text).not.toMatch(/Declutter|each item|jobs/);
  });

  it("SHO-012: Spanish", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    const text = await openSheet("Usar mi ubicación");
    expect(text).toContain("qué tan lejos está cada tienda");
    expect(text).not.toMatch(/Declutter|cada cosa/);
  });
});

/**
 * Audit 11-30 #33 (Medium, Jobs): a signed-out visitor who switched to Español on /browse kept the page's title and
 * open-jobs count in English until a reload. DashboardGuest read its words with the module t() and never re-rendered
 * on a language change; it now reads them through useLanguage(), which subscribes. Mounts the real page (desktop web,
 * where the title is the page's own h1), every read answering a fixed list (never prod).
 *
 * Audit 11-30 #71's Spanish half: the signed-out filter sheet's one grey sign-up line was English only. (Its link half
 * is not taken: polish audit 11-27 #5 chose one grey line and no sign-up links in the sheet, the header keeping the one
 * sign-up action; FilterSheetRows.test.tsx.)
 *
 * @mutate src/pages/home/DashboardGuest.tsx | reload. This subscribes.\n  useLanguage();\n | reload. This subscribes.\n
 * @mutate src/components/dashboard/filterSheet/jobFilterSections.tsx | {t("jh.f.guestSaveLine")} | Sign up to save jobs, hours and searches.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/integrations/supabase/client", () => {
  const done = { data: [], count: 0, error: null };
  const chain: Record<string, unknown> = new Proxy({}, {
    get: (_t, k) => (k === "then" ? (r: (v: typeof done) => unknown) => Promise.resolve(done).then(r) : () => chain),
  });
  return { supabase: { from: () => chain, rpc: () => chain, auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, channel: () => chain, removeChannel: () => {} } };
});
const jobs = vi.hoisted(() => [1, 2, 3].map((i) => ({
  id: `j${i}`, title: `SEED Mow lawn ${i}`, description: "x", category: "yard_work", budget: 50 + i,
  urgent_fee: 0, location: "Lafayette, LA", parish: "Lafayette", status: "open", created_at: new Date(Date.now() - i * 60_000).toISOString(),
  date_needed: null, start_time: null, is_flexible_schedule: true, is_group_job: false, helpers_needed: 1, customer_id: `p${i}`,
  expires_at: null, boost_expires_at: null, pricing_mode: "fixed", photos: [],
})));
vi.mock("@/pages/home/fetchGuestJobs", () => ({ fetchGuestJobs: async () => ({ jobs, rowsRead: jobs.length }), useBrowseShellHandoff: () => {} }));
vi.mock("@/pages/home/useGuestSessionCheck", () => ({ useGuestSessionCheck: () => true }));
vi.mock("@/pages/home/useGuestPosterEnrichment", () => ({ useGuestPosterEnrichment: (j: unknown[]) => ({ jobs: j, enrichmentSettled: true }) }));
vi.mock("@/components/BrowseMap", () => ({ BrowseMap: () => null }));
vi.mock("@/components/marketing/PublicLayout", () => ({ default: ({ children }: { children: ReactNode }) => <div data-frame="public">{children}</div> }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));

const { default: DashboardGuest } = await import("@/pages/home/DashboardGuest");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

afterEach(() => { cleanup(); __resetLangForTests(); });

const tick = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("audit 11-30 #33: signed-out /browse follows a language switch without a reload", () => {
  it("the title and the open-jobs count turn Spanish in place", async () => {
    __resetLangForTests();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/browse"]}>
          <Routes><Route path="/browse" element={<DashboardGuest />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await tick(300);
    expect(screen.getByRole("heading", { level: 1, name: "Jobs" })).toBeTruthy();
    expect(screen.getByText("3 open jobs")).toBeTruthy();
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    await tick(50);
    expect(screen.getByRole("heading", { level: 1, name: "Trabajos" })).toBeTruthy();
    expect(screen.getByText("3 trabajos abiertos")).toBeTruthy();
    expect(screen.queryByText("3 open jobs")).toBeNull();
  });
});

describe("audit 11-30 #71 (Spanish half): the signed-out filter sheet's sign-up line", () => {
  it("reads Spanish in Spanish, the same English in English", async () => {
    const { buildJobFilterSections } = await import("@/components/dashboard/filterSheet/jobFilterSections");
    const draw = () => {
      const args = { selectedCategory: "all", setSelectedCategory: () => {}, sortBy: "newest", setSortBy: () => {}, expiresWithin: "any", setExpiresWithin: () => {},
        boostedOnly: false, setBoostedOnly: () => {}, urgentOnly: false, setUrgentOnly: () => {}, signupHref: "/signup?redirect=/browse" } as unknown as Parameters<typeof buildJobFilterSections>[0];
      const showOnly = buildJobFilterSections(args).find((s) => s.key === "show-only")!;
      render(<MemoryRouter>{showOnly.content}</MemoryRouter>);
      return document.querySelector("[data-filter-guest-signup-line]")!.textContent;
    };
    __resetLangForTests();
    expect(draw()).toBe("Sign up to save jobs, hours and searches.");
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    expect(draw()).toBe("Regístrese para guardar trabajos, horarios y búsquedas.");
  });
});

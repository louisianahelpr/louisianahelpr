/**
 * F019 (owner UI audit 2026-11-09, /browse at 1440 with no jobs: "Empty jobs page has a back arrow on a top-level page and
 * no link to Declutter, so a guest who finds no jobs hits a dead end"): guest /browse draws no back arrow (it is a
 * top-level page), and its no-jobs state offers "Browse used items for sale (Declutter)". The HTML shell and the skeleton
 * draw the same header (no arrow) and the same empty state, so nothing moves at the handoff (browseShellEmptyState,
 * listArrivesInOneWave).
 *
 * Owner 11-21 REVERSED the arrow half: "needs a back button to the left of browse jobs" and "just name it jobs". The
 * page now draws the shared arrow left of its title "Jobs", named "Go to Home", always to "/"
 * (src/test/browseJobsBackAndTitle1121.test.tsx); the skeleton holds the arrow's box, inert, so nothing moves.
 *
 * Owner 12-21 (quiet list) replaced both halves: the page is the first tab of "Jobs | Declutter", so no arrow (the logo
 * goes home), and an empty list says one thing. Owner 12-30 (GRO-09): on this wide site "Post a job" stands first, "Get job alerts" second. Declutter is the tab beside it on a phone
 * and the site bar's link on desktop.
 *
 * Polish 12-2: a Spanish guest with no jobs read "Nothing today, neighbor." and its body in English, and offline read
 * "You're offline." / "Try again" in English, beside an error state that was already Spanish. Both are Spanish now.
 *
 * @mutate src/pages/home/DashboardGuest.tsx |       hideBack\n |       backLabel={tr("nav.goHome")}\n
 * @mutate src/pages/home/DashboardGuest.tsx | : wordInLang("pub.guest.emptyTitle", "No open jobs right now.") | : "No open jobs right now."
 * @mutate src/pages/home/DashboardGuest.tsx |             title={wordInLang("pub.guest.offlineTitle", "You're offline.")} |             title="You're offline."
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |       <GuestAlertsButton onNotify={onNotify} quiet /> |       <GuestAlertsButton onNotify={onNotify} quiet /><Button type="button">Browse used items for sale (Declutter)</Button>
 * @mutate src/components/GuestBrowseSkeleton.tsx | <PageHeader title={t("nav.jobs")} hideBack width="public" topInsetHandled /> | <PageHeader title={t("nav.jobs")} hideBack reserveBackSlot width="public" topInsetHandled />
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/integrations/supabase/client", () => {
  const done = { data: [], count: 0, error: null };
  const chain: Record<string, unknown> = new Proxy({}, {
    get: (_t, k) => (k === "then" ? (r: (v: typeof done) => unknown) => Promise.resolve(done).then(r) : () => chain),
  });
  return { supabase: { from: () => chain, rpc: () => chain, auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, channel: () => chain, removeChannel: () => {} } };
});
const net = vi.hoisted(() => ({ offline: false }));
// Offline: the read never answers (TanStack pauses it), so the page is in its offline-empty phase.
vi.mock("./fetchGuestJobs", () => ({ fetchGuestJobs: () => (net.offline ? new Promise(() => {}) : Promise.resolve([])), useBrowseShellHandoff: () => {} }));
vi.mock("@/lib/useOnlineStatus", () => ({ useOnlineStatus: () => ({ online: !net.offline }) }));
vi.mock("./useGuestSessionCheck", () => ({ useGuestSessionCheck: () => true }));
vi.mock("./useGuestPosterEnrichment", () => ({ useGuestPosterEnrichment: (jobs: unknown[]) => ({ jobs, enrichmentSettled: true }) }));
vi.mock("@/components/BrowseMap", () => ({ BrowseMap: () => null }));
// Q2836 (owner 11-29, "One look for both"): the PublicHeaderPage branch tested here is the wide desktop browser's;
// phone web wears the app's guest screen (src/test/oneLookPhoneAndApp1129.test.tsx).
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));

import DashboardGuest from "./DashboardGuest";
import GuestBrowseSkeleton from "@/components/GuestBrowseSkeleton";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/browse"]}>
        <Routes>
          <Route path="/browse" element={<DashboardGuest />} />
          <Route path="/declutter" element={<p>DECLUTTER</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("F019 + owner 12-21: guest /browse is a top-level page with one plain empty state", () => {
  it("no arrow left of the title; an empty list says one thing, with Post a job first and Get job alerts second", async () => {
    mount();
    const alerts = await screen.findByRole("button", { name: "Get job alerts" });
    expect(screen.getByText("No open jobs right now.")).toBeTruthy();
    expect(screen.getByText("New jobs show up here as people post them.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Go (back|to Home)$/ })).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Jobs" })).toBeTruthy();
    const empty = alerts.closest("main") ?? document.body;
    expect(empty.textContent).not.toMatch(/Browse used items for sale|Need a hand yourself|That.s every open job/);
    expect(document.querySelectorAll("[data-guest-alerts]")).toHaveLength(1);
    const post = document.querySelector("[data-guest-post]")!;
    expect(post.textContent).toBe("Post a job");
    expect(post.getAttribute("href")).toBe("/post-job");
    expect(post.compareDocumentPosition(alerts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelectorAll("[data-empty-state] .btn-grad-primary")).toHaveLength(1);
  });

  it("the loading skeleton draws the same header: 'Jobs' with no arrow and no box held for one", () => {
    const html = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><MemoryRouter><GuestBrowseSkeleton /></MemoryRouter></QueryClientProvider>);
    expect(html).toContain(">Jobs</h1>");
    expect(html).not.toContain('<span class="w-11 h-11 -ml-2 block">');
    expect(html.match(/aria-label=/g) ?? []).toHaveLength(0);
    expect(html).not.toContain("data-guest-intro");
    expect(html.match(/data-feed-row-skeleton=""/g)!.length).toBeGreaterThan(2);
  });
});

describe("Polish 12-2: guest /browse's no-jobs and offline states in Spanish", () => {
  afterEach(() => {
    net.offline = false;
    __resetLangForTests();
  });

  it("no jobs: the Spanish title and body, no 'Nothing today'", async () => {
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    mount();
    expect(await screen.findByText("No hay trabajos abiertos ahora.")).toBeTruthy();
    expect(screen.getByText(/^Los trabajos nuevos aparecen aquí a medida que se publican\.$/)).toBeTruthy(); // FTU-0152
    expect(document.querySelector("[data-guest-post]")!.textContent).toBe("Publicar un trabajo");
    expect(document.body.textContent).not.toMatch(/Nothing today|Check back soon/);
  });

  it("offline with nothing loaded: Spanish title, body and button", async () => {
    net.offline = true;
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    mount();
    expect(await screen.findByText("No tiene conexión.")).toBeTruthy();
    expect(screen.getByText("Los trabajos disponibles se cargarán aquí en cuanto vuelva a tener conexión.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Intentar de nuevo" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/You're offline|Try again/);
  });

  it("English is unchanged", async () => {
    net.offline = true;
    mount();
    expect(await screen.findByText("You're offline.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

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
 * The Declutter half (no jobs -> "Browse used items for sale (Declutter)") is unchanged.
 *
 * Polish 12-2: a Spanish guest with no jobs read "Nothing today, neighbor." and its body in English, and offline read
 * "You're offline." / "Try again" in English, beside an error state that was already Spanish. Both are Spanish now.
 *
 * @mutate src/pages/home/DashboardGuest.tsx |       backLabel={tr("nav.goHome")}\n |       hideBack\n
 * @mutate src/pages/home/DashboardGuest.tsx | : wordInLang("pub.guest.emptyTitle", "Nothing today, neighbor.") | : "Nothing today, neighbor."
 * @mutate src/pages/home/DashboardGuest.tsx |             title={wordInLang("pub.guest.offlineTitle", "You're offline.")} |             title="You're offline."
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |       <Button type="button" variant="link" size="sm" className="text-muted-foreground" onClick={onDeclutter}> |       <Button type="button" variant="link" size="sm" className="text-muted-foreground" onClick={onHire}>
 * @mutate src/components/GuestBrowseSkeleton.tsx | <PageHeader title={t("nav.jobs")} hideBack reserveBackSlot width="public" topInsetHandled /> | <PageHeader title={t("nav.jobs")} hideBack width="public" topInsetHandled />
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { fireEvent, render, screen } from "@testing-library/react";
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

describe("F019 + owner 11-21: guest /browse, a way Home left of 'Jobs', and a way on to Declutter", () => {
  it("the Go to Home arrow; with no jobs it offers Browse used items for sale (Declutter), which opens Declutter", async () => {
    mount();
    const declutter = await screen.findByRole("button", { name: "Browse used items for sale (Declutter)" });
    expect(screen.queryByRole("button", { name: "Go back" })).toBeNull();
    expect(screen.getByRole("button", { name: "Go to Home" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Jobs" })).toBeTruthy();
    fireEvent.click(declutter);
    expect(screen.getByText("DECLUTTER")).toBeTruthy();
  });

  it("the loading skeleton draws the same header: 'Jobs' after the arrow's held box (inert, no button)", () => {
    const html = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><MemoryRouter><GuestBrowseSkeleton /></MemoryRouter></QueryClientProvider>);
    expect(html).toContain(">Jobs</h1>");
    expect(html).toMatch(/<div class="shrink-0" aria-hidden="true"><span class="w-11 h-11 -ml-2 block"><\/span><\/div>/);
    // First launch 12-03: no labelled chip group any more. The desktop page has no Jobs | Declutter switch (polish
    // 11-27 #7), so its frame holds the intro line (real text) and the count row (invisible), the page's own rows.
    expect(html.match(/aria-label=/g) ?? []).toHaveLength(0);
    expect(html).toMatch(/<p data-guest-intro="" class="mb-3 text-ds-15 text-muted-foreground"><span class="font-semibold text-foreground">Hire help, find work, or buy and sell in Louisiana\.<\/span> Neighbors post these jobs\. Each price is what the job pays, through Helpr\.<\/p><div class="mb-3 invisible flex min-h-11 items-center" aria-hidden="true" data-skeleton-count-row=""><\/div>/);
    expect(html.length).toBeGreaterThan(500);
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
    expect(await screen.findByText("Nada por hoy, vecino.")).toBeTruthy();
    expect(screen.getByText(/^Los trabajos aparecen aquí en cuanto los vecinos los publican\.$/)).toBeTruthy(); // FTU-0152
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

/**
 * Audit 12-1 #77: React Router matches /25Days (capital D) and /25days/ (a trailing slash) to the /25days route, but
 * SponsorPage checked pathname === "/25days" exactly, so those drew the BRAND page ('You're invited!', the sign-up
 * form) instead of the entrant page. It now compares the path in lower case with trailing slashes dropped.
 * Rendered here at each address with the sponsor state read mocked (switch on), not read from the source text.
 * Known follow-ups (boot path, left alone so the boot chunk gains nothing): src/boot/pathPageRoute.ts and
 * src/components/ScrollToTop.tsx still compare "/25days" exactly (the brand-page preload and scroll), and the server's
 * 404 for /25Days (a vercel.json redirect) is the static-seo lane's file.
 *
 * @mutate src/pages/sponsor/SponsorPage.tsx |   const is25days = pathname.toLowerCase().replace(/\/+$/, "") === "/25days"; |   const is25days = pathname.toLowerCase() === "/25days";
 * @mutate src/pages/sponsor/SponsorPage.tsx |   const is25days = pathname.toLowerCase().replace(/\/+$/, "") === "/25days"; |   const is25days = pathname === "/25days";
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { sponsorPage as C } from "@/content/sponsorPage";
import type { SponsorBackend } from "@/lib/sponsor/api";

vi.mock("@/lib/sponsor/api", async (orig) => {
  const real = await orig<typeof import("@/lib/sponsor/api")>();
  const backend: SponsorBackend = {
    publicState: async () => ({
      on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false,
    }),
    logVisit: async () => undefined,
    submit: async () => { throw new Error("no submit in this test"); },
    logoUrl: () => "",
    founderPhotoUrl: () => "",
    entryUrl: async () => null,
  };
  return { ...real, sponsorBackend: async () => backend };
});

import SponsorPage from "@/pages/sponsor/SponsorPage";

function at(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/25days" element={<SponsorPage />} />
          <Route path="/sponsor" element={<SponsorPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

freezeSponsorSeason();

describe("#77: /25Days and /25days/ draw the entrant page", () => {
  it.each(["/25days", "/25Days", "/25DAYS", "/25days/", "/25Days/"])("%s: the entrant hero, no sign-up form", async (path) => {
    const { container } = at(path);
    await waitFor(() => expect(screen.getByText(C.entrant.headlineLead)).toBeTruthy());
    expect(screen.queryByText(C.hero.headlineLead)).toBeNull();
    expect(container.querySelector("form")).toBeNull();
  });

  it("/sponsor still draws the brand page with its sign-up form (the check is not vacuous)", async () => {
    const { container } = at("/sponsor");
    await waitFor(() => expect(screen.getByText(C.hero.headlineLead)).toBeTruthy());
    expect(screen.queryByText(C.entrant.headlineLead)).toBeNull();
    await waitFor(() => expect(container.querySelectorAll("form").length).toBeGreaterThan(0));
  });
});

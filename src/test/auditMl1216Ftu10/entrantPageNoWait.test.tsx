/**
 * FTU-1479 (first-time user audit 12-3): /25days drew only a spinner until the sponsor on/off read answered, though its
 * hero and lineup come from the bundled content. It now draws them at once (a pending read counts as on); /sponsor
 * keeps its sign-up form behind the read, and an answer of off still swaps /25days for the ended state.
 * @mutate src/pages/sponsor/SponsorPage.tsx | if (is25days && (!backend \|\| stateQ.isPending)) { | if (false) {
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { sponsorPage as C } from "@/content/sponsorPage";
import type { SponsorBackend } from "@/lib/sponsor/api";

const answer = vi.hoisted(() => ({ on: true as boolean, hang: true as boolean }));

vi.mock("@/lib/sponsor/api", async (orig) => {
  const real = await orig<typeof import("@/lib/sponsor/api")>();
  const backend: SponsorBackend = {
    publicState: () =>
      answer.hang
        ? new Promise(() => {})
        : Promise.resolve({ on: answer.on, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false }),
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

describe("FTU-1479: /25days draws its words before the on/off read answers", () => {
  it("while the read is out, the entrant hero and lineup are on screen with no spinner", () => {
    answer.hang = true;
    const { container } = at("/25days");
    expect(screen.getByText(C.entrant.headlineLead)).toBeTruthy();
    expect(container.querySelector("#lineup")).not.toBeNull();
    expect(container.querySelector(".lh25-spinner")).toBeNull();
  });

  it("/sponsor still waits for the read (its form depends on it)", () => {
    answer.hang = true;
    const { container } = at("/sponsor");
    expect(container.querySelector("form")).toBeNull();
    expect(screen.queryByText(C.hero.headlineLead)).toBeNull();
  });

  it("an answer of off swaps /25days for the ended state", async () => {
    answer.hang = false;
    answer.on = false;
    at("/25days");
    await waitFor(() => expect(screen.getByTestId("sponsor-ended")).toBeTruthy());
    expect(screen.queryByText(C.entrant.headlineLead)).toBeNull();
  });
});

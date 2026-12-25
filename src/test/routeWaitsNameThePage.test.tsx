/**
 * EVERY WAIT NAMES ITS PAGE (weekly ui-sweep #4733, run 51325835834: 0 h1 while loading).
 *
 *   - /book/<id> held on handle_for_user, and /sponsor held on its public state, had no h1 at all;
 *   - /profile?tab=instant_book held on the switch read drew an empty main: no title, no Back, no bones.
 * /explore's own wait is held by src/test/fixQueue1203/q5-150.test.tsx, the /sponsor error by sponsorErrorHomeLink1124.
 *
 * @mutate src/components/profile/PublicProfileForward.tsx |  wait={<RouteSuspenseFallback heading={w("pub.bookTitle", "Book a Helpr")} />} |
 * @mutate src/pages/sponsor/SponsorPage.tsx | <h1 className="lh25-h1"><span className="lh25-h1-main">{C.hero.headline}</span></h1>\n          </div>\n        </header>\n        <div className="lh25-loading" | <div className="lh25-h1"><span className="lh25-h1-main">{C.hero.headline}</span></div>\n          </div>\n        </header>\n        <div className="lh25-loading"
 * @mutate src/pages/sponsor/SponsorPage.tsx | data-sponsor-skeleton=""> | data-sponsor-skeleton="" aria-hidden="true">
 * @mutate src/pages/profile/ProfileTabPanels.tsx |       {tab === "instant_book" && !instantBookOn && !instantBookSettled && <TabFallback tab={tab} onBack={onBackFromTab} />} |
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import type { ComponentProps, ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const sw = vi.hoisted(() => ({ on: false, settled: false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => sw.on, useFeatureStatus: () => ({ on: sw.on, settled: sw.settled, lastAnswer: null, failed: false, tryAgain: () => {} }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => new Promise(() => {}), from: () => new Promise(() => {}) } }));
vi.mock("@/lib/sponsor/api", async (orig) => {
  const real = await orig<typeof import("@/lib/sponsor/api")>();
  return { ...real, sponsorBackend: () => Promise.resolve({ publicState: () => new Promise(() => {}) }) };
});

import { BookHelprRoute } from "@/components/profile/PublicProfileForward";
import SponsorPage from "@/pages/sponsor/SponsorPage";
import { ProfileTabPanels } from "@/pages/profile/ProfileTabPanels";

const wrap = (path: string, route: string, el: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={el} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );

afterEach(() => { cleanup(); sw.on = false; sw.settled = false; });

freezeSponsorSeason();

describe("a page that is still waiting says which page it is", () => {
  it("/book/<id> while the handle read is out", () => {
    wrap("/book/3f2a1b0c-1111-4222-8333-444455556666", "/book/:userId", <BookHelprRoute><p>old page</p></BookHelprRoute>);
    // getByRole reads the accessibility tree, so an aria-hidden heading would not count.
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Book a Helpr");
    expect(screen.queryByText("old page")).toBeNull();
  });

  it("/sponsor while its public state is out", async () => {
    wrap("/sponsor", "/sponsor", <SponsorPage />);
    expect(await screen.findByText("Loading…")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("the Instant book tab while the switch is out: its title and a Back that works; nothing once the switch says off", () => {
    const back = vi.fn();
    const props = { tab: "instant_book", onBackFromTab: back } as unknown as ComponentProps<typeof ProfileTabPanels>;
    wrap("/profile", "/profile", <ProfileTabPanels {...props} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(back).toHaveBeenCalledTimes(1);
    cleanup();
    sw.settled = true;
    const off = wrap("/profile", "/profile", <ProfileTabPanels {...props} />);
    expect(off.container.textContent).toBe("");
  });
});

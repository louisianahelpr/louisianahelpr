/**
 * DEC-218 (fix queue Q4-02, review): checkout's sticky Pay bar also pins itself on plain /declutter?tab=buying (no
 * ?checkout=), so the route rule alone left the floating "Online for deliveries" chip over it. The bar marks the page
 * while pinned (src/lib/ownBottomBar.ts) and the dock chip hides whenever that mark is set.
 * @mutate src/components/declutter/DeliveryOnlinePill.tsx |   if (placement === "dock" && (isWebDesktop \|\| onDeliverTab \|\| ownBottomBar \|\| dockPillHiddenOn(pathname, search))) return null; |   if (placement === "dock" && (isWebDesktop \|\| onDeliverTab \|\| dockPillHiddenOn(pathname, search))) return null;
 * @mutate src/lib/ownBottomBar.ts | const read = () => pinned > 0; | const read = () => false;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u-pill" }, profile: null, isLoading: false }) }));
vi.mock("@/hooks/usePageReadsSettled", () => ({ useChromeReadsMayStart: () => true }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/lib/helprTasks/onlineHandoff", () => ({ takeOnlineFromBadge: async () => null }));
vi.mock("@/lib/helprTasks/online", () => ({
  fetchOnlineStatus: async () => ({ online_until: new Date(Date.now() + 3_600_000).toISOString(), radius_miles: 10 }),
  isOnline: (s: { online_until?: string } | null | undefined) => !!s?.online_until && new Date(s.online_until).getTime() > Date.now(),
}));

import { DeliveryOnlinePill } from "@/components/declutter/DeliveryOnlinePill";
import { useOwnBottomBar } from "@/lib/ownBottomBar";

let setPinned: (v: boolean) => void = () => {};
function PayBar() {
  const [pinned, set] = useState(false);
  setPinned = set;
  useOwnBottomBar(pinned);
  return null;
}

function show(entry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <PayBar />
        <DeliveryOnlinePill placement="dock" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("Q4-02 DEC-218: the Online chip stays off a pinned Pay bar on any URL", () => {
  it("a sticky Pay bar on ?tab=buying with no checkout param hides the dock chip, and it comes back after", async () => {
    show("/declutter?tab=buying");
    // Online, no pinned bar: the chip shows on Buying.
    expect(await screen.findByRole("link", { name: /Online for deliveries/ })).toBeInTheDocument();
    act(() => setPinned(true));
    expect(document.documentElement.dataset.ownBottomBar).toBe("");
    expect(screen.queryByRole("link", { name: /Online for deliveries/ })).toBeNull();
    act(() => setPinned(false));
    expect(document.documentElement.dataset.ownBottomBar).toBeUndefined();
    expect(screen.getByRole("link", { name: /Online for deliveries/ })).toBeInTheDocument();
  });
});

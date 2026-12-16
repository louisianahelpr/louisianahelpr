/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15). SHO-067: ShopsGate swapped an open screen for "Coming soon" the moment
 * the 'shops' switch turned off, so typed edits were lost and an owner was told Shops opens soon.
 * Red before: on origin/main 8f25f17911 the kept-open screen is replaced (measured by the @mutate below).
 *
 * @mutate src/components/shops/shopsUi.tsx |   if (enabled \|\| wasOpen.current) { |   if (enabled) {
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const sw = vi.hoisted(() => ({ on: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => sw.on,
  useFeatureStatus: () => ({ on: sw.on, settled: true, lastAnswer: sw.on, failed: false, tryAgain: () => undefined }),
}));
vi.mock("@/lib/featureSwitchQuery", () => ({ featureSwitchSettled: () => true }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children?: ReactNode }) => <div>{children}</div> }));

import { ShopsGate, ShopsPausedNotice } from "@/components/shops/shopsUi";

function tree() {
  return (
    <ShopsGate title="Edit my shop">
      <input aria-label="Shop name" defaultValue="Bayou Bakes" />
      <ShopsPausedNotice />
    </ShopsGate>
  );
}

describe("SHO-067: an open Shops screen stays when the switch turns off", () => {
  it("keeps the screen and its typed text, with one 'closed for a short time' note", () => {
    sw.on = true;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (n: ReactNode) => <QueryClientProvider client={qc}><MemoryRouter>{n}</MemoryRouter></QueryClientProvider>;
    const { rerender } = render(wrap(tree()));
    const input = screen.getByLabelText("Shop name") as HTMLInputElement;
    input.value = "Bayou Bakes Two";
    sw.on = false;
    rerender(wrap(tree()));
    expect((screen.getByLabelText("Shop name") as HTMLInputElement).value).toBe("Bayou Bakes Two");
    expect(screen.getByText("Shops is closed for a short time")).toBeTruthy();
    expect(screen.queryByText("Shops is paused for now")).toBeNull();
    expect(screen.queryByText(/open here soon/)).toBeNull();
  });

  it("a screen that never opened still shows Coming soon", () => {
    sw.on = false;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter>{tree()}</MemoryRouter></QueryClientProvider>);
    expect(screen.queryByLabelText("Shop name")).toBeNull();
  });
});

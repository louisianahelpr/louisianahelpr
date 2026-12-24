/**
 * #4733 (error-state sweep): /rentals said "Coming soon" when the 'rentals' switch read FAILED, a claim we can't make
 * without the answer, with no way to try again. Same defect and same rule as SHO-006 in Shops.
 *
 * @mutate src/components/rentals/rentalsUi.tsx |   if (failed) {\n    return <HomesCheckFailed |   if (false) {\n    return <HomesCheckFailed
 * @mutate src/components/rentals/rentalsUi.tsx | onRetry={tryAgain} | onRetry={() => {}}
 * @mutate src/components/rentals/rentalsUi.tsx |   if (!sectionRoot) return <AppPage title={title} backTo={backTo}>{body}</AppPage>; |   if (!sectionRoot) return <AppPage title="Homes" backTo="/">{body}</AppPage>;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/lib/declutter/bootPrefetch", () => ({ takeFirstScreenSwitches: async () => null }));
vi.mock("@/lib/profileBootTake", () => ({ takeProfileSwitches: async () => null, takeProfileSectionsOpen: async () => null }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "9a0b9a0c-0000-4000-8000-000000000001" }, isReady: true }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, backTo, children }: { title: string; backTo?: string; children?: ReactNode }) => <div><h1 data-back={backTo}>{title}</h1>{children}</div>,
}));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ title, children }: { title: string; children?: ReactNode }) => <div data-testid="section"><h1>{title}</h1>{children}</div>,
}));

import { RentalsGate } from "@/components/rentals/rentalsUi";

const FAIL = { data: null, error: { message: "canceling statement due to statement timeout", code: "57014" } };
const FAILED = "We couldn't check Homes right now";
const show = (ui: ReactNode) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );

beforeEach(() => rpc.mockReset());

describe("#4733: a failed 'rentals' switch read offers Try again, never 'Coming soon'", () => {
  it("the section root says we couldn't check, and Try again opens Homes", async () => {
    rpc.mockResolvedValueOnce(FAIL).mockResolvedValueOnce(FAIL).mockResolvedValue({ data: { rentals: true }, error: null });
    show(<RentalsGate sectionRoot skeleton={<p>LOADING</p>}><p>HOMES</p></RentalsGate>);
    expect(await screen.findByText(FAILED)).toBeTruthy();
    expect(screen.getByTestId("section")).toBeTruthy();
    expect(screen.queryByText("Coming soon")).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("HOMES")).toBeTruthy();
  });

  it("a sub-screen keeps its own title and back link", async () => {
    rpc.mockResolvedValue(FAIL);
    show(<RentalsGate title="Repairs" backTo="/rentals/mine" skeleton={<p>LOADING</p>}><p>HOMES</p></RentalsGate>);
    expect(await screen.findByText(FAILED)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Repairs" }).getAttribute("data-back")).toBe("/rentals/mine");
    expect(screen.queryByText("HOMES")).toBeNull();
  });

  it("an answered 'off' still says Coming soon", async () => {
    rpc.mockResolvedValue({ data: { rentals: false }, error: null });
    show(<RentalsGate sectionRoot skeleton={<p>LOADING</p>}><p>HOMES</p></RentalsGate>);
    expect(await screen.findByText("Coming soon")).toBeTruthy();
    expect(screen.queryByText(FAILED)).toBeNull();
  });
});

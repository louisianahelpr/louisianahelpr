/**
 * BDQ-03: a server that does not answer is not a "no".
 *
 * Seen on the live site with every call answered 503 (2026-12-27): a signed-in member who opened Declutter read "Page not
 * found", one already browsing was thrown there when a single switch read failed, and Home said "Nothing scheduled yet"
 * and "Declutter is opening soon".
 *
 * @mutate src/components/declutter/declutterUi.tsx |   if (enabled \|\| missed === "was-on") return <>{children}</>; |   if (enabled) return <>{children}</>;
 * @mutate src/components/declutter/declutterUi.tsx |   if (missed) return <Suspense |   if (false) return <Suspense
 * @mutate src/components/mobileNav/useSectionTabs.ts | declutter: declutter \|\| missed("declutter") !== null \|\| | declutter: declutter \|\|
 * @mutate src/pages/home/homeDashboard/useHomeSummary.ts | shopOrders.isError \|\| !!declutterFailed; | shopOrders.isError;
 * @mutate src/pages/home/HomeDashboard.tsx | summary.upcoming.length === 0 && summary.upcomingPending ? | false ?
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useOpenToEveryoneAnswer: () => new Set(["declutter"]), useSectionsOpen: () => ({ open: new Set(["declutter"]), settled: true }) }));
vi.mock("@/components/declutter/DeclutterGuest", () => ({ DeclutterGuestGate: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/pages/info/NotFound", () => ({ default: () => <p>Page not found</p> }));
// The section frame reads the member's badges and profile; what is said inside it is what is checked here.
vi.mock("@/components/sections/SectionScreen", () => ({ SectionScreen: ({ title, children }: { title: string; children: ReactNode }) => <section aria-label={title}>{children}</section> }));

import { DeclutterGate } from "@/components/declutter/declutterUi";
import { useSectionTabs } from "@/components/mobileNav/useSectionTabs";

const DOWN = { data: null, error: { message: "upstream connect error", code: "", details: "", hint: "" }, status: 503 };
const answer = (on: boolean) => ({ data: { declutter: on }, error: null });
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}><MemoryRouter initialEntries={["/declutter"]}>{children}</MemoryRouter></QueryClientProvider>
);
const gate = () => render(<DeclutterGate skeleton={<p>skeleton</p>}><p>the listings</p></DeclutterGate>, { wrapper });
/** One more read, and the time React Query takes to tell the screen about it. */
const askAgain = () => act(async () => {
  await client.refetchQueries({ queryKey: featureSwitchBatchKey("u1") }).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 50));
});

beforeEach(() => {
  rpc.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe("Declutter while the server does not answer", () => {
  it("says the server can't be reached, never Page not found, and opens when it answers", async () => {
    rpc.mockResolvedValue(DOWN);
    gate();
    expect(await screen.findByText("We can’t reach the server")).toBeTruthy();
    expect(screen.queryByText("Page not found")).toBeNull();
    rpc.mockResolvedValue(answer(true));
    act(() => screen.getByRole("button", { name: "Try again" }).click());
    expect(await screen.findByText("the listings")).toBeTruthy();
  });

  it("a member already on the page keeps it when one read fails", async () => {
    rpc.mockResolvedValue(answer(true));
    gate();
    expect(await screen.findByText("the listings")).toBeTruthy();
    rpc.mockResolvedValue(DOWN);
    await askAgain();
    expect(client.getQueryState(featureSwitchBatchKey("u1"))?.status).toBe("error");
    expect(screen.getByText("the listings")).toBeTruthy();
  });

  it("a real no is still the 404, also when the next read fails", async () => {
    rpc.mockResolvedValue(answer(false));
    gate();
    expect(await screen.findByText("Page not found")).toBeTruthy();
    rpc.mockResolvedValue(DOWN);
    await askAgain();
    expect(screen.getByText("Page not found")).toBeTruthy();
  });

  it("the tabs never call Declutter closed because the server did not answer; Shops stays closed", async () => {
    rpc.mockResolvedValue(DOWN);
    const { result } = renderHook(() => useSectionTabs(), { wrapper });
    const tab = (path: string) => result.current.find((x) => x.path === path);
    expect(tab("/declutter")?.asked).toBe(false);
    await waitFor(() => expect(tab("/declutter")?.on).toBe(true));
    expect(tab("/shops")?.on).toBe(false);
  });
});

describe("Home while the server does not answer", () => {
  const home = readFileSync(resolve(__dirname, "../pages/home/HomeDashboard.tsx"), "utf8");
  const summary = readFileSync(resolve(__dirname, "../pages/home/homeDashboard/useHomeSummary.ts"), "utf8");
  it("draws bones while Coming up's reads are out, and the couldn't-load card when the switch read failed", () => {
    expect(home.indexOf("summary.upcoming.length === 0 && summary.upcomingPending ?")).toBeGreaterThan(0);
    expect(home.indexOf("summary.upcoming.length === 0 && summary.upcomingPending ?")).toBeLessThan(home.indexOf('data-testid="coming-up-empty"'));
    expect(summary).toMatch(/upcomingFailed = .*\|\| !!declutterFailed;/);
  });
  it("names a section in 'opening soon' only when its switch has answered", () => {
    expect(home).toMatch(/soonLine = openingSoonLine\(visible\.filter\(.*\?\.asked !== false\)/);
  });
});

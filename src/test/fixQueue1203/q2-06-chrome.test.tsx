/**
 * Fix queue 12-03, packet Q2-06, SHO-046: the app bar's own buttons navigate in code, so no link guard sees them. While
 * a form has unsaved edits each one asks first and stays put: the Inbox, Help, the desktop photo menu, Create.
 *
 * @mutate src/components/inbox/InboxButton.tsx |     if (!leaveIsGuarded(to)) navigate(to); | navigate(to);
 * @mutate src/components/help/HelpEntry.tsx |     if (!leaveIsGuarded(SUPPORT_PATH)) navigate(SUPPORT_PATH); | navigate(SUPPORT_PATH);
 * @mutate src/components/help/HelpEntry.tsx |           else goSupport(); |           else navigate(SUPPORT_PATH);
 * @mutate src/components/create/CreateSheet.tsx |     if (!leaveIsGuarded(path)) navigate(path); |     navigate(path);
 * @mutate src/components/DesktopTopNav.tsx |     if (!leaveIsGuarded(to)) navigate(to); |     navigate(to);
 * @mutate src/lib/leaveGuardRegistry.ts | \|\| to === window.location.pathname + window.location.search + window.location.hash) return false; | ) return false;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/integrations/supabase/client", async () => (await import("../helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { avatar_url: null, full_name: "Test Person" }, isLoading: false, isAdmin: false }) }));
vi.mock("@/components/declutter/DeliveryOnlinePill", () => ({ DeliveryOnlinePill: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/lib/haptics", () => ({ hapticLight: () => {}, hapticMedium: () => {} }));
const chunk = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/loadModule", async (orig) => {
  const real = await orig<typeof import("@/lib/loadModule")>();
  return { ...real, loadModule: ((f: () => Promise<unknown>) => (chunk.fail ? Promise.reject(new Error("no chunk")) : real.loadModule(f))) as typeof real.loadModule };
});

import DesktopTopNav from "@/components/DesktopTopNav";
import { CreateSheet } from "@/components/create/CreateSheet";
import { leaveIsGuarded, setLeaveGuard } from "@/lib/leaveGuardRegistry";

const Where = () => { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; };
const mount = (el: ReactNode) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={["/shops/mine"]}>{el}<Where /></MemoryRouter>
  </QueryClientProvider>,
);
const where = () => screen.getByTestId("where").textContent;

const ask = vi.fn();
let undo: (() => void) | null = null;
const guard = () => { undo = setLeaveGuard(ask); };
beforeEach(() => { ask.mockReset(); chunk.fail = false; });
afterEach(() => { undo?.(); undo = null; cleanup(); });

const WAYS: [string, string, () => Promise<void>][] = [
  ["the Inbox", "/messages", async () => { fireEvent.click(screen.getByTestId("top-bar-inbox")); }],
  ["Help, Contact support", "/support?topic=message", async () => {
    fireEvent.click(screen.getByTestId("help-entry"));
    fireEvent.click(await screen.findByRole("button", { name: "Contact support" }));
  }],
  ...([["You", "/profile"], ["Settings", "/profile?tab=settings"], ["Holiday gift guides", "/gift-guides"]] as const).map(
    ([name, to]): [string, string, () => Promise<void>] => [`the photo menu's ${name}`, to, async () => {
      await act(async () => { fireEvent.keyDown(screen.getByTestId("desktop-top-profile"), { key: "Enter" }); });
      await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name })); });
    }],
  ),
];

describe("SHO-046: the app bar's buttons ask a form with unsaved edits first", () => {
  it.each(WAYS)("SHO-046 %s stays put and asks", async (_n, to, tap) => {
    guard();
    mount(<DesktopTopNav />);
    await tap();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(to);
    expect(where()).toBe("/shops/mine");
  });

  it.each(WAYS)("SHO-046 %s goes when nothing is unsaved", async (_n, to, tap) => {
    mount(<DesktopTopNav />);
    await tap();
    expect(where()).toBe(to);
  });

  it("SHO-046 Help whose panel can't load asks too", async () => {
    guard();
    chunk.fail = true;
    mount(<DesktopTopNav />);
    fireEvent.click(screen.getByTestId("help-entry"));
    await waitFor(() => expect(ask).toHaveBeenCalledWith("/support?topic=message"));
    expect(where()).toBe("/shops/mine");
  });

  it("SHO-046 the Create sheet closes, stays put and asks", () => {
    guard();
    const onOpenChange = vi.fn();
    mount(<CreateSheet open onOpenChange={onOpenChange} />);
    fireEvent.click(document.querySelector('[data-create-action="jobs:0"]') as HTMLElement);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(ask).toHaveBeenCalledWith("/post-job");
    expect(where()).toBe("/shops/mine");
  });

  it("SHO-046 a button to the page already open is not a way out", () => {
    guard();
    expect(leaveIsGuarded(window.location.pathname + window.location.search + window.location.hash)).toBe(false);
    expect(ask).not.toHaveBeenCalled();
    expect(leaveIsGuarded("/elsewhere")).toBe(true);
  });
});

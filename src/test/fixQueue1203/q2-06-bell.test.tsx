/**
 * Fix queue 12-03, packet Q2-06, SHO-046: a notification tapped while a form has unsaved edits (useLeaveGuard) asks
 * first. The bell navigates in code, so no link guard sees it: it asks leaveIsGuarded and closes its panel.
 *
 * @mutate src/components/NotificationPanel.tsx |     if (leaveIsGuarded(to)) return false; |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { __resetNotificationFeedLoad } from "@/components/notificationPanel/notificationFeed";
import { __resetNotificationStore } from "@/components/notificationPanel/notificationStore";
import { setLeaveGuard } from "@/lib/leaveGuardRegistry";

const state = vi.hoisted(() => ({
  fail: false,
  rows: [
    { id: "n1", user_id: "u1", type: "info", title: "Hello", message: "row", read: false, link: "/messages", created_at: new Date().toISOString() },
  ] as Array<Record<string, unknown>>,
  onRefresh: null as null | (() => Promise<void>),
}));

// Any chain of query-builder calls ends in a thenable resolving to the current
// scenario: rows, or an error.
const chain = (): unknown =>
  new Proxy(function () {}, {
    get: (_t, prop) => {
      if (prop === "then") {
        const result = state.fail
          ? { data: null, error: { message: "boom" }, count: null }
          : { data: state.rows, error: null, count: state.rows.length };
        return (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
      }
      return () => chain();
    },
    apply: () => chain(),
  });

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) },
    from: () => chain(),
    channel: () => chain(),
    removeChannel: () => {},
  },
}));
vi.mock("@/lib/realtimeRecovery", () => ({
  subscribeWithRecovery: () => ({ close: () => {}, unsubscribe: () => {}, dispose: () => {} }),
}));
vi.mock("@/lib/pushNotifications", () => ({
  isPushSupported: () => false,
  registerServiceWorker: () => {},
  showLocalNotification: () => {},
  getPushPermission: () => "default",
}));
vi.mock("@/lib/nativePush", () => ({ useRequestPushPermissionOutcome: () => async () => "dismissed" }));
vi.mock("@/lib/haptics", () => ({ hapticLight: () => {} }));
// The rows draw as plain divs, with the same row props (onClick -> handleClick) the framer rows get. Left lazy, the
// framer chunk can land between finding a row and tapping it: React swaps the div for a motion.div and the tap hits
// the detached one (CI shards, where the first test in this file saw no tap at all).
vi.mock("@/components/notificationPanel/useFramerMotion", () => ({ useFramerMotion: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/hooks/usePullToRefresh", () => ({
  usePullToRefresh: ({ onRefresh }: { onRefresh: () => Promise<void> }) => {
    state.onRefresh = onRefresh;
    return { containerRef: { current: null }, pullDistance: 0, refreshing: false, isPulling: false, canTrigger: false };
  },
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: toastError, success: vi.fn(), warning: vi.fn(), info: vi.fn(), message: vi.fn() }),
}));

import NotificationPanelModule from "@/components/NotificationPanel";

const Panel = (NotificationPanelModule as unknown as { default?: React.ComponentType }).default ?? NotificationPanelModule;

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const openBell = async () => {
  render(<MemoryRouter initialEntries={["/shops/mine"]}><Where /><Panel /></MemoryRouter>);
  fireEvent.click(screen.getAllByRole("button", { name: /notifications/i })[0]);
  return (await screen.findAllByText("Hello"))[0];
};

let undo: (() => void) | null = null;
// The page the MemoryRouter opens is the real URL too, as under BrowserRouter: leaveIsGuarded skips a tap to the page
// already open (window.location), so a URL another test left at /messages would read as "already there".
beforeEach(() => { __resetNotificationFeedLoad(); __resetNotificationStore(); window.history.replaceState(null, "", "/shops/mine"); });
afterEach(() => { undo?.(); undo = null; });

describe("SHO-046: the bell asks a form with unsaved edits first", () => {
  it("SHO-046 a row tap stays put, asks where it was going and closes the panel", async () => {
    const ask = vi.fn();
    undo = setLeaveGuard(ask);
    fireEvent.click(await openBell());
    expect(ask).toHaveBeenCalledWith("/messages");
    expect(screen.getByTestId("where").textContent).toBe("/shops/mine");
    expect(screen.queryByText("Hello")).toBeNull(); // closes in the same tick as the tap (it was on screen just before)
  });

  it("SHO-046 the settings button asks too", async () => {
    const ask = vi.fn();
    undo = setLeaveGuard(ask);
    await openBell();
    fireEvent.click(screen.getByTestId("notif-settings"));
    expect(ask).toHaveBeenCalledWith("/profile?tab=notifications");
    expect(screen.getByTestId("where").textContent).toBe("/shops/mine");
  });

  it("SHO-046 with nothing unsaved a row tap goes where it points", async () => {
    fireEvent.click(await openBell());
    expect(screen.getByTestId("where").textContent).toBe("/messages");
  });
});

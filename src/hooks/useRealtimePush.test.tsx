// useRealtimePush registers the website's service worker (web push lands
// there). JOB-607 (fix queue 12-03 Q4-61): it no longer raises a local
// browser pop-up for each new notifications row while the tab is hidden.
// That pop-up checked no Push switch, category, reminder switch or quiet
// hours, popped job matches, and doubled the server's web push.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useRealtimePush } from "./useRealtimePush";

const channelMock = vi.fn();
const onMock = vi.fn();
const subscribeMock = vi.fn();
const removeChannelMock = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: (...args: unknown[]) => channelMock(...args),
    removeChannel: (...args: unknown[]) => removeChannelMock(...args),
  },
}));

const showLocalMock = vi.fn();
const registerSWMock = vi.fn();
vi.mock("@/lib/pushNotifications", () => ({
  showLocalNotification: (...args: unknown[]) => showLocalMock(...args),
  registerServiceWorker: () => registerSWMock(),
  // The hook reads permission through this helper rather than touching
  // `Notification.permission` directly (that global does not exist in the
  // iOS WebView). Mirror the real web behaviour so the cases below, which
  // drive `window.Notification.permission`, keep testing what they say.
  getPushPermission: () =>
    (window as unknown as { Notification?: { permission?: string } }).Notification
      ?.permission ?? "unsupported",
}));

let capturedHandler: ((payload: { new: unknown }) => void) | null = null;
// The SECOND argument to `.on("postgres_changes", …)` — the binding itself.
// It was thrown away here until 2026-09-21, which meant deleting
// `filter: user_id=eq.<id>` from the hook left all eight cases below green
// while every connected client received every row inserted into
// `notifications` (CLAUDE.md: "every postgres_changes channel needs a
// server-side user-scoped filter").
let capturedBinding: Record<string, unknown> | null = null;

beforeEach(() => {
  channelMock.mockReset();
  onMock.mockReset();
  subscribeMock.mockReset();
  removeChannelMock.mockReset();
  showLocalMock.mockReset();
  registerSWMock.mockReset();
  capturedHandler = null;
  capturedBinding = null;

  // Build chainable channel mock that captures the postgres_changes handler
  // The hook now listens on the SHARED per-user channel
  // (src/lib/userRealtimeBus.ts, Q105), which chains several bindings — so the
  // mock chains too, and captures the `notifications` one.
  channelMock.mockImplementation(() => {
    const chan = {
      on: (
        event: string,
        opts: unknown,
        handler: (payload: { new: unknown }) => void,
      ) => {
        if (event === "postgres_changes" && (opts as { table?: string }).table === "notifications") {
          capturedHandler = handler;
          capturedBinding = opts as Record<string, unknown>;
        }
        return chan;
      },
      subscribe: () => chan,
    };
    return chan;
  });
});

afterEach(() => {
  // Reset Notification.permission and document.hidden between tests
  Object.defineProperty(window, "Notification", {
    configurable: true,
    writable: true,
    value: { permission: "default" },
  });
  Object.defineProperty(document, "hidden", {
    configurable: true,
    writable: true,
    value: false,
  });
});

describe("useRealtimePush", () => {
  it("does NOT subscribe when userId is null", () => {
    renderHook(() => useRealtimePush(null));
    expect(channelMock).not.toHaveBeenCalled();
    expect(registerSWMock).not.toHaveBeenCalled();
  });

  it("JOB-607: binds no realtime channel of its own (the web push and the in-app arrival alert cover new rows)", () => {
    renderHook(() => useRealtimePush("user-1"));
    expect(channelMock).not.toHaveBeenCalled();
    expect(capturedHandler).toBeNull();
    expect(capturedBinding).toBeNull();
  });

  it("registers the service worker on first mount", () => {
    renderHook(() => useRealtimePush("user-1"));
    expect(registerSWMock).toHaveBeenCalledOnce();
  });

  it("JOB-607: a hidden tab with permission granted gets no local pop-up from the page", () => {
    // The page's pop-up checked no Push switch, no category or reminder switch and no quiet hours, and doubled the
    // server's web push (send-push-notification -> sw-push-handlers.js), which does check them.
    Object.defineProperty(window, "Notification", {
      configurable: true,
      writable: true,
      value: { permission: "granted" },
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      writable: true,
      value: true,
    });

    renderHook(() => useRealtimePush("user-1"));
    capturedHandler?.({
      new: { title: "Marie B.", message: "Are you free Sunday?", link: "/messages?job=j1", type: "job_match" },
    });
    expect(showLocalMock).not.toHaveBeenCalled();
    expect(readFileSync("src/hooks/useRealtimePush.ts", "utf8")).not.toMatch(/showLocalNotification|subscribeUserRealtime/);
  });

  it("registers the service worker once per mount, not again on re-render", () => {
    const { rerender } = renderHook(({ uid }) => useRealtimePush(uid), {
      initialProps: { uid: "user-1" as string | null },
    });
    rerender({ uid: "user-2" });
    expect(registerSWMock).toHaveBeenCalledOnce();
  });
});

// The notifications binding's user filter is guarded by src/test/realtimeBindingsAreScoped.test.ts.
// @mutate src/hooks/useRealtimePush.ts |     if (!userId) return; |

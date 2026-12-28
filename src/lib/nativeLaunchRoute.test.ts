// resolveNativeLaunchRoute decides where to land a user when iOS/Android
// cold-launches the app at "/". Bugs here either yank deep-links to the
// dashboard (breaks push-tap navigation) or land guests on /home
// where ProtectedRoute kicks them to /login (jarring flash). Tests cover:
//   - web no-ops (returns null so deep links + SEO work)
//   - non-"/" paths return null (deep links preserved)
//   - guests → /browse
//   - signed-in → /home
//   - getSession failure → /browse (fail-safe to public surface)

import { describe, it, expect, vi, beforeEach } from "vitest";

const isNativePlatformMock = vi.fn();
const getSessionMock = vi.fn();

vi.mock("@/lib/nativeInit", () => ({
  get isNativePlatform() {
    return isNativePlatformMock();
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: () => getSessionMock() },
  },
}));

// The same visit, reloaded: the only case that goes back to a page (a real opening: updateRestartAsksForFaceId.test.ts).
vi.mock("@/lib/appLock", () => ({ isContinuedAppSession: true }));

import { resolveNativeLaunchRoute } from "./nativeLaunchRoute";

beforeEach(() => {
  isNativePlatformMock.mockReset();
  getSessionMock.mockReset();
});

describe("resolveNativeLaunchRoute", () => {
  describe("web no-op contract", () => {
    it("returns null when not on a native platform (web → no override)", async () => {
      isNativePlatformMock.mockReturnValue(false);
      expect(await resolveNativeLaunchRoute("/")).toBeNull();
      expect(getSessionMock).not.toHaveBeenCalled();
    });
  });

  describe("path preservation", () => {
    beforeEach(() => {
      isNativePlatformMock.mockReturnValue(true);
    });

    it("returns null for non-root paths (deep links preserved)", async () => {
      expect(await resolveNativeLaunchRoute("/messages")).toBeNull();
      expect(await resolveNativeLaunchRoute("/profile")).toBeNull();
      expect(await resolveNativeLaunchRoute("/home")).toBeNull();
      expect(await resolveNativeLaunchRoute("/user/abc-123")).toBeNull();
      // No session lookup happened — fast-path bail
      expect(getSessionMock).not.toHaveBeenCalled();
    });

    it("returns null for /messages?jobId=... deep link (push-tap target)", async () => {
      expect(await resolveNativeLaunchRoute("/messages?jobId=abc")).toBeNull();
    });

    it("returns null for nested admin path", async () => {
      expect(await resolveNativeLaunchRoute("/admin/users")).toBeNull();
    });
  });

  describe("auth-aware default routing for / on native", () => {
    beforeEach(() => {
      isNativePlatformMock.mockReturnValue(true);
    });

    it("signed-in user → /home", async () => {
      getSessionMock.mockResolvedValue({
        data: { session: { user: { id: "u1" } } },
      });
      expect(await resolveNativeLaunchRoute("/")).toBe("/home");
    });

    // Owner 12-12: a guest opens on Declutter unless this device tapped the Jobs tab before (guestHomePath).
    it("guest (no session) → /declutter", async () => {
      localStorage.clear();
      getSessionMock.mockResolvedValue({ data: { session: null } });
      expect(await resolveNativeLaunchRoute("/")).toBe("/declutter");
    });

    it("guest who picked Jobs before (helpr_explore_last:guest = jobs) → /browse", async () => {
      localStorage.setItem("helpr_explore_last:guest", "jobs");
      getSessionMock.mockResolvedValue({ data: { session: null } });
      expect(await resolveNativeLaunchRoute("/")).toBe("/browse");
      localStorage.clear();
    });

    it("guest at empty path '' → /declutter", async () => {
      localStorage.clear();
      getSessionMock.mockResolvedValue({ data: { session: null } });
      expect(await resolveNativeLaunchRoute("")).toBe("/declutter");
    });

    it("getSession throw → fail-safe to the guest home (/declutter)", async () => {
      localStorage.clear();
      getSessionMock.mockRejectedValue(new Error("auth subsystem down"));
      expect(await resolveNativeLaunchRoute("/")).toBe("/declutter");
    });

    it("getSession returns malformed shape → fail-safe to the guest home (/declutter)", async () => {
      // No data field at all — defensive null-coalescing should send guest path
      localStorage.clear();
      getSessionMock.mockResolvedValue({ data: { session: undefined } });
      expect(await resolveNativeLaunchRoute("/")).toBe("/declutter");
    });
  });

  // iOS jetsams the WKWebView content process while the app is backgrounded
  // and reloads it on resume, restarting our JS at "/" with the native app
  // still alive (so no splash screen). That is indistinguishable from a cold
  // launch here, which is why a signed-in user kept getting yanked to
  // /home every time they checked a notification.
  describe("resume restores the last route", () => {
    beforeEach(() => {
      isNativePlatformMock.mockReturnValue(true);
      localStorage.clear();
    });

    const remember = (path: string) =>
      localStorage.setItem("lh_last_route", JSON.stringify({ p: path, t: Date.now() }));

    it("signed-in user returns to where they were, not /home", async () => {
      getSessionMock.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
      remember("/messages");
      expect(await resolveNativeLaunchRoute("/")).toBe("/messages");
    });

    it("falls back to /home when there is nothing remembered", async () => {
      getSessionMock.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
      expect(await resolveNativeLaunchRoute("/")).toBe("/home");
    });

    // The freshness window is 3 minutes (lastRoute.ts), not 30. It is the only
    // thing separating "the WebView reloaded under me" from "I deliberately
    // opened the app", and the owner reported the 30-minute version by name:
    // opening the app fresh and landing on Gift Cards. This pair brackets the
    // real boundary — a stale case at 31 MINUTES (what this test used to use)
    // passes just as happily against a 30-minute window, so it proved nothing
    // about the value that was actually wrong.
    it("still restores inside the freshness window", async () => {
      getSessionMock.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
      localStorage.setItem(
        "lh_last_route",
        JSON.stringify({ p: "/messages", t: Date.now() - 2 * 60 * 1000 }),
      );
      expect(await resolveNativeLaunchRoute("/")).toBe("/messages");
    });

    it("falls back to /home minutes later — the window is 3 min, not 30", async () => {
      getSessionMock.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
      localStorage.setItem(
        "lh_last_route",
        JSON.stringify({ p: "/messages", t: Date.now() - 4 * 60 * 1000 }),
      );
      expect(await resolveNativeLaunchRoute("/")).toBe("/home");
    });

    it("never restores for a guest — a signed-out device gets the guest home (/declutter)", async () => {
      // Guards the hand-off case: user A's last screen must not greet user B.
      getSessionMock.mockResolvedValue({ data: { session: null } });
      remember("/messages");
      expect(await resolveNativeLaunchRoute("/")).toBe("/declutter");
    });

    it("does not override a deep link — non-root paths still bail early", async () => {
      getSessionMock.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
      remember("/messages");
      expect(await resolveNativeLaunchRoute("/jobs/abc")).toBeNull();
    });
  });
});

// A signed-out device must never be greeted by the last user's screen.
// @mutate src/lib/nativeLaunchRoute.ts | if (!session?.user) return guestHomePath(); | if (false) return guestHomePath();
// The 3-minute freshness window: 30 minutes restored a deep screen on a
// deliberate launch (owner: opened the app fresh, landed on Gift Cards).
// @mutate src/lib/lastRoute.ts | const RESTORE_WINDOW_MS = 3 * 60 * 1000; // 3 minutes | const RESTORE_WINDOW_MS = 30 * 60 * 1000; // 3 minutes

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * The four cases the owner asked to see, driven end to end through the real
 * hook rather than a mocked one — the decision IS the feature, so mocking
 * `useVersionCheck` would test nothing but JSX.
 *
 * Only two things are faked, and both are things that do not exist in jsdom:
 * the platform flag (`isNativePlatform`, a module-scope const read from
 * `window.Capacitor`) and the `@capacitor/app` plugin's `getInfo()`. The
 * settings read goes through the real `lib/minSupportedBuild.ts` against a
 * mocked PostgREST call, so the fail-open path exercised here is the shipped
 * one.
 *
 * Case 4 is the one worth reading twice. It is the OPPOSITE of the default
 * instinct for a gate, and the reason is that this gate cannot be un-stuck
 * remotely: if a failed settings read blocked the app, a Supabase blip would
 * brick every install at once and the fix would need App Review — the exact
 * situation force-update exists to rescue.
 */

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));

const getInfo = vi.fn<(...args: unknown[]) => unknown>();
const addListener = vi.fn<(...args: unknown[]) => unknown>(async () => ({ remove: vi.fn() }));
vi.mock("@capacitor/app", () => ({
  App: {
    getInfo: (...args: unknown[]) => getInfo(...args),
    addListener: (...args: unknown[]) => addListener(...args),
  },
}));

let native = true;
let ios = false;
vi.mock("@/lib/nativeInit", () => ({
  get isNativePlatform() {
    return native;
  },
  get isNativeIos() {
    return ios;
  },
}));

/** The live update (docs/OTA_UPDATES.md): restarting into it, nothing to install, or it could not be fetched. */
const applyPublishedUpdateNow = vi.fn<() => Promise<"restarting" | "none" | "failed">>();
vi.mock("@/lib/ota/otaUpdater", () => ({ applyPublishedUpdateNow: () => applyPublishedUpdateNow() }));

// FTU-1624: the support action opens the website's support form in an in-app browser sheet (a mailto does nothing in
// the app). Captured here, so the test reads the URL the member would land on.
const openExternalUrl = vi.fn<(url: string) => Promise<void>>(async () => {});
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: (url: string) => openExternalUrl(url) }));

/** Tap Contact support and return the support form URL it opened (decoded). */
const supportUrlOpened = async () => {
  openExternalUrl.mockClear();
  (await screen.findByRole("button", { name: /Contact support/i })).click();
  await waitFor(() => expect(openExternalUrl).toHaveBeenCalledTimes(1));
  return decodeURIComponent(openExternalUrl.mock.calls[0][0]);
};

import { ForceUpdateGate } from "./ForceUpdateGate";
import { resetMinSupportedBuildCache } from "@/lib/minSupportedBuild";
import { __resetDeniedSeenForTests } from "@/hooks/useVersionCheck";
import { CLIENT_COMPAT_EPOCH, resetClientCompatFloorCache } from "@/lib/clientCompat";
import { DENIAL_HOLD_MS, announcePermissionDenied, clearSessionLost, markSessionLost, markSignedIn, markSignedOut, releaseHeldDenials } from "@/lib/permissionDenied";
import { APP_STORE_LISTING_LIVE, APP_STORE_URL } from "@/lib/appStore";

const APP_MARKER = "the app rendered";
const renderGate = () =>
  render(
    <ForceUpdateGate>
      <div>{APP_MARKER}</div>
    </ForceUpdateGate>,
  );

/**
 * The app is reachable — the only outcome that matters for a fail-open case. In the app the check loads beside it, so
 * this waits for the check to have run: before that, "the app is there" says nothing.
 */
const expectAppRendered = async () => {
  if (native) {
    await waitFor(() => expect(getInfo).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
  await waitFor(() => expect(screen.getByText(APP_MARKER)).toBeInTheDocument());
  expect(screen.queryByText(/Update Louisiana Helpr to continue/i)).not.toBeInTheDocument();
};

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  native = true;
  ios = false;
  applyPublishedUpdateNow.mockReset();
  applyPublishedUpdateNow.mockResolvedValue("none");
  releaseHeldDenials();
  clearSessionLost();
  rpc.mockReset();
  getInfo.mockReset();
  addListener.mockClear();
  resetMinSupportedBuildCache();
  resetClientCompatFloorCache();
  __resetDeniedSeenForTests();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  // The shipping binary. CFBundleVersion 5906 / MARKETING_VERSION 1.0.4 —
  // ios/App/App/Info.plist:24 and ios/App/App.xcodeproj/project.pbxproj.
  getInfo.mockResolvedValue({ name: "Helpr", id: "com.louisianahelpr.app", build: "5906", version: "1.0.4" });
});

afterEach(() => {
  warn.mockRestore();
});

describe("ForceUpdateGate — the four cases", () => {
  it("1. build ABOVE the minimum: the app loads", async () => {
    rpc.mockResolvedValue({ data: [{ min_supported_build: 5000 }], error: null });
    renderGate();
    await expectAppRendered();
  });

  it("1b. build EQUAL to the minimum: the app loads (the threshold is inclusive)", async () => {
    rpc.mockResolvedValue({ data: [{ min_supported_build: 5906 }], error: null });
    renderGate();
    await expectAppRendered();
  });

  it("2. build BELOW the minimum: blocked, and the app is not rendered behind it", async () => {
    rpc.mockResolvedValue({ data: [{ min_supported_build: 6000 }], error: null });
    renderGate();
    await waitFor(() =>
      expect(screen.getByText(/Update Louisiana Helpr to continue/i)).toBeInTheDocument(),
    );
    // Unmounted, not hidden — a build we have decided is broken must stop
    // polling, stop writing, and stop showing account data in the app switcher.
    expect(screen.queryByText(APP_MARKER)).not.toBeInTheDocument();
  });

  it("3. min_supported_build = 0: the gate is off and the app loads", async () => {
    rpc.mockResolvedValue({ data: [{ min_supported_build: 0 }], error: null });
    renderGate();
    await expectAppRendered();
  });

  it("4. the settings read FAILS: the app loads — fail open", async () => {
    rpc.mockRejectedValue(new Error("network down"));
    renderGate();
    await expectAppRendered();
  });

  it("4b. the RPC returns an error object: the app loads", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "permission denied" } });
    renderGate();
    await expectAppRendered();
  });

  it("4c. the column has not deployed yet: the app loads", async () => {
    rpc.mockResolvedValue({ data: [{ platform_fee_percent: 15 }], error: null });
    renderGate();
    await expectAppRendered();
  });
});

describe("ForceUpdateGate — the other ways it must let people in", () => {
  it("never blocks on the web, and does not even ask", async () => {
    native = false;
    // Deliberately armed to block. The web app has no build number, updates on
    // reload, and hosts /admin — which is where the threshold gets lowered
    // again. Blocking it would take out the fix.
    rpc.mockResolvedValue({ data: [{ min_supported_build: 999_999 }], error: null });
    renderGate();
    await expectAppRendered();
    expect(rpc).not.toHaveBeenCalled();
    expect(getInfo).not.toHaveBeenCalled();
  });

  it("does not block when the build number cannot be read", async () => {
    getInfo.mockRejectedValue(new Error("unimplemented"));
    rpc.mockResolvedValue({ data: [{ min_supported_build: 999_999 }], error: null });
    renderGate();
    await expectAppRendered();
  });

  it("does not block on a dotted CFBundleVersion it cannot honestly compare", async () => {
    getInfo.mockResolvedValue({ build: "1.0.4", version: "1.0.4" });
    rpc.mockResolvedValue({ data: [{ min_supported_build: 6000 }], error: null });
    renderGate();
    await expectAppRendered();
  });

  it("re-checks on foreground, not only on a cold start", async () => {
    rpc.mockResolvedValue({ data: [{ min_supported_build: 0 }], error: null });
    renderGate();
    await expectAppRendered();
    await waitFor(() =>
      expect(addListener).toHaveBeenCalledWith("resume", expect.any(Function)),
    );
  });
});

describe("ForceUpdateGate — the block screen is not a dead end", () => {
  beforeEach(() => {
    rpc.mockResolvedValue({ data: [{ min_supported_build: 6000 }], error: null });
  });

  it("offers the App Store as the primary, glossy action once the listing is live (hidden before: Q1124)", async () => {
    renderGate();
    // Owner 2026-10-04: every App Store link is hidden while the listing 404s;
    // the support address is the way out until then.
    if (!APP_STORE_LISTING_LIVE) {
      await screen.findByRole("button", { name: /Contact support/i });
      expect(screen.queryByRole("link", { name: /App Store/i })).toBeNull();
      return;
    }
    const link = await screen.findByRole("link", { name: /Update on the App Store/i });
    expect(link).toHaveAttribute("href", "https://apps.apple.com/us/app/helpr/id6754470134");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    // Gloss asserted by CLASS here only because jsdom computes no gradients;
    // the real assertion is the computed `background-image` read in Chrome,
    // per the two documented ways this app has silently lost the gloss.
    expect(link.className).toContain("btn-grad-primary");
  });

  it("offers support with the diagnosis pre-filled, so the block is reachable past", async () => {
    renderGate();
    // FTU-1624: the website's support form (topic "other"), never a mailto, with the numbers in the subject.
    const url = await supportUrlOpened();
    expect(url.startsWith("https://www.louisianahelpr.com/support?topic=other&subject=")).toBe(true);
    expect(url).toContain("build 5906");
    expect(url).toContain("needs 6000");
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
    // The address stays on screen as plain text anyone can copy.
    expect(screen.getByText("admin@louisianahelpr.com")).toBeInTheDocument();
  });

  it("shows the installed build in plain text for a user reading it out (FTU-1583: the required number is in the email)", async () => {
    renderGate();
    expect(await screen.findByText(/Build 5906 · a newer version is needed/)).toBeInTheDocument();
  });

  it("offers no way to continue into the app — the owner asked for a hard block", async () => {
    renderGate();
    await screen.findByText(/Update Louisiana Helpr to continue/i);
    expect(screen.queryByText(/continue anyway|skip|dismiss|not now/i)).not.toBeInTheDocument();
  });

  it("is announced as a modal dialog with a name", async () => {
    renderGate();
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleName(/Update Louisiana Helpr to continue/i);
  });
});

// Shown able to fail:
// Make the threshold exclusive, so the binary that is EXACTLY at min_supported_build
// is hard-blocked with no remote un-stick — the worst outcome this gate can produce.
// @mutate src/hooks/useVersionCheck.ts | installed !== null && installed < required) { | installed !== null && installed <= required) {
// The schema lever: a bundle below client_compat_floor() must be blocked.
// @mutate src/hooks/useVersionCheck.ts | if (evidence && floor > FLOOR_UNKNOWN && isBelowFloor(floor, CLIENT_COMPAT_EPOCH)) { | if (evidence && floor > FLOOR_UNKNOWN && isBelowFloor(floor, CLIENT_COMPAT_EPOCH + 1)) {

describe("ForceUpdateGate — the schema lever (client_compat_floor, 2026-10-05 launch blocker)", () => {
  /** get_public_platform_settings says the build is fine; client_compat_floor says `floor`. */
  const serve = (floor: unknown) =>
    rpc.mockImplementation(async (fn: string) =>
      fn === "client_compat_floor"
        ? { data: floor, error: null }
        : { data: [{ min_supported_build: 5000 }], error: null },
    );

  /** A read was refused, and the wait for a possible session loss ended without one: the evidence for the block. */
  const refuse = (status = 403) => announcePermissionDenied({ message: "permission denied for table shops", status });
  const deny = () => act(() => {
    refuse();
    releaseHeldDenials();
  });

  it("below the floor alone does NOT block: no lockout before a read is actually refused", async () => {
    serve(CLIENT_COMPAT_EPOCH + 1);
    renderGate();
    await expectAppRendered();
  });

  it("a bundle below the floor whose read was refused is blocked, with the numbers support needs", async () => {
    serve(CLIENT_COMPAT_EPOCH + 1);
    renderGate();
    await expectAppRendered();
    deny();
    await screen.findByText(/Update Louisiana Helpr to continue/i);
    expect(screen.queryByText(APP_MARKER)).not.toBeInTheDocument();
    expect(screen.getByText(/Build 5906 · a newer version is needed/)).toBeInTheDocument();
    // FTU-1583: the compat detail goes to support in the email, not on screen.
    const url = await supportUrlOpened();
    expect(url).toContain(`data ${CLIENT_COMPAT_EPOCH} needs ${CLIENT_COMPAT_EPOCH + 1}`);
  });

  // Audit NL-05 (2026-11-23): 1.0.4 (build 8502) shipped to the App Store with
  // "Open TestFlight, install the latest Helpr build" baked into this screen.
  // App Store users have no TestFlight, and the app cannot tell the two installs
  // apart, so the screen only ever names the App Store.
  it("the block screen sends people to the App Store, never to TestFlight (NL-05)", async () => {
    serve(CLIENT_COMPAT_EPOCH + 1);
    renderGate();
    await expectAppRendered();
    deny();
    await screen.findByText(/Update Louisiana Helpr to continue/i);
    expect(screen.getByText(/Install the latest update from the App Store/i)).toBeInTheDocument();
    expect(screen.queryByText(/TestFlight/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Update on the App Store/i })).toHaveAttribute("href", APP_STORE_URL);
  });

  it("at the floor, or with the floor unknown or unreadable, the app loads (fail open)", async () => {
    for (const floor of [CLIENT_COMPAT_EPOCH, 0, null, "junk"]) {
      resetClientCompatFloorCache();
      serve(floor);
      const { unmount } = renderGate();
      await expectAppRendered();
      deny();
      await new Promise((r) => setTimeout(r, 20));
      await expectAppRendered();
      unmount();
    }
  });

  // IOS-03 (audit 2026-12-25): the store build carried epoch 3 with the live floor at 4, and one harmless refusal was
  // enough to lock the whole app behind an App Store button with nothing newer behind it.
  it("a refusal from signing in, signing out or losing the session is not evidence, and never blocks", async () => {
    serve(CLIENT_COMPAT_EPOCH + 1);
    for (const [what, make] of [
      ["session lost while the read was held", () => { refuse(); markSessionLost(); }],
      ["session already lost", () => { markSessionLost(); refuse(); }],
      ["signed out", () => { markSignedOut(); refuse(); }],
      ["signed in, read sent as a guest", () => { markSignedIn(); refuse(401); }],
    ] as Array<[string, () => void]>) {
      resetClientCompatFloorCache();
      const { unmount } = renderGate();
      await expectAppRendered();
      act(() => { make(); releaseHeldDenials(); });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(screen.queryByText(/Update Louisiana Helpr to continue/i), what).toBeNull();
      expect(screen.getByText(APP_MARKER), what).toBeInTheDocument();
      unmount();
      clearSessionLost();
      markSignedOut(Number.NEGATIVE_INFINITY);
      markSignedIn(Number.NEGATIVE_INFINITY);
    }
  });

  it("on iPhone a published live update is installed instead of sending the person to the App Store", async () => {
    ios = true;
    applyPublishedUpdateNow.mockResolvedValue("restarting");
    serve(CLIENT_COMPAT_EPOCH + 1);
    renderGate();
    await expectAppRendered();
    deny();
    await screen.findByText("Getting the update");
    await waitFor(() => expect(applyPublishedUpdateNow).toHaveBeenCalledTimes(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    // The app is restarting: the App Store button never shows.
    expect(screen.getByText("Getting the update")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /App Store/i })).toBeNull();
    expect(screen.queryByText(APP_MARKER)).toBeNull();
  });

  // The refusal can come first: the read is answered, then the member signs in or out while the hold is still running.
  // Judged by the time the hold ended, the 5 s sign-in/sign-out windows were already over and the app was blocked.
  it("signing in or out just after the refusal still makes it harmless when the hold runs its full length", async () => {
    serve(CLIENT_COMPAT_EPOCH + 1);
    for (const [what, status, change, blocks] of [
      ["signed in 0.5 s later", 401, () => markSignedIn(), false],
      ["signed out 0.5 s later", 401, () => markSignedOut(), false],
      ["nothing happened", 403, () => {}, true],
    ] as Array<[string, number, () => void, boolean]>) {
      resetClientCompatFloorCache();
      __resetDeniedSeenForTests();
      const { unmount } = renderGate();
      await expectAppRendered();
      vi.useFakeTimers();
      try {
        act(() => refuse(status));
        await act(async () => { await vi.advanceTimersByTimeAsync(500); });
        change();
        await act(async () => { await vi.advanceTimersByTimeAsync(DENIAL_HOLD_MS + 1_000); });
      } finally {
        vi.useRealTimers();
      }
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(screen.queryByText(/Update Louisiana Helpr to continue/i) !== null, what).toBe(blocks);
      expect(screen.queryByText(APP_MARKER) !== null, what).toBe(!blocks);
      unmount();
      markSignedOut(Number.NEGATIVE_INFINITY);
      markSignedIn(Number.NEGATIVE_INFINITY);
    }
  });

  /** Blocked by the data version on an iPhone, with the live update answering `answers` in order. */
  const blockedOnIphone = async (...answers: Array<() => Promise<"restarting" | "none" | "failed">>) => {
    ios = true;
    for (const a of answers) applyPublishedUpdateNow.mockImplementationOnce(a);
    serve(CLIENT_COMPAT_EPOCH + 1);
    const view = renderGate();
    await expectAppRendered();
    deny();
    await screen.findByRole("dialog");
    return view;
  };

  it("with no live update to install, the App Store button is the way out", async () => {
    await blockedOnIphone(async () => "none");
    expect(await screen.findByRole("link", { name: /Update on the App Store/i })).toHaveAttribute("href", APP_STORE_URL);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    act(() => { window.dispatchEvent(new Event("online")); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(applyPublishedUpdateNow).toHaveBeenCalledTimes(1);
  });

  /** The person comes back to the app: every resume listener registered so far runs. */
  const resume = () => {
    for (const [event, run] of addListener.mock.calls as Array<[string, () => void]>) if (event === "resume") run();
  };
  const resumeListeners = () => addListener.mock.calls.filter((c) => c[0] === "resume").length;

  // A live update published while the phone sits on this screen: "none" was true when it was asked, not for good.
  it("with no update to install yet, coming back to the app looks again and installs one published since", async () => {
    await blockedOnIphone(async () => "none", async () => "none", async () => "restarting");
    await screen.findByRole("link", { name: /Update on the App Store/i });
    await waitFor(() => expect(resumeListeners()).toBe(2)); // the version check's own, and this screen's
    act(resume);
    await waitFor(() => expect(applyPublishedUpdateNow).toHaveBeenCalledTimes(2));
    // Still none: the App Store button is back.
    await screen.findByRole("link", { name: /Update on the App Store/i });
    await waitFor(() => expect(resumeListeners()).toBe(3));
    act(resume);
    await screen.findByText("Getting the update");
    await waitFor(() => expect(applyPublishedUpdateNow).toHaveBeenCalledTimes(3));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.getByText("Getting the update")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /App Store/i })).toBeNull();
  });

  it("an update that could not be fetched is tried again: by the button, on coming back to the app, and when online", async () => {
    for (const [what, again] of [
      ["Try again", () => fireEvent.click(screen.getByRole("button", { name: "Try again" }))],
      ["back in the app", resume],
      ["online", () => window.dispatchEvent(new Event("online"))],
    ] as Array<[string, () => void]>) {
      for (const failure of [async () => "failed" as const, () => Promise.reject(new Error("chunk did not load"))]) {
        resetClientCompatFloorCache();
        __resetDeniedSeenForTests();
        applyPublishedUpdateNow.mockReset();
        addListener.mockClear();
        const { unmount } = await blockedOnIphone(failure, async () => "restarting");
        await screen.findByRole("button", { name: "Try again" });
        // The App Store stays one tap away the whole time.
        expect(screen.getByRole("link", { name: /Update on the App Store/i }), what).toHaveAttribute("href", APP_STORE_URL);
        expect(screen.getByText(/The update didn’t download/), what).toBeInTheDocument();
        await waitFor(() => expect(addListener.mock.calls.filter((c) => c[0] === "resume").length).toBeGreaterThan(1));
        act(() => again());
        await screen.findByText("Getting the update");
        await waitFor(() => expect(applyPublishedUpdateNow, what).toHaveBeenCalledTimes(2));
        await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
        // Restarting into the update: no more buttons to choose between.
        expect(screen.getByText("Getting the update"), what).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Try again" }), what).toBeNull();
        unmount();
      }
    }
  });

  it("a build below the operator's minimum goes to the App Store at once: a live update cannot replace the binary", async () => {
    ios = true;
    rpc.mockResolvedValue({ data: [{ min_supported_build: 6000 }], error: null });
    renderGate();
    await screen.findByRole("link", { name: /Update on the App Store/i });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    act(resume);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(applyPublishedUpdateNow).not.toHaveBeenCalled();
  });

  it("a 42501 re-checks at once, skipping the 60 s cache", async () => {
    serve(CLIENT_COMPAT_EPOCH);
    renderGate();
    await expectAppRendered();
    // The floor rises (a migration deployed) and the next read is refused.
    serve(CLIENT_COMPAT_EPOCH + 1);
    resetClientCompatFloorCache(); // past the 5 s forced-read reuse window
    deny();
    await screen.findByText(/Update Louisiana Helpr to continue/i);
  });
});
// IOS-03: a harmless refusal is not evidence, and the live update comes before the App Store.
// @mutate src/hooks/useVersionCheck.ts |       if (harmless(err, at)) return;\n      holdDenial(() => {\n        if (cancelled \|\| harmless(err, at)) return; |       holdDenial(() => {\n        if (cancelled) return;
// @mutate src/hooks/useVersionCheck.ts |       holdDenial(() => {\n        if (cancelled \|\| harmless(err, at)) return;\n        markDeniedSeen();\n        run(true);\n      }); |       markDeniedSeen();\n      run(true);
// @mutate src/hooks/useVersionCheck.ts |         if (cancelled \|\| harmless(err, at)) return; |         if (cancelled \|\| harmless(err, Date.now())) return;
// @mutate src/components/ForceUpdateScreen.tsx | (check.reason === "compat" && isNativeIos ? "fetching" : "none"); | ("none");
// @mutate src/components/ForceUpdateScreen.tsx |       if (!gone && outcome !== "restarting") setUpdate(outcome); |       if (!gone) setUpdate(outcome === "restarting" ? "none" : outcome);
// @mutate src/components/ForceUpdateScreen.tsx |       if (!gone && outcome !== "restarting") setUpdate(outcome); |       if (!gone && outcome !== "restarting") setUpdate("none");
// @mutate src/components/ForceUpdateScreen.tsx |     if (update === "failed") window.addEventListener("online", retry); |     void 0;
// @mutate src/components/ForceUpdateScreen.tsx |     if (update === "failed") window.addEventListener("online", retry); |     window.addEventListener("online", retry);
// @mutate src/components/ForceUpdateScreen.tsx |     if (fetching \|\| !liveUpdateCanHelp) return; |     if (update !== "failed") return;
// @mutate src/components/ForceUpdateScreen.tsx |     if (fetching \|\| !liveUpdateCanHelp) return; |     if (fetching) return;
// @mutate src/components/ForceUpdateScreen.tsx | await App.addListener("resume", retry); | await App.addListener("resume", () => {});
// @mutate src/components/ForceUpdateGate.tsx |       {!blocked && children} |       {children}
// The compat block waits for a refused read: blocking on the number alone locks every native user out.
// @mutate src/hooks/useVersionCheck.ts | const evidence = deniedSeen \|\| | const evidence = true \|\|
// NL-05: the block screen's copy names the App Store only, never TestFlight.
// @mutate src/lib/i18n/enCore.ts | Install the latest update from the App Store and you’ll pick up right where you left off. | Open TestFlight, install the latest Helpr build, then reopen the app. You’ll pick up right where you left off.

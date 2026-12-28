/**
 * IPH-09 (audit 2026-12-27; App Store rule 5.1.1(iv)): in the iPhone app, no screen of ours that comes before one of
 * Apple's permission questions offers a way round it. Apple's design guide (Human Interface Guidelines, Privacy,
 * "Pre-alert screens", read 2026-12-28): one button only, titled like "Continue" or "Next", never "Allow", and no
 * close or cancel. Declutter's "Use my location" showed Not now / Share location; the Inbox's "Turn on phone alerts"
 * showed Not now / Turn on notifications. The rule was an option (`continueOnly`) only the push ask remembered.
 *
 *  1. EVERY kind the sheet can explain, asked the ordinary way in the iPhone app with Apple's question still to come:
 *     one button, Continue; no X; Escape does nothing.
 *  2. Apple's question already answered: no sheet at all (it would lead nowhere), except "I'm on my way" with location
 *     already allowed, which is our own notice (no Apple question follows) and keeps its Not now.
 *  3. EVERY file that raises a system question is listed here with how it is reached, so a new one is a decision.
 *
 * @mutate src/hooks/usePermissionRationale.ts | words?: RationaleWords, continueOnly = inIosApp()): | words?: RationaleWords, continueOnly = false):
 * @mutate src/hooks/usePermissionRationale.ts |       if (answer !== "undecided") { |       if (answer === "granted") {
 * @mutate src/hooks/usePermissionRationale.ts |       if (answer === "granted" && kind === "en_route") return explainThenRun(kind, runNativeCall, undefined, undefined, false); |
 */
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { join, relative, resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { readSource, walkSource } from "./helpers/walkSource";

const phone = vi.hoisted(() => ({ ios: true, answer: "prompt" as string }));
vi.mock("@/lib/nativeInit", () => ({
  isNativePlatform: true,
  get isNativeIos() { return phone.ios; },
}));
vi.mock("@capacitor/geolocation", () => ({
  Geolocation: { checkPermissions: async () => ({ location: phone.answer, coarseLocation: phone.answer }) },
}));
vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: { checkPermissions: async () => ({ receive: phone.answer }) },
}));
vi.mock("@capacitor/camera", () => ({
  Camera: { checkPermissions: async () => ({ camera: phone.answer, photos: phone.answer }) },
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));

import { PermissionRationaleDialog } from "@/components/PermissionRationaleDialog";
import { __resolveRationale, usePermissionRationale, type PermissionKind } from "@/hooks/usePermissionRationale";
import { enPermission } from "@/lib/i18n/enPermission";

/** The kinds the sheet has words for, read from its own dictionary. The Home Screen kind is Safari's, never the app's. */
const KINDS = [...new Set(Object.keys(enPermission).map((k) => k.split(".")))]
  .filter((p) => p.length === 3)
  .map((p) => p[1])
  .filter((k, i, all) => all.indexOf(k) === i && k !== "notifications_home_screen") as PermissionKind[];

const flush = () => act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
const buttons = () => screen.queryAllByRole("button").map((b) => b.getAttribute("aria-label") || b.textContent?.trim());

async function ask(kind: PermissionKind) {
  render(<PermissionRationaleDialog />);
  const { result } = renderHook(() => usePermissionRationale());
  const run = vi.fn();
  act(() => { void result.current.request(kind, run); });
  await flush();
  return run;
}

beforeEach(() => {
  localStorage.clear();
  phone.ios = true;
  phone.answer = "prompt";
});
afterEach(() => {
  act(() => __resolveRationale(false));
  cleanup();
});

describe("1. before Apple's question, the only way is on", () => {
  it("the inventory is real", () => {
    expect(KINDS).toEqual(expect.arrayContaining(["location", "declutter_location", "shops_location", "en_route", "notifications"]));
    expect(KINDS.length).toBeGreaterThan(5);
  });

  it.each(KINDS)("%s: one Continue, no way out, and Continue asks Apple's question", async (kind) => {
    const run = await ask(kind);
    expect(buttons()).toEqual(["Continue"]);
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    await flush();
    expect(buttons()).toEqual(["Continue"]);
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("control: Android keeps its own two buttons", async () => {
    phone.ios = false;
    await ask("declutter_location");
    expect(buttons()).toEqual(expect.arrayContaining(["Not now", "Share location"]));
  });
});

describe("2. Apple's question already answered", () => {
  it.each(["location", "notifications", "camera", "photos"] as const)("%s refused before: no sheet; the caller is told at once", async (kind) => {
    phone.answer = "denied";
    const run = await ask(kind);
    expect(buttons()).toEqual([]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("on my way with location allowed: our own notice about sharing with the screen off, with its way out", async () => {
    phone.answer = "granted";
    const run = await ask("en_route");
    expect(buttons()).toEqual(expect.arrayContaining(["Not now", "Share location"]));
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await flush();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("3. every place that raises a system question is known", () => {
  const REPO = resolve(__dirname, "../..");
  const RAISES = /Geolocation\s*\.\s*(getCurrentPosition|watchPosition|requestPermissions)\(|PushNotifications\s*\.\s*requestPermissions\(|Camera\s*\.\s*(getPhoto|pickImages|requestPermissions)\(|mediaDevices\s*\.\s*getUserMedia\(|webkitSpeechRecognition|DM\.requestPermission\(|BiometricAuth\.authenticate\(/;
  /** "sheet": only through usePermissionRationale. "tap": the member's own tap raises it, with no screen of ours before it. */
  // @two-way src/test/iosPermissionSheetsLeadOn.test.tsx:toEqual(Object.keys(KNOWN).sort())
  const KNOWN: Record<string, "sheet" | "tap"> = {
    "src/hooks/useUserLocation.ts": "sheet",
    "src/components/richMessageInput/useShareLocation.tsx": "sheet", // moved out of RichMessageInput.tsx (messages audit 12-27)
    "src/components/trackingLocation.ts": "sheet",
    "src/components/postjob/CurrentLocationPill.tsx": "sheet",
    "src/pages/jobs/appliedJobCard/CrewMemberSection.tsx": "sheet",
    "src/lib/nativePush.ts": "sheet", // requestPushPermission: reached through request() or explainPermission()
    "src/components/SosShareButton.tsx": "tap",
    "src/components/declutter/DeliveryRouteMap.tsx": "tap",
    "src/hooks/useVoiceDictation.ts": "tap",
    "src/hooks/useVoiceRecorder.ts": "tap",
    "src/lib/arrivalRefresh.ts": "tap",
    "src/lib/biometricGate.ts": "tap",
    "src/lib/declutter/position.ts": "tap",
    "src/lib/enRouteLocation.ts": "tap", // the watch starts after On my way's own read was answered
    "src/lib/nativeCamera.ts": "tap",
    "src/lib/shakeToReport.ts": "tap",
  };
  const code = (f: string) => blankComments(readSource(join(REPO, f)) ?? "");
  const files = walkSource([join(REPO, "src")])
    .map((abs) => relative(REPO, abs))
    .filter((f) => !/\.(test|spec)\.tsx?$/.test(f) && !f.startsWith("src/test/"));

  it("the list is exact, both ways: add a new one with how it is reached", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files.filter((f) => RAISES.test(code(f))).sort()).toEqual(Object.keys(KNOWN).sort());
  });

  it("the ones behind our sheet use the shared one, and only the shared sheet can answer it", () => {
    for (const [f, how] of Object.entries(KNOWN)) {
      if (how === "sheet") expect(code(f), f).toMatch(/usePermissionRationale|requestPermission/);
    }
    const answers = files.filter((f) => /__resolveRationale\(/.test(code(f)));
    expect(answers).toEqual(["src/components/PermissionRationaleDialog.tsx"]);
  });
});

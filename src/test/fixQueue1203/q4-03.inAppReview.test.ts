/**
 * Fix queue 1203, packet Q4-03, JOB-380: the App Store rating prompt was never shown.
 *
 * Red before (origin/train/ftux-1203 4558ca2eb4): inAppReview.ts did a runtime `import()` of the bare specifier
 * "@capacitor-community/in-app-review", a package that is in neither package.json nor the iOS app, so on a phone the
 * import always failed and the call quietly did nothing. Now the App target ships its own small plugin
 * (ios/App/App/InAppReviewPlugin.swift, jsName "InAppReview", registered by HelprBridgeViewController) and the web
 * side reaches it through registerPlugin("InAppReview").
 *
 * @mutate src/lib/inAppReview.ts | const InAppReview = registerPlugin<InAppReviewPluginShape>("InAppReview"); | const InAppReview = registerPlugin<InAppReviewPluginShape>("InAppReviewMissing");
 * @mutate src/lib/inAppReview.ts |     await InAppReview.requestReview(); |     void InAppReview;
 * @mutate src/components/CompletionPrompts.tsx |       void maybeRequestInAppReview(); |       void 0;
 * @mutate ios/App/App/HelprBridgeViewController.swift | bridge?.registerPluginInstance(InAppReviewPlugin()) | _ = InAppReviewPlugin.self
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { blankComments } from "../helpers/blankNonCode";

const h = vi.hoisted(() => ({
  native: true,
  registered: [] as string[],
  requestReview: vi.fn(async () => {}),
  report: vi.fn(),
  store: new Map<string, string>(),
}));

vi.mock("@capacitor/core", () => ({
  registerPlugin: (name: string) => {
    h.registered.push(name);
    return name === "InAppReview" ? { requestReview: h.requestReview } : {};
  },
}));
vi.mock("@/lib/nativeInit", () => ({ get isNativePlatform() { return h.native; } }));
vi.mock("@/lib/safeStorage", () => ({
  safeStorage: {
    getItem: (k: string) => h.store.get(k) ?? null,
    setItem: (k: string, v: string) => { h.store.set(k, v); },
    removeItem: (k: string) => { h.store.delete(k); },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: (...a: unknown[]) => h.report(...a) }));

import { maybeRequestInAppReview } from "@/lib/inAppReview";

beforeEach(() => {
  h.native = true;
  h.requestReview.mockReset();
  h.requestReview.mockResolvedValue(undefined);
  h.report.mockReset();
  h.store.clear();
});

describe("Q4-03 JOB-380: the App Store rating prompt", () => {
  it("JOB-380: on the phone it asks the app's own InAppReview plugin, and stamps the 90 day cooldown", async () => {
    await maybeRequestInAppReview();
    expect(h.registered).toContain("InAppReview");
    expect(h.requestReview).toHaveBeenCalledOnce();
    expect(Number(h.store.get("helpr_in_app_review_last"))).toBeGreaterThan(Date.now() - 60_000);
  });

  it("JOB-380: a build without the plugin (Android) is a quiet no-op that does not burn the cooldown", async () => {
    h.requestReview.mockRejectedValue(Object.assign(new Error("not implemented"), { code: "UNIMPLEMENTED" }));
    await expect(maybeRequestInAppReview()).resolves.toBeUndefined();
    expect(h.store.has("helpr_in_app_review_last")).toBe(false);
    expect(h.report).not.toHaveBeenCalled();
  });

  it("JOB-380: no runtime import of a package the app does not have; the plugin is compiled and registered in the iOS app", () => {
    const lib = blankComments(readFileSync("src/lib/inAppReview.ts", "utf8"));
    expect(lib).not.toMatch(/import\s*\(/);
    expect(lib).not.toContain("@capacitor-community/in-app-review");
    const swift = blankComments(readFileSync("ios/App/App/InAppReviewPlugin.swift", "utf8"));
    expect(swift).toMatch(/jsName = "InAppReview"/);
    expect(swift).toMatch(/@objc func requestReview\(/);
    expect(swift).toContain("SKStoreReviewController.requestReview(in:");
    const bridge = blankComments(readFileSync("ios/App/App/HelprBridgeViewController.swift", "utf8"));
    expect(bridge).toContain("bridge?.registerPluginInstance(InAppReviewPlugin())");
    const pbx = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
    expect(pbx.match(/InAppReviewPlugin\.swift/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    // The usual review path (the Job done prompt) asks too, not only the card's Review.
    const prompts = blankComments(readFileSync("src/components/CompletionPrompts.tsx", "utf8"));
    expect(prompts).toContain("void maybeRequestInAppReview();");
  });
});

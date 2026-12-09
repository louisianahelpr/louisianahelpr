// In-App Review prompt: fires the native App Store review sheet right after a
// member sends a review of a finished job, WHATEVER they rated (Apple forbids
// pre-qualifying who is offered the prompt; see ReviewForm). Both review paths
// call it: the Job done prompt (CompletionPrompts, the usual one) and the
// card's Review (ReviewForm).
//
// THE PLUGIN IS THE APP'S OWN (JOB-380, audit 12-03). This used to do a runtime
// import() of "@capacitor-community/in-app-review", a package that was never in
// package.json or the iOS app, and a bare specifier cannot resolve inside the
// bundled web view anyway, so the prompt was never shown. The App target now
// compiles ios/App/App/InAppReviewPlugin.swift (jsName "InAppReview",
// registered by HelprBridgeViewController), which calls StoreKit's
// SKStoreReviewController.
//
// Apple rate-limits the actual sheet (about 3 a year per person), and we add a
// 90 day cooldown in safeStorage so the same person is not asked twice in that
// window even if Apple's quota resets. Android has no native side yet: the call
// answers UNIMPLEMENTED and is a quiet no-op that does not burn the cooldown.
// No-op on the website (browsers have no such prompt).

import { registerPlugin } from "@capacitor/core";
import { isNativePlatform } from "./nativeInit";
import { safeStorage } from "./safeStorage";
import { report } from "./errorLogger";

const STORAGE_KEY = "helpr_in_app_review_last";
const COOLDOWN_DAYS = 90;

type InAppReviewPluginShape = { requestReview: () => Promise<void> };
// Module scope, and only its METHOD is ever awaited: awaiting the registerPlugin
// proxy itself asks the bridge for "InAppReview.then()" (CLAUDE.md).
const InAppReview = registerPlugin<InAppReviewPluginShape>("InAppReview");

export async function maybeRequestInAppReview(opts?: { force?: boolean }) {
  if (!isNativePlatform) return;

  if (!opts?.force) {
    const last = Number(safeStorage.getItem(STORAGE_KEY) || 0);
    const ageDays = (Date.now() - last) / (1000 * 60 * 60 * 24);
    if (last && ageDays < COOLDOWN_DAYS) return;
  }

  try {
    await InAppReview.requestReview();
    safeStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch (e) {
    // No native side in this build (Android): nothing was shown, nothing to report.
    if ((e as { code?: string } | null)?.code === "UNIMPLEMENTED") return;
    // Never let a review prompt failure break the app.
    report(e, { severity: "warning", tags: { source: "inAppReview.requestReview" } });
  }
}

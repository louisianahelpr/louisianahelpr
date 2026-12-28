/**
 * LEAD-TOAST2 (lead 10-31): the Declutter handover, problem and refund confirmations ("Handover done. Enjoy your
 * item.", "Sent. Louisiana Helpr reads both sides...", "Refund sent. The buyer is told.") went through toast.success,
 * which renders NOTHING (src/lib/toastPolicy.ts makes success/info/message no-ops unless they carry an action). The tap
 * looked dead. They go through the bare toast(), which always renders.
 *
 * Two checks:
 *  1. Those three screens raise no suppressed toast (source, comments blanked).
 *  2. App-wide, the number of suppressed confirmations in docs/audit/toast-inventory.json (renders:false, generated
 *     from the AST by scripts/toast-inventory.mjs, kept current by check-generated-current) never goes up. Lower
 *     SUPPRESSED_CEILING when you convert more.
 *
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |       toast(t("dho.done")); |       toast.success(t("dho.done"));
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |       toast(tNow("dpr.takenBackToast")); |       toast.info(tNow("dpr.takenBackToast"));
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |     onSuccess: () => { toast(t("drf.refundSent")); | onSuccess: () => { toast.success(t("drf.refundSent"));
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const FILES = [
  "src/components/declutter/DeclutterHandoverViews.tsx",
  "src/components/declutter/DeclutterProblemSides.tsx",
  "src/components/declutter/DeclutterRefundRequest.tsx",
];
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

/**
 * Suppressed (renders:false) toasts app-wide. 79 on 2026-11-18 (Area 07 pass 2, M5): -2, the shop handover-mode and
 * cancel-rule "saved" toasts became the settings' inline "Saved. New orders use it." line (ShopSettingSaved).
 * 81 on 10-31 after LEAD-TOAST2, SS-2 and LEAD-TOAST3. Never raise it.
 */
const SUPPRESSED_CEILING = 59; // 59 on 2026-12-28 (Homes audit, HOM-24): -10, what a landlord or tenant just did is said out loud now. 69 on 2026-12-28 (release 4): -1, Check your email's hidden success message is said on the page itself. 70 on 2026-12-16 (Shops train audit-ml-1216): -4 on the Shops train (measured). 74 on 2026-12-12 (train ftud-1211): -1, SuggestCategory.tsx's suppressed toast went in the FTUD batch. 75 on 2026-12-07 (land #5187): -2, Admin > Declutter problems' two decision toasts render now (DeclutterProblemsCard, money decisions confirmed in place); +1, Check your email's "Email confirmed" toast (SignupPending fd.pend.confirmedHere, Q3-40) is suppressed. 76 on 2026-12-03: the shop FAQ and pickup-address "saved" toasts went (train ftux-1203); the referral cash-out and referral-added ones now render or are said inline. 78 on 2026-11-20 (#4820)

describe("Declutter handover, problem and refund confirmations are shown", () => {
  it("reads the screens (floor: they raise toasts)", () => {
    expect(FILES.map((f) => code(f).match(/\btoast\(/g)?.length ?? 0).reduce((a, b) => a + b, 0)).toBeGreaterThan(8);
  });

  it.each(FILES)("%s raises no suppressed toast", (f) => {
    expect(code(f).match(/\btoast\.(success|info|message)\(/g) ?? []).toEqual([]);
  });

  it("the app-wide count of suppressed toasts is exactly the recorded one (it only goes down)", () => {
    const inv = JSON.parse(readFileSync(resolve(ROOT, "docs/audit/toast-inventory.json"), "utf8")) as {
      toasts: { file: string; renders: boolean }[];
    };
    expect(inv.toasts.length).toBeGreaterThan(500);
    const suppressed = inv.toasts.filter((t) => t.renders === false);
    expect(suppressed.filter((t) => FILES.includes(t.file))).toEqual([]);
    expect(suppressed.length).toBe(SUPPRESSED_CEILING); // exact: lower it in the commit that converts more
  });
});

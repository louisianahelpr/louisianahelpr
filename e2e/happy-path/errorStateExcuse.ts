/**
 * Screens allowed to look normal when ONLY the shell's feature-switch read
 * fails (error-state sweep, #4733).
 *
 * The app shell (menu, tab bar) reads `feature_switches_for_me` on every
 * screen and falls back to hiding what it could not confirm. These two screens
 * draw built-in content and read no switch themselves, so with that one read
 * down everything on them is still true and there is nothing to say or retry.
 *
 * Nothing else is excused: any other failed read on these screens, or this
 * read failing on any other screen, is still SILENT_FAILURE.
 * `src/test/errorStateExcuse1223.test.ts` goes red if either screen starts
 * reading a switch.
 */
export const SWITCH_READ = "rpc/feature_switches_for_me";

export const NO_SWITCH_CONTENT: Record<string, { page: string; why: string }> = {
  "gift-guides": {
    page: "src/pages/info/GiftGuides.tsx",
    why: "the guide list is written into the app, not fetched",
  },
  "admin-preview-onboarding": {
    page: "src/pages/admin/preview/OnboardingPreviewPage.tsx",
    why: "a preview drawn from made-up data",
  },
};

/** True when a screen with no failure wording is right to have none. */
export function onlyShellSwitchReadFailed(
  screen: string,
  failedReads: Record<string, number> | undefined,
): boolean {
  if (!Object.prototype.hasOwnProperty.call(NO_SWITCH_CONTENT, screen)) return false;
  const reads = Object.keys(failedReads ?? {});
  return reads.length > 0 && reads.every((r) => r === SWITCH_READ);
}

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
 *
 * 2026-12-29 (ui-sweep 52498521540): the shell reads more than switches now (the footer asks which sections are open,
 * the bar asks for badges), so each screen names the shell reads it may lose. The name step is a form: it shows
 * nothing it fetched, and saving with the backend down says so (userFacingError), so there every read is the shell's.
 */
export const SWITCH_READ = "rpc/feature_switches_for_me";

export const NO_SWITCH_CONTENT: Record<string, { page: string; why: string; shellReads?: readonly string[] }> = {
  "gift-guides": {
    page: "src/pages/info/GiftGuides.tsx",
    shellReads: ["rpc/features_open_to_everyone"],
    why: "the guide list is written into the app, not fetched",
  },
  "admin-preview-onboarding": {
    page: "src/pages/admin/preview/OnboardingPreviewPage.tsx",
    shellReads: ["rpc/record_my_signup_source", "rpc/my_closed_chat_partners", "member_section_prefs", "rpc/declutter_my_order_talks"],
    why: "a preview drawn from made-up data",
  },
};

/** Forms that show nothing they fetched: the "Add your name" step on the way to posting or applying. */
export const FORM_ONLY = new Set(["customer-complete-profile-incomplete", "helper-complete-profile-incomplete"]);

/** True when a screen with no failure wording is right to have none. */
export function onlyShellSwitchReadFailed(
  screen: string,
  failedReads: Record<string, number> | undefined,
): boolean {
  if (FORM_ONLY.has(screen)) return true;
  if (!Object.prototype.hasOwnProperty.call(NO_SWITCH_CONTENT, screen)) return false;
  const reads = Object.keys(failedReads ?? {});
  const shell = NO_SWITCH_CONTENT[screen].shellReads ?? [];
  return reads.length > 0 && reads.every((r) => r === SWITCH_READ || shell.includes(r));
}

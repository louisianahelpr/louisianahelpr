/**
 * ADM-10 (audit 2026-12-27): one Save sent any number up to 999,999, and a number above the newest App Store build shows
 * every iPhone member an "update" screen with no update to get. Says why a number can't be saved, or null when it can.
 * The database refuses the same numbers (migration min_build_never_above_the_app_store).
 */
export function minBuildProblem(text: string, storeBuild: number | null, saved: number): string | null {
  const typed = text.trim();
  if (!/^\d{1,6}$/.test(typed)) return "Enter a whole number. 0 turns the block off.";
  const n = Number(typed);
  if (n <= saved) return null;
  if (storeBuild === null) return "We can't tell which build is in the App Store right now, so this can't go up. Reload and try again.";
  if (n > storeBuild) return `The newest build in the App Store is ${storeBuild}. A higher number would lock every iPhone out with no update to get.`;
  return null;
}

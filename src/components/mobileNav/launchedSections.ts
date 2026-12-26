/**
 * SHO-005: which sections this device last saw open to EVERYONE (features_open_to_everyone), so a launched section's tab
 * is there from the first paint of the next page load instead of popping in once two requests have answered and pushing
 * the other tabs over. Declutter had that by being named in code (OPEN_FOR_THOSE_WHO_HAVE_IT); Shops opens by the owner's
 * switch, with no code change, so the answer itself is remembered.
 *
 * Only a yes from the server is kept, and it only decides whether a tab is LISTED while the real answers are out. It
 * never opens anything: the switch read decides that, and a section switched off again is forgotten on the next answer.
 */
import { safeStorage } from "@/lib/safeStorage";

const KEY = "helpr_sections_launched";

export function launchedSections(): ReadonlySet<string> {
  return new Set((safeStorage.getItem(KEY) ?? "").split(",").filter(Boolean));
}

export function rememberLaunchedSections(open: Iterable<string>): void {
  const next = [...new Set(open)].sort().join(",");
  if (next === (safeStorage.getItem(KEY) ?? "")) return;
  if (next) safeStorage.setItem(KEY, next);
  else safeStorage.removeItem(KEY);
}

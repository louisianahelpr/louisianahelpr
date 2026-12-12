import { safeStorage } from "@/lib/safeStorage";

/** The key Explore's last section is stored under: "<key>:<userId>" for a member, "<key>:guest" per device. */
export const EXPLORE_LAST_KEY = "helpr_explore_last";

/**
 * Owner 12-12 ("open on Declutter first"): where a signed-out visitor's home is. Declutter (the item grid) unless this
 * device picked Jobs before: the same per-device key, written "jobs" only when the visitor taps the Jobs tab
 * (GuestSectionSwitch), so a /browse or /jobs deep link still opens Jobs without becoming the choice.
 * It lives in src/lib (not src/components/sections/lastSection.ts) because nativeLaunchRoute.ts is boot-path
 * app-shared code, which never imports src/components at runtime (src/test/libImportsNoPages.test.ts).
 * Guard: src/test/homeOpensOnDeclutter1212.test.tsx.
 */
export function guestHomePath(): "/declutter" | "/browse" {
  try {
    return safeStorage.getItem(`${EXPLORE_LAST_KEY}:guest`) === "jobs" ? "/browse" : "/declutter";
  } catch {
    return "/declutter"; // storage blocked: the default guest home
  }
}

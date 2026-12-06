import { HOME_WELCOME_KEY } from "@/lib/homeSkeleton";

/**
 * FTU-0092: whether Home last settled on the new-member block (Get started) on this device (reservedHeight.ts's
 * saveHomeWelcome writes it). The route skeleton reads it before Home's chunk is in and draws a checklist-shaped bone,
 * not Next up and Coming up, so a new member's cold load does not swap one shape for another. Storage blocked or
 * empty: the usual bones.
 *
 * Its own module, imported by the route skeleton only: when the skeleton imported reservedHeight.ts, that module left
 * Home's chunk for a file of its own on /home's critical path (Q178 budget, land #5149).
 */
export function readHomeWelcome(): boolean {
  try {
    return localStorage.getItem(HOME_WELCOME_KEY) === "1";
  } catch {
    return false; // storage blocked (private window): the usual bones, as before this hint existed
  }
}

import type { Page } from "@playwright/test";

/**
 * Frames that run no script (`sandbox` without allow-scripts): the admin's email preview, whose body must never run
 * anything. axe works inside a frame by running itself there and waiting for its own timers, which such a frame never
 * fires, so `analyze()` never came back: `/admin?view=marketing` sat until the 90 s test limit in every a11y-webkit-prod
 * run since the preview was added (ab5d9ace4f, 2026-12-03), and because the sweep is serial the 53 screens after it, and
 * the gate that reads all the results, never ran in either browser.
 *
 * Pass it to AxeBuilder.exclude(). What axe would still have said about the frame ELEMENT, that it needs a title, is
 * asked by untitledScriptlessFrames, so nothing is lost but the frame's inside, which axe could never read.
 */
export const SCRIPTLESS_FRAMES = 'iframe[sandbox]:not([sandbox~="allow-scripts"])';

/**
 * What the browser logs when Playwright starts its own scripts in such a frame: the refusal is the sandbox working, on a
 * script the app did not write. Only a message naming the sandbox or the frame's own srcdoc page is left out.
 */
export const SCRIPTLESS_FRAME_NOISE = [
  /Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed/,
  /Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed/,
];

/** How many script-less frames a screen reader could not name. */
export function untitledScriptlessFrames(page: Page): Promise<number> {
  return page.locator(SCRIPTLESS_FRAMES).evaluateAll((frames) => frames.filter((f) => !(f.getAttribute("title") ?? "").trim()).length);
}

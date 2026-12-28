/**
 * Who is waiting for the in-app browser sheet (openExternalUrl) to go away, and the ONE way each of them is told.
 *
 * IPH-01 / 02 / 03 (audit 2026-12-27): the sheet has two ways out, and @capacitor/browser announces only one.
 *   - The person taps Done or swipes it down: the plugin sends `browserFinished`.
 *   - Stripe sends them back (helpr:///...): deepLinkRouter.ts calls Browser.close(), which dismisses the sheet and
 *     sends NOTHING. Every caller kept waiting: Post a job stayed behind "Opening secure checkout…" until the app was
 *     force-quit, the bank button kept spinning, and the listener left behind ran on the NEXT sheet that closed,
 *     throwing the member back to the old job.
 * So both ways out end here, and a waiter is told once and forgotten.
 */
import { report } from "@/lib/errorLogger";

/** "closed": the person shut the sheet. "link": a helpr:// link shut it and is about to open its own page. */
export type ExternalPageEnd = "closed" | "link";

const waiting = new Set<(how: ExternalPageEnd) => void>();

/** Wait for the sheet to go away. Answers a function that stops waiting (the sheet never opened). */
export function waitForExternalPage(onEnd: (how: ExternalPageEnd) => void): () => void {
  waiting.add(onEnd);
  return () => void waiting.delete(onEnd);
}

/** Is a screen still waiting for the sheet (a payment page is open over the app)? */
export const externalPageOpen = (): boolean => waiting.size > 0;

/** The sheet is gone: tell everyone waiting, once. One failing callback never stops the others or the navigation. */
export function endExternalPage(how: ExternalPageEnd): void {
  const told = [...waiting];
  waiting.clear();
  for (const onEnd of told) {
    try {
      onEnd(how);
    } catch (err) {
      report(err, { tags: { source: "externalPageReturn" }, context: { how } });
    }
  }
}

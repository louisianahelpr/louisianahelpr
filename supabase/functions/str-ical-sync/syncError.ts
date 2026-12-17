// The host-facing words for a failed calendar sync, split out of index.ts so
// vitest can import them (index.ts calls `serve` at module load).

import { BlockedUrlError, FeedTooLargeError } from './safeFetch.ts';

/**
 * FTU-0638: one plain sentence for every refused link. The precise reason
 * ("address is not publicly routable", "unsupported port") is network jargon
 * to a host; the caller logs it, the host never sees it.
 */
export const BLOCKED_URL_MESSAGE =
  "That link isn't a public calendar link. Copy the Export calendar link from Airbnb or VRBO and paste it here.";

/**
 * Sanitize a sync failure before it reaches the host or the DB.
 *
 * The rule: the host learns THAT their feed did not load and what to do about
 * it; they never learn anything about what the platform's network can see. So
 * every transport-level outcome collapses to one string: a refused connection,
 * a timeout and a DNS failure must be indistinguishable, because telling them
 * apart is precisely the scanner primitive.
 */
export function sanitizeSyncError(err: unknown): string {
  if (err instanceof BlockedUrlError) return BLOCKED_URL_MESSAGE;
  if (err instanceof FeedTooLargeError) {
    return 'That calendar feed is too large to sync. Check the link points at a single property export.';
  }
  return "We couldn't load that calendar feed. Check the link is the public iCal export URL and still works, then try again.";
}

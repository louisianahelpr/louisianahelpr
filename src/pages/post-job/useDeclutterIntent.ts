import { useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

/**
 * A Declutter link this Post a Job was opened from, read ONCE per mount (Q1963).
 *
 * `?declutterOrder=<order>` (Add a Helpr) and `?haulAway=<ids>` (haul-away) arrive
 * pre-filled. Tapping Post in the nav navigates to a bare /post-job, and the route
 * is not keyed, so the same form stays mounted with the link gone from the URL. Read
 * live, that turned the draft gate off (the Add a Helpr form autosaved as a plain
 * draft) and dropped the order id (the job posted and paid with no link to the
 * order, so a seller-fault refund of the order would not cancel or refund it).
 * Decided once here, as useHaulAwayPrefill keeps its item ids in state; PostJob
 * also remounts the form when the link changes (postJobIntentKey).
 */
export interface DeclutterIntent {
  /** The paid order an Add a Helpr post links to, or null. */
  declutterOrderId: string | null;
  /** Never saved as a draft: a draft cannot carry the order or the items. */
  noDraft: boolean;
}

function readDeclutterIntent(searchParams: URLSearchParams): DeclutterIntent {
  const declutterOrderId = searchParams.get("declutterOrder") || null;
  return { declutterOrderId, noDraft: !!(declutterOrderId || searchParams.get("haulAway")) };
}

export function useDeclutterIntent(searchParams: URLSearchParams): DeclutterIntent {
  const [intent] = useState(() => readDeclutterIntent(searchParams));
  return intent;
}

/** The form's key: a different Declutter link (or none) is a different post. */
function postJobIntentKey(searchParams: URLSearchParams): string {
  return `${searchParams.get("declutterOrder") ?? ""}|${searchParams.get("haulAway") ?? ""}`;
}

/** History-state tag: this address belongs to the post that was already open (back from Stripe's payment page). */
export const KEPT_POST = "keptPost";

/**
 * The key PostJob gives its form. Stripe's cancel link (/post-job?checkout=cancelled&left_job=) carries no Declutter
 * link, so in the app, where the form is still open under the payment page, it read as a different post: a haul-away
 * or Add a Helpr job was thrown away, and those have no draft to come back from (IPH-01). That return, and the clean
 * address after it, keep the key. Tapping Post carries no tag, so it still opens a fresh post.
 */
export function usePostJobKey(): string {
  const [searchParams] = useSearchParams();
  const { state } = useLocation();
  const key = useRef(postJobIntentKey(searchParams));
  const samePost = searchParams.get("checkout") === "cancelled" || (state as Record<string, unknown> | null)?.[KEPT_POST] === true;
  if (!samePost) key.current = postJobIntentKey(searchParams);
  return key.current;
}

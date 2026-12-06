// FTU-0747: where a member goes once their ID check is done.
//
// A poster usually meets the ID check when they send their first offer, and the
// offer is refused until the check is done. So "You're all set" with a link to
// /home read as if the offer went through. One rule picks the next step for the
// in-app notice (stripe-idv-webhook) and the email (send-account-status-email):
// a member with an open posted job that has nobody hired yet goes to their posts
// to send the offer again; everyone else goes to their jobs.

export interface IdCheckDoneNext {
  /** App path, e.g. "/posts", or the page a refused offer was on (idCheckDoneOffer). */
  path: string;
  /** The email button's words. */
  cta: string;
  /** The in-app notice's message. */
  notice: string;
  /** FTU-1436: the check was started from a refused offer, so the email says to go back and send it. */
  offer?: true;
}

const ID_CHECK_DONE_POSTS: IdCheckDoneNext = {
  path: "/posts",
  cta: "Open my posts",
  notice: "Your ID check is done. Open your posts to send your offer again.",
};

const ID_CHECK_DONE_JOBS: IdCheckDoneNext = {
  path: "/jobs",
  cta: "Open my jobs",
  notice: "Your ID check is done. You won't be asked again.",
};

/**
 * Reads the member's open posted jobs with no hire. A read failure falls back
 * to /jobs (a safe, always-useful page) and is logged, never thrown: the
 * verification itself has already been written by the caller.
 */
// deno-lint-ignore no-explicit-any
export async function idCheckDoneNext(supabase: any, userId: string): Promise<IdCheckDoneNext> {
  try {
    const { data, error } = await supabase
      .from("jobs")
      .select("id")
      .eq("customer_id", userId)
      .eq("status", "open")
      .is("helper_id", null)
      .limit(1);
    if (error) {
      console.error("[idCheckDoneNext] open-posts read failed, using /jobs:", error);
      return ID_CHECK_DONE_JOBS;
    }
    return (data?.length ?? 0) > 0 ? ID_CHECK_DONE_POSTS : ID_CHECK_DONE_JOBS;
  } catch (err) {
    console.error("[idCheckDoneNext] open-posts read threw, using /jobs:", err);
    return ID_CHECK_DONE_JOBS;
  }
}

// FTU-1436 (c): a poster who meets the ID check at their first offer starts it
// from that page. stripe-idv-start puts reason "post" and that page's path in
// the VerificationSession metadata; the verified notice and email then send the
// poster back to that page with the words to send the offer. Same in-app rule
// as stripe-idv-start's return_path: a leading "/", never "//" or "/\\", up to
// 500 characters. Anything else falls back to idCheckDoneNext.
const IN_APP_PATH = /^\/(?![\/\\])[A-Za-z0-9/_\-?=&.%+,:~]*$/;

const ID_CHECK_DONE_OFFER_NOTICE = "Your ID is verified. Go back and send your offer.";

export function idCheckDoneOffer(
  meta: { reason?: unknown; return_path?: unknown } | null | undefined,
): IdCheckDoneNext | null {
  if (meta?.reason !== "post") return null;
  const raw = meta.return_path;
  if (typeof raw !== "string" || raw.length > 500 || !IN_APP_PATH.test(raw)) return null;
  // idv=complete opens the ID sheet in its offer words, as Stripe's own return does.
  const path = /(^|[?&])idv=complete(&|$)/.test(raw) ? raw : `${raw}${raw.includes("?") ? "&" : "?"}idv=complete`;
  return { path, cta: "Send my offer", notice: ID_CHECK_DONE_OFFER_NOTICE, offer: true };
}

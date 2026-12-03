// FTU-0747: where a member goes once their ID check is done.
//
// A poster usually meets the ID check when they send their first offer, and the
// offer is refused until the check is done. So "You're all set" with a link to
// /home read as if the offer went through. One rule picks the next step for the
// in-app notice (stripe-idv-webhook) and the email (send-account-status-email):
// a member with an open posted job that has nobody hired yet goes to their posts
// to send the offer again; everyone else goes to their jobs.

export interface IdCheckDoneNext {
  /** App path, e.g. "/posts". */
  path: "/posts" | "/jobs";
  /** The email button's words. */
  cta: string;
  /** The in-app notice's message. */
  notice: string;
}

export const ID_CHECK_DONE_POSTS: IdCheckDoneNext = {
  path: "/posts",
  cta: "Open my posts",
  notice: "Your ID check is done. Open your posts to send your offer again.",
};

export const ID_CHECK_DONE_JOBS: IdCheckDoneNext = {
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

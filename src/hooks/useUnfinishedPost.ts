import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DRAFT_CHECKOUT_JOB_KEY, keptDraft } from "@/hooks/useDraftJob";
import { readDraftFromAccount } from "@/lib/jobPostDraftAccount";
import { NEVER_PAID_STATUSES } from "@/lib/neverPaidStatuses";
import { jobAwaitsBankPayment } from "@/lib/pendingBankPayment";
import { report } from "@/lib/errorLogger";
import { formatPriceExact } from "@/lib/format";
import { safeStorage } from "@/lib/safeStorage";

export interface UnfinishedPost {
  title: string;
  /** "$45", or null when no price was typed yet. */
  price: string | null;
}

/** The draft's own title and price, or null when it has no title to be known by. */
export function unfinishedPostOf(d: { title?: string; budget?: string } | null): UnfinishedPost | null {
  const title = d?.title?.trim();
  if (!title) return null;
  const budget = Number(d?.budget?.trim() || NaN);
  return { title, price: Number.isFinite(budget) && budget > 0 ? `$${formatPriceExact(budget)}` : null };
}

/** Was the job this draft went to Checkout for paid, or is its bank payment on the way? Then the draft is spent. */
async function draftAlreadyPaid(): Promise<boolean> {
  const jobId = safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY);
  if (!jobId) return false;
  const { data, error } = await supabase
    .from("jobs").select("payment_status, stripe_payment_intent_id, status").eq("id", jobId).maybeSingle();
  if (error) {
    // Not known is not "safe to pay again": say nothing here; /post-job's own card warns.
    report(error, { tags: { source: "useUnfinishedPost.checkout" }, context: { job_id: jobId } });
    return true;
  }
  if (!data) return false;
  const paid = data.payment_status !== null && !(NEVER_PAID_STATUSES as readonly string[]).includes(data.payment_status);
  return paid || jobAwaitsBankPayment(data);
}

/**
 * FTU-1693: a member who filled in a job and left before paying found no trace of it on My posts or Home, only
 * "Post your first job". This is that job: this device's draft, else the one kept on the account (typed on another
 * device). Null while reading, when there is none, or when it has been paid for.
 */
export function useUnfinishedPost(enabled: boolean): UnfinishedPost | null {
  const [post, setPost] = useState<UnfinishedPost | null>(null);
  useEffect(() => {
    if (!enabled) { setPost(null); return; }
    let gone = false;
    void (async () => {
      const found = unfinishedPostOf(keptDraft()) ?? unfinishedPostOf(await readDraftFromAccount<{ title?: string; budget?: string }>());
      const show = found && !(await draftAlreadyPaid()) ? found : null;
      if (!gone) setPost(show);
    })();
    return () => { gone = true; };
  }, [enabled]);
  return post;
}

import { useEffect } from "react";
import type { NavigateFunction, SetURLSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { isJobPoster } from "@/lib/checkoutReturnOwner";
import { wordInLang } from "@/lib/i18n/inLang";
import { BOOST_DURATION_HOURS } from "@/lib/productPrices";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Is the boost the webhook wrote live right now? */
function boostIsLive(boostExpiresAt: string | null | undefined, nowMs: number = Date.now()): boolean {
  if (!boostExpiresAt) return false;
  const t = Date.parse(boostExpiresAt);
  return Number.isFinite(t) && t > nowMs;
}

/**
 * Stripe sends a paid boost back to `/home?boosted=<jobId>` (and a bailed one
 * to `?boost_cancelled=<jobId>`). Nothing consumed either param, so a poster
 * who had just paid for a boost landed on the feed with no confirmation at
 * all — the Boosted badge only appears later, on My Posts. The toast carries
 * an action so it survives the suppress-plain-success policy (see
 * lib/toastPolicy.ts): the toast IS the route to the boosted post.
 *
 * ONLY THE JOB'S POSTER IS TOLD (owner bug, 2026-10-05, the PaymentSuccess
 * class): the param is just a job id, so any signed-in account opening the
 * link was told "Your job is boosted". The job is read first and the claim
 * made only when the viewer posted it (src/lib/checkoutReturnOwner.ts).
 *
 * AND ONLY ONCE THE BOOST IS LIVE (Q1386 (a)): the return can beat the
 * checkout.session.completed webhook that writes jobs.boost_expires_at, so
 * "Your job is boosted" is said only when that column reads a future time;
 * before then the poster hears the payment went through and the boost is
 * being switched on, never a claim the feed does not show yet.
 */
export function useBoostReturn({
  userId,
  searchParams,
  setSearchParams,
  navigate,
}: {
  userId: string | undefined;
  searchParams: URLSearchParams;
  setSearchParams: SetURLSearchParams;
  navigate: NavigateFunction;
}) {
  useEffect(() => {
    const boosted = searchParams.get("boosted");
    const boostCancelled = searchParams.get("boost_cancelled");
    if (!boosted && !boostCancelled) return;
    if (!userId) return; // wait for the session: the claim is per account
    const jobId = boosted ?? boostCancelled;
    let cancelled = false;
    void (async () => {
      const { data, error } = jobId && UUID_RE.test(jobId)
        ? await supabase.from("jobs").select("customer_id, boost_expires_at").eq("id", jobId).maybeSingle()
        : { data: null, error: null };
      if (cancelled) return;
      // FTU-0257: Stripe returns to /home, so once the poster is confirmed we
      // take them on to the job in Jobs › Posted (/posts?job=<id>).
      let goToJob = false;
      if (error) {
        report(error, { tags: { source: "Dashboard.boostReturn" } });
        toast.error(wordInLang("home.boost.unconfirmed", "Couldn’t confirm this boost. Check the job in Jobs › Posted."));
      } else if (!isJobPoster(data?.customer_id, userId)) {
        toast.error(wordInLang("home.boost.otherAccount", "That boost belongs to a different account."));
      } else if (boosted && !boostIsLive((data as { boost_expires_at?: string | null } | null)?.boost_expires_at)) {
        // Paid, but the webhook has not switched the boost on yet.
        goToJob = true;
        toast.success(wordInLang("home.boost.switchingOn", "Payment went through. Your boost will show on the job in a minute."), {
          action: { label: wordInLang("home.boost.view", "View"), onClick: () => navigate(`/posts?job=${boosted}`) },
        });
      } else if (boosted) {
        // `?boosted` IS the job id, so send the tap to that job rather than to
        // My Posts' default "Needs you" bucket — a freshly-boosted open post
        // with nobody on it yet buckets to `waiting`, so a bare /posts landed
        // on an empty list.
        goToJob = true;
        toast.success(wordInLang("home.boost.live", `Your job is boosted. It's at the top of the feed for the next ${BOOST_DURATION_HOURS} hours.`, { hours: BOOST_DURATION_HOURS }), {
          action: { label: wordInLang("home.boost.view", "View"), onClick: () => navigate(`/posts?job=${boosted}`) },
        });
      } else {
        // A deliberate cancel at Stripe is not an error: neutral toast.
        goToJob = true;
        toast(wordInLang("home.boost.cancelled", "Boost cancelled. Your job is still posted, just not boosted."));
      }
      const next = new URLSearchParams(searchParams);
      next.delete("boosted");
      next.delete("boost_cancelled");
      setSearchParams(next, { replace: true });
      if (goToJob) navigate(`/posts?job=${jobId}`, { replace: true });
    })();
    return () => { cancelled = true; };
  }, [userId, searchParams, setSearchParams, navigate]);
}

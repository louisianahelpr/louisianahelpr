import { useEffect, useRef } from "react";
import type { SetURLSearchParams } from "react-router-dom";
import { isJobPoster } from "@/lib/checkoutReturnOwner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { recordTipInActivityCache } from "@/lib/tipActivityCache";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";

/**
 * JOB-366 (audit 12-03): the website's tip goes to Stripe's page and comes back to
 * `/posts?tipped=<job>&tip_to=<Helpr>` (create-payment). Nothing read the return before, so the poster landed on
 * the list with no word that the tip went through, and the Done card could still offer Tip (a second charge).
 *
 * Once the list has loaded: when the viewer posted that job (isJobPoster: a tip is only ever the poster's, and a
 * return link opened by any other account claims nothing), say the tip is on its way, mark the card tipped in the
 * cache, and open the job (`?job=`, which the list's deep link already resolves). The return params go either way.
 */
export function useTipReturn(opts: {
  searchParams: URLSearchParams;
  setSearchParams: SetURLSearchParams;
  ready: boolean;
  viewerId: string | null | undefined;
  postedJobs: ReadonlyArray<{ id: string; customer_id?: string | null }>;
  helperNames: Record<string, string>;
}): void {
  const { searchParams, setSearchParams, ready, viewerId, postedJobs, helperNames } = opts;
  const tippedJobId = searchParams.get("tipped");
  const tipTo = searchParams.get("tip_to");
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!tippedJobId || !ready || handled.current === tippedJobId) return;
    handled.current = tippedJobId;
    const job = postedJobs.find((j) => j.id === tippedJobId);
    const mine = !!job && isJobPoster(job.customer_id, viewerId);
    if (mine) {
      recordTipInActivityCache(tippedJobId, tipTo);
      const name = tipTo ? helperNames[tipTo] : undefined;
      confirmConsequential(name ? t("jp.tipReturnSent", { name }) : t("jp.tipReturnSentNoName"));
    }
    const next = new URLSearchParams(searchParams);
    next.delete("tipped");
    next.delete("tip_to");
    if (mine) next.set("job", tippedJobId);
    setSearchParams(next, { replace: true });
  }, [tippedJobId, tipTo, ready, viewerId, postedJobs, helperNames, searchParams, setSearchParams]);
}

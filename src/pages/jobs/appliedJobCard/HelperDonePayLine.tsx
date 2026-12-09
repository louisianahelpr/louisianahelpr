import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { unwrap } from "@/lib/supabaseResult";
import { useHelprPaidOut } from "@/hooks/useHelprPaidOut";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { payoutAccountReady } from "@/lib/payoutAccountReady";
import { formatPriceExact } from "@/lib/format";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { readJobTips } from "@/pages/messages/messagesData/threadMoneyReads";
import { tipChargeBreakdown } from "../../../../supabase/functions/_shared/tipFees";
import type { Job } from "../../../components/job-card/activityConstants";

/** "Mon, Dec 8" in Louisiana time (the payout schedule is Louisiana's), in the reader's language. */
function payDay(iso: string): string {
  return new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
}

/**
 * FTU-0521 (fix queue 12-03 Q3-22): an opened done card hid the only line about pay (the strip draws only while
 * collapsed). This is the job page's line (HelprMoneyNotes / PaidOutLine): what was sent and when, from the Helpr's own
 * paid payout_transfers (useHelprPaidOut), or when the pay goes out (jobs.payout_scheduled_at). A job still waiting on
 * the bank is left to HelperMoneyNotes' setup notice, and a disputed job says nothing here (never a guessed state).
 *
 * FTU-0447: a paid tip on the job is named on the card too ("Dana tipped you $15.00"), linking its tip page. The same
 * read as the job thread (readJobTips: tips RLS lets the tipped Helpr read it), and the Helpr's share the tip page
 * shows (tipChargeBreakdown: the processing is charged on top, so the Helpr gets it all).
 */
export function HelperDonePayLine({ job, userId, posterId, posterFirst }: {
  job: Pick<Job, "id" | "payment_status" | "payout_scheduled_at" | "disputed_at">;
  userId: string;
  posterId: string | null;
  posterFirst: string | null;
}) {
  const { profile } = useCurrentUser();
  const released = job.payment_status === "released";
  const pending = job.payment_status === "payout_pending";
  const out = useHelprPaidOut(job.id, userId, released);
  const tips = useQuery({
    queryKey: ["payment", "helprJobTips", job.id, userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async () => (unwrap(await readJobTips(job.id)) ?? []) as { id: string; amount: number; tipper_id: string; helper_id: string }[],
  });
  const tip = (tips.data ?? []).find((r) => r.helper_id === userId) ?? null;

  let pay: string | null = null;
  if (!job.disputed_at && released) {
    pay = out ? t("jw.done.paidOut", { amount: `$${formatPriceExact(out.cents / 100)}`, day: payDay(out.at) }) : t("jw.done.paidOutNoAmount");
  } else if (!job.disputed_at && pending && payoutAccountReady(profile)) {
    const at = job.payout_scheduled_at && new Date(job.payout_scheduled_at).getTime() > Date.now() ? job.payout_scheduled_at : null;
    pay = at ? t("jw.done.payGoesOut", { day: payDay(at) }) : t("jw.done.payNext");
  }
  const tipWords = tip
    ? (() => {
        const amount = `$${formatPriceExact(tipChargeBreakdown(Math.round(Number(tip.amount) * 100)).helperCents / 100)}`;
        return tip.tipper_id === posterId && posterFirst ? t("jw.done.tippedNamed", { name: posterFirst, amount }) : t("jw.done.tipped", { amount });
      })()
    : null;
  if (!pay && !tipWords) return null;
  return (
    <div className="space-y-1" data-helper-done-pay="">
      {pay && <p data-helper-done-paid="" className="text-ds-14 font-semibold text-foreground">{pay}</p>}
      {tipWords && tip && (
        <Link to={`/tips/${tip.id}`} data-helper-done-tip="" className="block text-ds-13 font-semibold underline underline-offset-2 text-foreground">
          {tipWords}
        </Link>
      )}
    </div>
  );
}

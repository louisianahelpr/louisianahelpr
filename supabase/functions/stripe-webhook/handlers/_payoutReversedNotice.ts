// JOB-312: tell the Helpr when their job payout was reversed outside a card
// dispute. Before this, the job froze (reversal_hold) and only Slack heard; the
// Helpr saw money leave their Stripe balance and a bare "on hold" on Job done.
//
// Never throws: the ledger flip and the freeze already happened when this runs,
// and a retried webhook must not re-run a freeze over a notice failure.
import { insertNotifications } from "../../_shared/insertNotifications.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export const PAYOUT_REVERSED_TITLE_PREFIX = "Your pay for";

export function payoutReversedNotice(amountCents: number, jobTitle: string | null): { title: string; message: string } {
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Math.max(0, amountCents) / 100);
  const t = (jobTitle ?? "").trim();
  if (!t) {
    return {
      title: "Your pay for a job is on hold",
      message: `The ${usd} payout for your job was taken back, so our team is checking it. You don't need to do anything. We'll message you about it.`,
    };
  }
  return {
    title: `Your pay for "${t}" is on hold`,
    message: `The ${usd} payout for "${t}" was taken back, so our team is checking it. You don't need to do anything. We'll message you about it.`,
  };
}

export async function tellHelprPayoutReversed(
  supabase: Db,
  input: { helperId: string | null | undefined; jobId: string; amountCents: number },
): Promise<boolean> {
  const { helperId, jobId, amountCents } = input;
  if (!helperId) return false;
  try {
    const { data: job, error } = await supabase.from("jobs").select("title").eq("id", jobId).maybeSingle();
    if (error) console.error(`[transfer.reversed] could not read job ${jobId} title (sending without it): ${error.message}`);
    const { title, message } = payoutReversedNotice(amountCents, (job as { title?: string | null } | null)?.title ?? null);
    return await insertNotifications(supabase, {
      user_id: helperId,
      title,
      message,
      type: "financial_alerts",
      link: "/profile?tab=earnings",
      job_id: jobId,
    });
  } catch (e) {
    console.error("[transfer.reversed] Helpr notice failed", { message: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/**
 * Q2604 (Jobs audit 1102b row 18, 11-01 JA-49): the poster's "Withdraw offer" while an offer is out, so taking an
 * offer back no longer means cancelling the whole job. One confirm step, then rpc_poster_withdraw_offer
 * (20261102103429): the job reopens and the money stays with it (a held card stays held for whoever is hired next).
 *
 * Shown only while an offer is unanswered on a one-person job: a Hire's offer (accepted, a Helpr named, not
 * confirmed) or a direct offer / instant booking still pending. The server decides again under its lock and
 * refuses an Accept already capturing the card ("offer_being_accepted").
 *
 * Guard: src/test/posterWithdrawOffer.test.ts.
 */
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import type { RowAction } from "./JobPageActionRow";

export type WithdrawableJob = {
  id: string;
  status?: string | null;
  helper_id?: string | null;
  helper_confirmed_at?: string | null;
  is_group_job?: boolean | null;
  direct_offer_status?: string | null;
};

/** Is an offer out and unanswered on this one-person job (the server's own two cases)? */
export function offerIsOut(job: WithdrawableJob | null | undefined): boolean {
  if (!job || job.is_group_job) return false;
  if (job.status === "accepted") return !!job.helper_id && !job.helper_confirmed_at;
  return job.status === "open" && job.direct_offer_status === "pending";
}

/**
 * JOB-187 (audit 12-03): the server says whether the job is listed for everyone now ({kind, open_to_everyone},
 * 20261102103429). A job whose payment has not arrived stays unlisted, so it is never called "open" then (and, owner
 * 09-27, there is no "Finish paying" surface: it goes live when the money lands).
 */
export function withdrawnToast(data: unknown): string {
  const listed = (data as { open_to_everyone?: boolean } | null)?.open_to_everyone;
  return listed === false
    ? wordInLang("jp.wd.doneUnpaid", "Offer withdrawn. Your job opens to other Helprs once its payment arrives.")
    : wordInLang("jp.wd.done", "Offer withdrawn. Your job is open to other Helprs again.");
}

export function useWithdrawOffer(job: WithdrawableJob | null | undefined, helprFirst: string | null, onChanged: () => void): {
  action: RowAction | null;
  dialog: React.ReactNode;
} {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // JOB-178 (fix queue 1203 Q4-58): the confirm and its toasts in the poster's language (jp.wd.* in enJobPoster.ts).
  useLanguage();
  if (!job || !offerIsOut(job)) return { action: null, dialog: null };
  // The confirm's sentence starts with the name, so the fallback is capitalised.
  const who = helprFirst || wordInLang("jp.wd.yourHelpr", "Your Helpr");

  const withdraw = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("rpc_poster_withdraw_offer", { p_job_id: job.id });
      if (error) {
        // Before 20261102103429 reaches prod the function is missing: say so plainly (nothing changed).
        toast.error(isMissingRpcNamed(error, "rpc_poster_withdraw_offer")
          ? wordInLang("jp.wd.notReady", "Withdrawing an offer isn't ready yet. Your offer is still out; you can cancel the job instead.")
          : rpcErrorMessage("rpc_poster_withdraw_offer", error) ?? wordInLang("jp.wd.failed", "Your offer wasn't withdrawn. Try again."));
        return;
      }
      setOpen(false);
      toast(withdrawnToast(data));
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return {
    action: { key: "withdraw", label: wordInLang("jp.wd.action", "Withdraw offer"), go: () => setOpen(true), disabled: busy, danger: true },
    dialog: (
      <BrandConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={wordInLang("jp.wd.title", "Withdraw your offer?")}
        description={wordInLang("jp.wd.body", `${who} won't be able to accept it. Your job opens to other Helprs again, and your payment stays with the job.`, { name: who })}
        primaryLabel={wordInLang("jp.wd.action", "Withdraw offer")}
        primaryTone="sienna"
        primaryDisabled={busy}
        primaryHaptic="warning"
        onPrimary={(e) => {
          e.preventDefault();
          void withdraw();
        }}
        secondaryLabel={wordInLang("jp.wd.cancel", "Cancel")}
      />
    ),
  };
}

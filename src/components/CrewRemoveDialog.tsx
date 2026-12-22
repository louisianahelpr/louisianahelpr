import { useCallback, useEffect, useState } from "react";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Button } from "@/components/ui/button";
import { readCrewRemoveQuote, type CrewRemoveQuote } from "@/lib/crewRemoveQuote";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * JOB-503: the confirm step before a poster takes a Helpr off a crew. In the last 24 hours, once they accepted, it is
 * a late cancel: part of their share is theirs and the spot stays closed. The amount is the server's own, and it goes
 * back with the removal so nothing else can be charged.
 */
export function CrewRemoveDialog({
  jobId,
  slotId,
  name,
  accepted,
  onClose,
  onConfirm,
}: {
  jobId: string;
  slotId: string;
  name: string | null | undefined;
  /** They tapped Accept my spot (helper_confirmed_at); until then they only hold an offer. */
  accepted: boolean;
  onClose: () => void;
  /** The fee that was on screen, in cents; null on a database that has no late rule yet. */
  onConfirm: (feeCents: number | null) => void;
}) {
  const [quote, setQuote] = useState<CrewRemoveQuote | null | "failed" | "loading">("loading");
  const load = useCallback(() => {
    let live = true;
    setQuote("loading");
    readCrewRemoveQuote(jobId, slotId).then(
      (q) => { if (live) setQuote(q); },
      () => { if (live) setQuote("failed"); },
    );
    return () => { live = false; };
  }, [jobId, slotId]);
  useEffect(() => load(), [load]);

  const who = name || wordInLang("jw.crewRemoveWho", "This Helpr");
  const known = quote !== "loading" && quote !== "failed";
  const fee = known && quote ? quote.feeCents : 0;
  const amount = (fee / 100).toFixed(2);

  return (
    <BrandConfirmDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={wordInLang("jw.crewRemoveTitle", "Remove this Helpr?")}
      description={
        <>
          {accepted
            ? wordInLang("jw.crewRemoveAccepted", `${who} accepted this job and is holding the date. We tell them right away.`, { who })
            : wordInLang("jw.crewRemoveOffered", `${who} has your offer and hasn't accepted it yet. We tell them right away.`, { who })}{" "}
          {quote === "loading" && wordInLang("jw.crewRemoveChecking", "Checking if this costs anything...")}
          {known && fee === 0 && wordInLang("jw.crewRemoveFree", "It costs you nothing, and the spot opens for someone else.")}
        </>
      }
      callout={
        fee > 0
          ? {
              text: (
                <span data-crew-remove-fee="">
                  {wordInLang("jw.crewRemoveFee", `The job starts soon, so $${amount} of their share is theirs for their time. The spot stays closed, and the rest of that share comes back to you when the job is done.`, { amount })}
                  {quote && typeof quote === "object" && quote.strike && (
                    <> {wordInLang("jw.crewRemoveStrike", "It also counts as a late cancel on your account.")}</>
                  )}
                </span>
              ),
            }
          : undefined
      }
      primaryLabel={fee > 0
        ? wordInLang("jw.crewRemovePay", `Remove and pay $${amount}`, { amount })
        : wordInLang("jw.crewRemoveGo", "Remove Helpr")}
      primaryTone="sienna"
      primaryHaptic="warning"
      primaryDisabled={!known}
      onPrimary={() => { if (known) onConfirm(quote ? quote.feeCents : null); }}
      secondaryLabel={wordInLang("jw.crewRemoveKeep", "Keep them")}
    >
      {quote === "failed" ? (
        <div role="alert" className="space-y-2 text-ds-13 text-muted-foreground">
          <p>{wordInLang("jw.crewRemoveFailed", "We couldn't check if this costs anything, so nothing has changed.")}</p>
          <Button variant="outline" size="sm" onClick={() => { load(); }}>{wordInLang("jw.crewRemoveRetry", "Try again")}</Button>
        </div>
      ) : undefined}
    </BrandConfirmDialog>
  );
}

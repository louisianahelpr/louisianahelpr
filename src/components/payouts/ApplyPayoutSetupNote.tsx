import { usePayoutSetupBlock } from "@/hooks/usePayoutSetupPaused";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * Fix queue 12-03 Q3-24 (FTU-0366): the apply step's note for a member nobody has hired yet. The shared notice
 * (PayoutSetupPausedNotice) speaks to every entry point, sales included; inside a job application it says what this
 * step leads to: setup comes when they accept their first job. No ID mention here (the accept step explains it).
 * Same quiet card as the shared notice; nothing while setup is switched off for everyone (the shared notice's rule).
 */
export function ApplyPayoutSetupNote() {
  const block = usePayoutSetupBlock();
  if (block !== "needs_hire") return null;
  return (
    <div data-payout-quiet-note="" className="rounded-2xl px-4 py-3 text-ds-11 leading-snug text-muted-foreground" style={{ background: "hsl(var(--olivewood) / 0.05)" }}>
      <p role="status" data-payout-setup-paused="" data-payout-setup-block="needs_hire" className="min-w-0">
        {wordInLang("jh.ap.payoutLater", "When you accept your first job, you'll set up where to get paid.")}
      </p>
    </div>
  );
}

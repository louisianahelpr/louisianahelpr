import { useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { userFacingError } from "@/lib/userFacingError";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

/** What the link says after a tap, in its own place. */
const NUDGE_RESULT: Record<string, () => string> = {
  sent: () => wordInLang("jw.nudge.sent", "Nudge sent ✓"),
  too_soon: () => wordInLang("jw.nudge.too_soon", "You nudged them recently. You can nudge again 2 hours after the last one."),
  already_confirmed: () => wordInLang("jw.nudge.already_confirmed", "They've already confirmed"),
  not_booked: () => wordInLang("jw.nudge.not_booked", "This job isn't booked any more"),
  account_restricted: () => wordInLang("jw.nudge.account_restricted", "Your account is restricted, so nudges are off"),
  // JOB-247: the server refuses a nudge before the confirm window opens (the day before the job).
  not_open: () => wordInLang("jw.nudge.not_open", "You can nudge once confirming opens"),
};

/**
 * NUDGE (owner, 2026-10-08, answer 1: "helpr and poster can each nudge each
 * other so they can confirm"). A one-line link on the row's note line, shown
 * only while the OTHER side has not confirmed. nudge_confirm decides the rest
 * (once per 2 hours, only while it is owed).
 *
 * THE ANSWER IS SAID IN PLACE, NEVER BY TOAST (owner, 2026-10-08: "when i
 * click nudge it does nothing"): toastPolicy.ts suppresses every success and
 * info toast app-wide, so "Nudge sent" was never seen. After a tap the link is
 * replaced by what happened. Failures still toast (errors render).
 */
export function NudgeConfirmLink({ jobId, otherLabel, lead }: { jobId: string; otherLabel: string; /** The status words before " · Nudge", when the caller has a better line than "<other> hasn't confirmed yet". */ lead?: string }) {
  useLanguage(); // JOB-252: re-drawn in the reader's language
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  return (
    <p className="font-sans text-center text-ds-11" data-nudge-confirm="">
      <span style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{lead ?? wordInLang("jw.nudge.waiting", `${otherLabel} hasn't confirmed yet`, { name: otherLabel })} · </span>
      {result ? (
        <span className="font-semibold" data-nudge-result="" role="status" style={{ color: "hsl(var(--olivewood))" }}>
          {result}
        </span>
      ) : (
        <InlineTextButton
          disabled={busy}
          className="underline underline-offset-2 font-semibold"
          onClick={async (e) => {
            e.stopPropagation();
            setBusy(true);
            try {
              const { data, error } = await supabase.rpc("nudge_confirm", { p_job_id: jobId });
              if (error) throw error;
              setResult((NUDGE_RESULT[String(data)] ?? NUDGE_RESULT.sent)());
            } catch (err) {
              toast.error(rpcErrorMessage("nudge_confirm", err) ?? userFacingError(err, wordInLang("jw.nudge.failed", "Couldn’t send the nudge. Try again.")));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? wordInLang("jw.sending", "Sending…") : wordInLang("jw.nudge.do", "Nudge")}
        </InlineTextButton>
      )}
    </p>
  );
}

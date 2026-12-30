import { HandCoins } from "lucide-react";
import { JobActionChip } from "@/components/job-card/JobActionRow";
import { blocksNewAsk } from "@/lib/refundRequests";
import { wordInLang } from "@/lib/i18n/inLang";
import { useHelprCanReceiveRefund, useRefundRequest } from "./refundParts";

/**
 * Board 141: the poster's "Ask for a refund" on the job's row. Rendered only
 * where the switch is on and the job is one a request can be on
 * (canAskForRefund); it stands down while a request already waits on the
 * Helpr or on Helpr's decision (that request's state shows below the row,
 * RefundRequestPanel). The sheet it opens lives in the step's `dialogs` slot,
 * because the row's More panel unmounts this chip when it closes.
 *
 * JOB-454: it also waits for the Helpr's side of the switch and stays hidden
 * when the Helpr can't receive a request, so the poster never fills in the
 * form only to be refused (refund_request_helpr_not_enabled).
 */
export function RefundAskChip({ jobId, onOpen }: { jobId: string; onOpen: () => void }) {
  const { data: latest, isSuccess } = useRefundRequest(jobId, true);
  const { data: helprCanReceive } = useHelprCanReceiveRefund(jobId, true);
  if (!isSuccess || (latest && blocksNewAsk(latest)) || helprCanReceive !== true) return null;
  return (
    <JobActionChip
      icon={HandCoins}
      label={wordInLang("jw.refund.title", "Ask for a refund")}
      ariaLabel={wordInLang("jw.refund.askAria", "Ask for a refund — ask the Helpr for part or all of the money back")}
      tone="neutral"
      onClick={onOpen}
    />
  );
}

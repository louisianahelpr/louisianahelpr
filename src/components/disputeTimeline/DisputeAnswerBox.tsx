import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { cardCls, cardStyle } from "./DisputeDecisionCard";

const MAX_ANSWER = 1000;

/**
 * JOB-456 (audit 12-03): the poster's side, in words, on a dispute they did not file. Written through
 * rpc_answer_dispute (20261207105243), which allows only the job's poster, only while the dispute is open, and never
 * the person who filed it; the column is server-owned. Everyone else on the job reads it here. The Helpr's side on a
 * dispute the poster filed stays on the Helpr's card (jobs.dispute_helper_response).
 */
export function DisputeAnswerBox({
  jobId,
  canAnswer,
  answer,
  onSaved,
}: {
  jobId: string;
  /** The viewer is the poster, did not file this dispute, and it is open. */
  canAnswer: boolean;
  answer: string | null;
  onSaved: (answer: string) => void;
}) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState(answer ?? "");
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(answer ?? ""), [answer]);

  if (!canAnswer) {
    if (!answer) return null;
    return (
      <div className={cardCls} style={cardStyle} data-dispute-poster-answer="">
        <p className="font-sans text-ds-12 text-muted-foreground">{t("jw.dispute.posterSaid")}</p>
        <p className="font-sans mt-1 leading-snug text-ds-14 text-foreground">"{answer}"</p>
      </div>
    );
  }

  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc("rpc_answer_dispute", { _job_id: jobId, _text: text });
      if (error) {
        hapticError();
        if (isMissingRpcNamed(error, "rpc_answer_dispute")) {
          toast.error(t("jw.dispute.sideNotYet"));
          return;
        }
        const known = rpcErrorMessage("rpc_answer_dispute", error);
        if (!known) report(error, { tags: { source: "DisputeAnswerBox.send" }, context: { job_id: jobId } });
        toast.error(known ?? t("jw.dispute.sideFailed"));
        return;
      }
      hapticSuccess();
      toast.success(t("jw.dispute.sideSent"));
      onSaved(typeof data === "string" ? data : text);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-1.5 pt-1" data-dispute-answer-form="">
      <Label htmlFor={`dispute-answer-${jobId}`} className="font-sans text-ds-13 font-semibold text-foreground">
        {t("jw.dispute.yourSide")}
      </Label>
      <Textarea
        id={`dispute-answer-${jobId}`}
        placeholder={t("jw.dispute.yourSideHint")}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={3}
        maxLength={MAX_ANSWER}
        className="text-ds-13"
      />
      <Button type="button" size="sm" variant="outline" disabled={saving || !draft.trim() || draft.trim() === (answer ?? "")} onClick={() => void send()}>
        {saving ? t("jw.dispute.sending") : answer ? t("jw.dispute.updateSide") : t("jw.dispute.sendSide")}
      </Button>
    </div>
  );
}

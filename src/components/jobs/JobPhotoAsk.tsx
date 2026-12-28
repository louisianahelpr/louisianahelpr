/**
 * "Can your Helpr show these photos?" (PRO-01, audit 12-27). A photo taken on a job shows to nobody outside it until the
 * job's customer says yes here. Off to start with. Asked where they approve the work, and kept on the finished job's
 * page so the yes can be taken back at any time (set_my_job_photo_choice, 20261228061016). It saves on its own: it never
 * waits on, or holds up, releasing the pay. Draws nothing when there is nothing to ask (no after photo, not the
 * customer, or the database is a deploy behind).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { fetchMyJobPhotoChoice, jobPhotoChoiceKey, jobPhotoChoiceRefusal, setMyJobPhotoChoice } from "@/lib/jobPhotoChoice";
import { userFacingError } from "@/lib/userFacingError";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

export function JobPhotoAsk({ jobId, enabled = true, className = "" }: { jobId: string; enabled?: boolean; className?: string }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const { data: saved } = useQuery({ queryKey: jobPhotoChoiceKey(jobId), queryFn: () => fetchMyJobPhotoChoice(jobId), enabled: enabled && !!jobId });
  const [pending, setPending] = useState<boolean | null>(null);
  if (typeof saved !== "boolean") return null;
  const change = async (next: boolean) => {
    setPending(next);
    try {
      qc.setQueryData(jobPhotoChoiceKey(jobId), await setMyJobPhotoChoice(jobId, next));
    } catch (e) {
      toast.error(jobPhotoChoiceRefusal(e) ?? userFacingError(e, t("jw.photoAsk.failed")));
    } finally {
      setPending(null);
    }
  };
  return (
    <div data-job-photo-ask="" className={`flex items-start justify-between gap-3 rounded-2xl border border-border bg-card p-4 ${className}`}>
      <div className="min-w-0">
        <p className="font-sans text-ds-14 font-semibold leading-snug text-foreground">{t("jw.photoAsk.title")}</p>
        <p className="mt-1 font-sans text-ds-13 leading-snug text-muted-foreground">{t("jw.photoAsk.body")}</p>
      </div>
      <Switch className="mt-0.5" checked={pending ?? saved} disabled={pending !== null} onCheckedChange={(v) => void change(v)} aria-label={t("jw.photoAsk.title")} />
    </div>
  );
}

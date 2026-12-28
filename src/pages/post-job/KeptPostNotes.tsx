import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";
import { loadModule, untilReload } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";
import type { usePostJobForm } from "./usePostJobForm";

/**
 * What a poster is told about a post that was started and not paid (the rule is in unpaidPost.ts): the link's job is
 * gone, some of its photos did not come back, or its Declutter items are still off sale. On the page, where it stays;
 * these used to be a toast that was gone in seconds, or nothing at all.
 */
type Form = Pick<ReturnType<typeof usePostJobForm>, "linkProblem" | "retryJobLink" | "hasDraft" | "lostMedia" | "setFormPage" | "setStep" | "keptLinks">;

const NOTE = "flex flex-col items-start gap-1 rounded-ds-md border border-border bg-card px-4 py-3";
const WORDS = "font-sans text-ds-13 text-foreground";
const LINK = "h-auto min-h-11 px-0 font-sans text-ds-13 font-semibold text-[hsl(var(--bark))]";

/** JPO-20: a repost or "Finish posting" link whose job is gone or could not be read. */
export function LinkProblemNote({ form }: { form: Pick<Form, "linkProblem" | "retryJobLink" | "hasDraft"> }) {
  const { t } = useLanguage();
  if (!form.linkProblem) return null;
  const gone = form.linkProblem === "gone";
  return (
    <div className={NOTE} role="status" data-testid="post-link-problem">
      <p className={WORDS}>{t(!gone ? "postJob.kept.failed" : form.hasDraft ? "postJob.kept.goneDraft" : "postJob.kept.gone")}</p>
      {!gone && <Button type="button" variant="link" size="sm" className={LINK} onClick={form.retryJobLink}>{t("postJob.kept.retry")}</Button>}
    </div>
  );
}

/** JPO-04: photos or a video the post had and this page doesn't. */
export function LostMediaNote({ form }: { form: Pick<Form, "lostMedia" | "setFormPage" | "setStep"> }) {
  const { t } = useLanguage();
  const lost = form.lostMedia;
  if (!lost) return null;
  const words = lost.photos > 0 && lost.video
    ? t("postJob.kept.photosAndVideo")
    : lost.video ? t("postJob.kept.video") : lost.photos === 1 ? t("postJob.kept.photoOne") : t("postJob.kept.photoMany", { n: lost.photos });
  return (
    <div className={NOTE} role="status" data-testid="post-lost-media">
      <p className={WORDS}>{words}</p>
      <Button type="button" variant="link" size="sm" className={LINK} onClick={() => { form.setFormPage(2); form.setStep("form"); }}>{t("postJob.kept.add")}</Button>
    </div>
  );
}

const haulAway = () => loadModule(() => import("@/lib/declutter/haulAway"));

/** JPO-19: a haul-away that was not paid for. Its items stay off sale until it is, or until they are put back here. */
export function KeptDeclutterNote({ form }: { form: Pick<Form, "keptLinks"> }) {
  const kept = form.keptLinks;
  return kept && kept.itemIds.length > 0 ? <KeptHaulNote kept={kept} /> : null;
}

function KeptHaulNote({ kept }: { kept: NonNullable<Form["keptLinks"]> }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const n = kept.itemIds.length;
  const putBack = async () => {
    setBusy(true);
    try {
      const lib = (await haulAway()) ?? (await untilReload());
      // The unpaid job goes first, so its payment page can never be opened again for items that are back on sale.
      const left = (await lib.deleteNeverPaidHaulJob(kept.jobId)) ? await lib.undoHaulAwayForJob(kept.itemIds, kept.jobId) : n;
      if (left > 0) {
        toast.error(t("postJob.kept.backFailed"));
        return;
      }
      toast(t(n === 1 ? "postJob.kept.backOne" : "postJob.kept.backMany"));
      navigate("/declutter?view=mine");
    } catch (err) {
      report(err, { tags: { source: "KeptPostNotes.putBack" }, context: { job_id: kept.jobId } });
      toast.error(t("postJob.kept.backFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={NOTE} data-testid="post-kept-haul">
      <p className={WORDS}>{n === 1 ? t("postJob.kept.haulOne") : t("postJob.kept.haulMany", { n })}</p>
      <Button type="button" variant="link" size="sm" className={LINK} disabled={busy} onClick={() => void putBack()}>{t(busy ? "postJob.kept.puttingBack" : "postJob.kept.putBack")}</Button>
    </div>
  );
}

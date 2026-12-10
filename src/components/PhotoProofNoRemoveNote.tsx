import "@/lib/i18n/enJobWorking";
import { useLanguage } from "@/lib/i18n/language";

/**
 * JOB-273 (deep audit 12-03): the line above PhotoProof's Upload button. The server only ever adds proof photos
 * (trg_jobs_proof_arrays_only_grow), so the picked ones can be taken out with their X here and never after upload.
 */
export function PhotoProofNoRemoveNote() {
  const { t } = useLanguage();
  return <p className="font-sans text-ds-13 text-muted-foreground">{t("jw.proofNoRemove")}</p>;
}

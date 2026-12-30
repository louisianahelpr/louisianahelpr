/**
 * Job photos on the shareable profile (owner 11-05, share-profile H4). Visitors see the after photos a Helpr picked,
 * only once that job's customer said yes to it and nobody on the job turned sharing off (PRO-01, 20261228061016). On
 * your own page you pick them: "Show on my page" asks you to look the photo over first, and nothing shows until the yes.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { PhotoLightbox } from "@/components/dashboard/PhotoLightbox";
import { PhotoTileButton } from "@/components/ui/PhotoTileButton";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enYourPage";
import { kindWord } from "@/components/profile/publicProfile/profileBits";
import { wordInLang } from "@/lib/i18n/inLang";
import { signProofPhotoUrls } from "@/lib/proofPhotoStorage";
import { userFacingError } from "@/lib/userFacingError";
import {
  MY_JOB_PHOTOS_KEY,
  fetchMyJobPhotos,
  fetchPublicJobPhotos,
  jobPhotoMonth,
  jobPhotoUrl,
  publicJobPhotosKey,
  setJobPhotoShown,
} from "@/lib/profileLink/jobPhotos";

const caption = (category: string, month: string) => [kindWord(category), jobPhotoMonth(month)].filter(Boolean).join(" · ");

/** What a visitor sees: nothing at all when there are none (or the read fails; the rest of the page stands). */
export function PublicJobPhotos({ handle }: { handle: string }) {
  const q = useQuery({ queryKey: publicJobPhotosKey(handle), queryFn: () => fetchPublicJobPhotos(handle) });
  const [open, setOpen] = useState<number | null>(null);
  const photos = q.data ?? [];
  if (photos.length === 0) return null;
  return (
    // FTU-0226: below lg a plain panel like the page's other sections, with the same 16px heading and one name.
    <section className="rounded-2xl border border-border bg-card p-4 shadow-sm max-lg:rounded-none max-lg:border-0 max-lg:p-0" aria-labelledby="pp-job-photos" data-testid="pp-job-photos" data-pp-plain="">
      <h2 id="pp-job-photos" className="flex items-center gap-2 text-ds-16 font-semibold text-foreground">
        <Camera className="h-4 w-4 text-muted-foreground" aria-hidden /> {wordInLang("yp.photosFromJobs", "Photos from jobs")}
        <span className="text-ds-13 font-normal text-muted-foreground">{photos.length === 1 ? wordInLang("yp.photoOne", "1 photo") : wordInLang("yp.photoMany", "{n} photos", { n: photos.length })}</span>
      </h2>
      <ul className="mt-3 grid grid-cols-3 gap-1 sm:grid-cols-4 lg:grid-cols-6">
        {photos.map((ph, i) => (
          <li key={ph.id}>
            <PhotoTileButton onClick={() => setOpen(i)} aria-label={wordInLang("yp.openPhotoAria", "Open job photo {n} of {total}: {what}", { n: i + 1, total: photos.length, what: caption(ph.category, ph.month) })} className="w-full">
              <img loading="lazy" decoding="async" src={jobPhotoUrl(ph.id, 320)} alt="" className="h-full w-full object-cover" />
            </PhotoTileButton>
            {/* PRO-21: a third of a phone cut "Yard work · Nov 2026" to "Nov 2…", a day in November. The kind of work is in the button's name. */}
            <p className="mt-0.5 truncate text-ds-12 text-muted-foreground" data-pp-photo-month="">{jobPhotoMonth(ph.month)}</p>
          </li>
        ))}
      </ul>
      <PhotoLightbox photos={photos.map((ph) => jobPhotoUrl(ph.id, 1200))} lightboxIndex={open} setLightboxIndex={setOpen} />
    </section>
  );
}

/** Your own page: pick which of your job photos show. Hidden when you have none. */
export function MyJobPhotosPicker({ handle }: { handle: string }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const q = useQuery({
    queryKey: MY_JOB_PHOTOS_KEY,
    queryFn: async () => {
      const rows = await fetchMyJobPhotos();
      const urls = await signProofPhotoUrls(rows.map((r) => r.photo_path));
      return rows.map((r, i) => ({ ...r, url: urls[i] }));
    },
  });
  const [busy, setBusy] = useState<string | null>(null);
  // PRO-01: a photo is looked over (house number, faces, signs, plates) before it goes up.
  const [checking, setChecking] = useState<{ job_id: string; photo_path: string; url: string | null } | null>(null);
  const rows = (q.data ?? []).filter((r) => !!r.url);
  if (rows.length === 0) return null;
  const toggle = async (jobId: string, path: string, next: boolean) => {
    setBusy(path);
    try {
      await setJobPhotoShown(jobId, path, next);
      await Promise.all([qc.invalidateQueries({ queryKey: MY_JOB_PHOTOS_KEY }), qc.invalidateQueries({ queryKey: publicJobPhotosKey(handle) })]);
    } catch (e) {
      toast.error(userFacingError(e, t("yp.pick.failed")));
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="rounded-2xl border border-dashed border-border bg-card p-4" aria-labelledby="pp-my-job-photos" data-testid="pp-my-job-photos">
      <h2 id="pp-my-job-photos" className="text-ds-15 font-semibold text-foreground">{t("yp.pick.title")}</h2>
      <p className="mt-1 text-ds-13 text-muted-foreground">
        {t("yp.pick.lead")}
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 min-[900px]:grid-cols-4">
        {rows.map((r) => (
          <li key={`${r.job_id}:${r.photo_path}`} className="flex flex-col gap-1.5">
            <div className="aspect-square overflow-hidden rounded-ds-sm bg-muted">
              <img loading="lazy" decoding="async" src={r.url ?? undefined} alt="" className="h-full w-full object-cover" />
            </div>
            <p className="truncate text-ds-12 text-muted-foreground">{caption(r.category, r.month)}</p>
            <ToggleChip pressed={r.shown} disabled={busy === r.photo_path} onClick={() => (r.shown ? void toggle(r.job_id, r.photo_path, false) : setChecking({ job_id: r.job_id, photo_path: r.photo_path, url: r.url ?? null }))}
              aria-label={t("yp.pick.showAria", { photo: caption(r.category, r.month) })}>
              {t("yp.pick.show")}
            </ToggleChip>
            {r.shown && !r.consented && (
              <p className="text-ds-12 text-muted-foreground" data-testid="pp-job-photo-waiting">{t("yp.pick.waiting")}</p>
            )}
          </li>
        ))}
      </ul>
      <BrandConfirmDialog
        open={!!checking}
        onOpenChange={(o) => { if (!o) setChecking(null); }}
        title={t("yp.pick.checkTitle")}
        description={t("yp.pick.checkBody")}
        primaryLabel={t("yp.pick.checkYes")}
        onPrimary={() => { if (checking) void toggle(checking.job_id, checking.photo_path, true); }}
        secondaryLabel={t("yp.pick.checkNo")}
      >
        {checking?.url && <img src={checking.url} alt="" className="max-h-[50vh] w-full rounded-ds-sm object-contain" />}
      </BrandConfirmDialog>
    </section>
  );
}

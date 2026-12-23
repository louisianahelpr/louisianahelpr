import { useId } from "react";
import { Camera, X } from "lucide-react";
import { AddPhotoTile } from "@/components/ui/AddPhotoTile";
import { Button } from "@/components/ui/button";
import { FallbackImg } from "@/components/declutter/FallbackImg";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { Label } from "@/components/ui/label";
import { wordInLang } from "@/lib/i18n/inLang";
import { MAX_JOB_PHOTOS, useAddJobPhotos } from "@/pages/jobs/jobPage/useAddJobPhotos";

/**
 * FTU-0256: Edit job's Photos row. Post a job took photos and Edit job had no way to add or remove one. Drawn only
 * while nobody is booked (the database locks `photos` after that). Each change saves right away, like the job page's
 * "Add a photo"; "Save changes" is for the fields, and the hint says so.
 */
export function EditJobPhotos({ jobId, existing }: { jobId: string; existing: string[] | null | undefined }) {
  const inputId = useId();
  const { photos, add, remove, busy } = useAddJobPhotos(jobId, existing);
  const label = wordInLang("ej.jobPhotos", "Photos");
  return (
    <div className="space-y-1.5" data-edit-job-photos="">
      <Label className="text-ds-14 font-sans font-semibold text-foreground">{label}</Label>
      <ul className="flex flex-wrap gap-2" aria-label={label}>
        {photos.map((url, i) => (
          <li key={url} className="relative w-20">
            <FallbackImg src={url} fallback={<div className="h-20 w-full rounded-xl bg-photo-empty" aria-hidden />} alt={wordInLang("ej.jobPhotoN", `Job photo ${i + 1}`, { n: i + 1 })} className="h-20 w-full rounded-xl bg-photo-empty object-cover" />
            <Button type="button" variant="ghost" size="iconCompact" aria-label={wordInLang("ej.jobPhotoRemove", `Remove photo ${i + 1}`, { n: i + 1 })} disabled={busy}
              className="absolute -right-2 -top-2 [&_svg]:size-4" onClick={() => void remove(url)}>
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow" aria-hidden>
                <X className="h-4 w-4" />
              </span>
            </Button>
          </li>
        ))}
        {photos.length < MAX_JOB_PHOTOS && (
          <li>
            <HiddenFileInput id={inputId} accept="image/jpeg,image/png,image/webp,image/gif" multiple tabIndex={-1} disabled={busy}
              onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) void add(files); }} />
            <AddPhotoTile disabled={busy} onClick={() => document.getElementById(inputId)?.click()}
              className="gap-1 text-ds-12 font-semibold text-[hsl(var(--bark))] dark:text-foreground">
              <Camera className="h-5 w-5" aria-hidden />
              {busy ? wordInLang("ej.saving", "Saving…") : wordInLang("ej.jobPhotoAdd", "Add photo")}
            </AddPhotoTile>
          </li>
        )}
      </ul>
      <p className="text-ds-12 text-muted-foreground">{wordInLang("ej.jobPhotosHint", `Up to ${MAX_JOB_PHOTOS}. Photos save right away.`, { n: MAX_JOB_PHOTOS })}</p>
    </div>
  );
}

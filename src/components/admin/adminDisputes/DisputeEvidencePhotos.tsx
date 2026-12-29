import { useProofPhotoUrls, PENDING_PHOTO_SRC } from "@/hooks/useProofPhotoUrls";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { useCrewSides, withReportPhotos } from "@/components/job-card/crewSidesData";
import { partitionEvidenceUrls } from "@/lib/evidenceUrl";

/**
 * A crew's case. A report about one member keeps its photos beside the words (crew_dispute_sides.report_photos,
 * 20261229040221), not on the dispute the whole crew reads, so the admin's card adds them here.
 */
export function CrewEvidencePhotos({ jobId, onDispute }: { jobId: string; onDispute: string[] }) {
  const sides = useCrewSides(jobId, true);
  const { trusted, withheld } = partitionEvidenceUrls(withReportPhotos(onDispute, sides.data));
  return (
    <>
      <DisputeEvidencePhotos trusted={trusted} withheld={withheld} />
      {sides.isError && (
        <>
          <ReportErrorScreen source="CrewEvidencePhotos" title="Report photos failed to load" />
          <p role="alert" className="text-ds-12 text-destructive-ink">Couldn’t load the photos in the report about a crew member. Refresh to try again.</p>
        </>
      )}
    </>
  );
}

/** The dispute's evidence photos, from DisputeCard (its size limit). `trusted` and `withheld` are partitionEvidenceUrls' answer. */
export function DisputeEvidencePhotos({ trusted, withheld }: { trusted: string[]; withheld: number }) {
  // Evidence is STORED as a storage path; the renderable URL is minted here,
  // for the ten minutes this card is open. Same length and order as
  // `trusted`, so the two zip. A legacy full URL still resolves.
  const evidenceSrcs = useProofPhotoUrls(trusted);
  const { open: openEvidence, viewer: evidenceViewer } = useInAppPhotoViewer(evidenceSrcs, evidenceSrcs.map((_, i) => `Evidence photo ${i + 1}`));
  if (trusted.length + withheld === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-ds-11 font-medium text-muted-foreground">Evidence photos:</p>
      {/* Only this project's signed proof-photo URLs render as a link or
          image; anything else a party stored is counted, never loaded. */}
      {withheld > 0 && (
        <p className="text-ds-11 text-muted-foreground">
          {withheld} attachment{withheld === 1 ? "" : "s"} not shown (not an uploaded photo).
        </p>
      )}
      <div className="flex gap-2 flex-wrap">
        {trusted.map((_, i) => {
          const src = evidenceSrcs[i];
          return (
            <PhotoOpenButton key={i} disabled={!src} aria-label={`Open evidence photo ${i + 1}`} onClick={() => openEvidence(i)} className="block w-20 h-20 rounded-ds-sm overflow-hidden border border-border hover:border-primary transition-colors disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <img loading="lazy" decoding="async" src={src ?? PENDING_PHOTO_SRC} alt={`Evidence ${i + 1}`} className="w-full h-full object-cover" />
            </PhotoOpenButton>
          );
        })}
        {evidenceViewer}
      </div>
    </div>
  );
}

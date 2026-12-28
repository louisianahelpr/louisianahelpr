import { useProofPhotoUrls, PENDING_PHOTO_SRC } from "@/hooks/useProofPhotoUrls";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { partitionEvidenceUrls } from "@/lib/evidenceUrl";
import type { DisputedJob, DisputeRecord } from "./types";

/** "Dec 2, 1:52 PM", Louisiana time: when it happened where it happened, whatever machine the admin is on. */
const at = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * JOB-580 (audit 12-21): the admin split the money without the app's own proof. What it already recorded: on the way,
 * arrived (and whether the location check passed), marked done, and the Helpr's after photos.
 */
export function DisputeAppRecord({ job }: { job: DisputedJob }) {
  const photos = partitionEvidenceUrls(job.proof_after_urls ?? []).trusted;
  const srcs = useProofPhotoUrls(photos);
  const { open, viewer } = useInAppPhotoViewer(srcs, srcs.map((_, i) => `After photo ${i + 1}`));
  // JWO-23: a crew's steps are each member's own (CrewDecision shows them); the job row's say nothing about anybody.
  const steps = job.is_group_job ? ["A crew: each Helpr's arrival, photos and done are under Decide Outcome"] : [
    job.helper_on_the_way_at ? `On the way ${at(job.helper_on_the_way_at)}` : "No on the way tap",
    job.helper_arrived_at
      ? `Arrived ${at(job.helper_arrived_at)} (${job.helper_arrival_verified_at ? "location checked" : "location not checked"})`
      : "No arrival",
    job.poster_confirmed_arrival_at ? `Poster confirmed arrival ${at(job.poster_confirmed_arrival_at)}` : null,
    job.helper_completed_at ? `Marked done ${at(job.helper_completed_at)}` : "Not marked done",
    photos.length === 0 ? "No after photos" : `${photos.length} after photo${photos.length === 1 ? "" : "s"}`,
  ].filter(Boolean);
  return (
    <div className="p-3 rounded-ds-sm bg-muted/40 border border-border space-y-2" data-dispute-app-record="">
      <p className="text-ds-13 text-foreground font-medium">What the app recorded</p>
      <p className="text-ds-11 text-muted-foreground">{steps.join(" · ")}</p>
      {photos.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {photos.map((_, i) => (
            <PhotoOpenButton key={i} disabled={!srcs[i]} aria-label={`Open after photo ${i + 1}`} onClick={() => open(i)} className="block w-20 h-20 rounded-ds-sm overflow-hidden border border-border">
              <img loading="lazy" decoding="async" src={srcs[i] ?? PENDING_PHOTO_SRC} alt={`After ${i + 1}`} className="w-full h-full object-cover" />
            </PhotoOpenButton>
          ))}
          {viewer}
        </div>
      )}
      {/* Staff read a chat only where a message was reported (owner, message audit 10-30 M1), so this leads there. */}
      <p className="text-ds-11 text-muted-foreground">
        <a className="font-semibold text-primary underline" href={`/admin?view=jobs&job=${encodeURIComponent(job.id)}`}>Open in Jobs</a>
        {" · "}
        <a className="font-semibold text-primary underline" href="/admin?view=reports">See reported messages</a>
        {" (the rest of their chat is private)"}
      </p>
    </div>
  );
}

function Side({ label, words }: { label: string; words: string }) {
  return (
    <div className="p-3 rounded-ds-sm bg-muted/40 border border-border">
      <p className="text-ds-13 text-foreground font-medium">{label}</p>
      <p className="text-ds-11 text-muted-foreground mt-1 break-words">"{words}"</p>
    </div>
  );
}

/** Each side's answer, and while the dispute is open, whose answer it still waits on and since when. */
export function DisputeSides({ job, record, posterName, helperName }: {
  job: DisputedJob; record: DisputeRecord | undefined; posterName: string; helperName: string | null | undefined;
}) {
  const filedBy = record?.opener_id ?? job.disputed_by;
  const asked = record?.created_at ?? job.disputed_at;
  const open = job.status === "disputed" && !record?.decided_at;
  // The side that filed gave its reason above; only the other one was asked.
  const waitingOn = !open || !filedBy || !asked ? null
    : filedBy === job.customer_id ? (job.helper_id && !job.dispute_helper_response ? helperName || "the Helpr" : null)
    : !record?.poster_answer ? posterName || "the poster" : null;
  return (
    <>
      {record?.poster_answer && <Side label="Poster's side" words={record.poster_answer} />}
      {job.dispute_helper_response && <Side label="Helpr's answer" words={job.dispute_helper_response} />}
      {waitingOn && asked && (
        <p className="text-ds-11 text-muted-foreground">Waiting on {waitingOn}'s side. Asked {at(asked)}.</p>
      )}
    </>
  );
}

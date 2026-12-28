/**
 * JOB VISITS on the job page (owner 2026-12-09): a Helpr asks to see the job before quoting or applying, and the poster
 * answers. Lazy-loaded by JobPage (never in the first paint); it reads get_job_visits once the page is up.
 *
 *   Helpr side (anyone not the poster, on an open job they are not hired on):
 *     no visit / an ended one -> "Ask to see the job first" (1-3 times and a note, VisitTimesSheet)
 *     requested               -> the times asked, waiting on the poster, Cancel request
 *     suggested               -> the poster's time: Can't make it | Accept time
 *     accepted                -> the day, the street address (only now), Cancel visit | Message <poster>
 *   Poster side (their open job): each live visit
 *     requested               -> the Helpr's times (pick one) and note: Suggest another time | Accept; Decline
 *     suggested               -> waiting on the Helpr, Cancel
 *     accepted                -> the day: Cancel visit | Message <Helpr>
 * Copy names people and what happens next, never a role (every account posts and does jobs).
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { queryKeys } from "@/lib/queryKeys";
import { mapsSearchUrl } from "@/lib/mapsLink";
import { hapticError } from "@/lib/haptics";
import { userFacingError } from "@/lib/userFacingError";
import {
  ACTIVE_VISIT, ASK_TO_SEE_LABEL, answerJobVisit, cancelJobVisit, fetchJobVisits, myVisit, requestJobVisit,
  VISIT_GENERIC_ERROR, type JobVisit,
} from "@/lib/jobVisits";
import { VisitTimesSheet, visitDays, type VisitJobDays } from "./VisitTimesSheet";

const CARD = "rounded-2xl border border-border bg-card p-4";

const jobVisitsKey = (jobId: string) => [...queryKeys.jobs.all, "job-visits", jobId] as const;

export interface JobVisitPanelProps {
  jobId: string;
  userId: string;
  side: "poster" | "helpr";
  /** "Dana": the poster's first name, for the Helpr's words. */
  posterFirst?: string | null;
  /** The job's days and start: a visit is always before them. */
  job?: VisitJobDays;
}

export default function JobVisitPanel({ jobId, userId, side, posterFirst, job }: JobVisitPanelProps) {
  const visits = useQuery({ queryKey: jobVisitsKey(jobId), queryFn: () => fetchJobVisits(jobId), staleTime: 30_000 });
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: jobVisitsKey(jobId) });
  // A failed read hides the panel: the page works without it, and Apply stays the way on.
  if (visits.isPending || visits.isError) return null;
  if (side === "helpr") return <HelprVisit jobId={jobId} visit={myVisit(visits.data, userId)} posterFirst={posterFirst ?? null} job={job} onChanged={refresh} />;
  const live = visits.data.filter((v) => ACTIVE_VISIT.has(v.status));
  if (live.length === 0) return null;
  return (
    <section aria-label="Visits to see the job" data-job-visits="poster" className="space-y-3">
      {live.map((v) => <PosterVisit key={v.id} visit={v} jobId={jobId} job={job} onChanged={refresh} />)}
    </section>
  );
}

/** Run a visit call, say what happened, re-read. Errors are already in plain words (JOB_VISIT_RPC_ERROR_COPY). */
function useVisitAction(onChanged: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, call: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await call();
      toast(done);
    } catch (e) {
      hapticError();
      // The lib already turned the server's code into our copy (JOB_VISIT_RPC_ERROR_COPY); anything else gets the fallback.
      toast.error(userFacingError(e, VISIT_GENERIC_ERROR));
    } finally {
      setBusy(null);
      onChanged();
    }
  };
  return { busy, run };
}

function TimesList({ visit }: { visit: JobVisit }) {
  return (
    <ul data-visit-times="" className="mt-1 space-y-0.5 text-ds-14">
      {visit.slots.map((s) => <li key={s.at}>{s.label}</li>)}
    </ul>
  );
}

function CancelConfirm({ open, onOpenChange, onYes, busy }: { open: boolean; onOpenChange: (o: boolean) => void; onYes: () => void; busy: boolean }) {
  return (
    <BrandConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Cancel this visit?"
      description="We'll let the other person know."
      primaryLabel={busy ? "Cancelling…" : "Cancel visit"}
      primaryDisabled={busy}
      onPrimary={(e) => { e.preventDefault(); onYes(); }}
      secondaryLabel="Keep it"
    />
  );
}

function HelprVisit({ jobId, visit, posterFirst, job, onChanged }: { jobId: string; visit: JobVisit | null; posterFirst: string | null; job?: VisitJobDays; onChanged: () => void }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { busy, run } = useVisitAction(onChanged);
  const them = visit?.poster_first || posterFirst || "the person who posted it";
  const live = !!visit && ACTIVE_VISIT.has(visit.status);

  const askSheet = (
    <VisitTimesSheet
      job={job}
      open={asking}
      onOpenChange={setAsking}
      title="Ask to see the job"
      intro={`Pick up to 3 times you could come look. ${posterFirst || "They"} picks one, suggests another, or says no. You'll see the address once they say yes.`}
      max={3}
      withNote
      sendLabel={`Send to ${posterFirst || "them"}`}
      onSend={async (slots, note) => {
        await requestJobVisit(jobId, slots, note);
        toast(`Sent. ${posterFirst || "They"}'ll pick a time.`);
        onChanged();
      }}
    />
  );

  if (!live) {
    // No visit yet, or the last one ended (declined, cancelled, closed): ask (again), with why it ended.
    const ended = visit?.status === "declined" ? `${them} can't do a visit. You can still apply or ask again.`
      : visit?.status === "cancelled" ? "Your last visit was cancelled."
      : null;
    return (
      <div data-job-visits="helpr" data-visit-status={visit?.status ?? "none"} className="space-y-2">
        {ended && <p className="text-ds-13 text-muted-foreground">{ended}</p>}
        {/* Nothing to ask for once no day is left before the job. */}
        {visitDays(job, new Date()).length > 0 && (
          <Button type="button" variant="outline" size="lg" className="w-full rounded-full text-ds-16" onClick={() => setAsking(true)}>
            <CalendarClock className="mr-2 h-4 w-4" aria-hidden />
            {ASK_TO_SEE_LABEL}
          </Button>
        )}
        {askSheet}
      </div>
    );
  }

  const cancel = () => void run("cancel", () => cancelJobVisit(visit.id), "Visit cancelled.").then(() => setConfirmCancel(false));
  return (
    <section aria-label="Your visit to see the job" data-job-visits="helpr" data-visit-status={visit.status} className={`${CARD} space-y-3`}>
      {visit.status === "requested" && (
        <>
          <div>
            <p className="text-ds-15 font-semibold">You asked to see the job</p>
            <p className="text-ds-13 text-muted-foreground">Waiting on {them} to pick a time.</p>
            <TimesList visit={visit} />
          </div>
          <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setConfirmCancel(true)}>Cancel request</Button>
        </>
      )}
      {visit.status === "suggested" && (
        <>
          <div>
            <p className="text-ds-15 font-semibold">{them} suggested a time</p>
            <p className="text-ds-14">{visit.suggested_label}</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1 rounded-full" disabled={busy !== null}
              onClick={() => void run("decline", () => answerJobVisit(visit.id, "decline"), "Sent.")}>Can't make it</Button>
            <Button type="button" variant="primary" className="flex-1 rounded-full" disabled={busy !== null}
              onClick={() => void run("accept", () => answerJobVisit(visit.id, "accept"), "Visit set.")}>Accept time</Button>
          </div>
        </>
      )}
      {visit.status === "accepted" && (
        <>
          <div>
            <p className="text-ds-15 font-semibold">Visit set: {visit.visit_label}</p>
            {visit.address && (
              <p data-visit-address="" className="mt-1 text-ds-14">
                <a href={mapsSearchUrl(visit.address)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{visit.address}</a>
              </p>
            )}
            <p className="mt-1 text-ds-13 text-muted-foreground">After the visit you can apply or quote as usual.</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1 rounded-full" disabled={busy !== null} onClick={() => setConfirmCancel(true)}>Cancel visit</Button>
            <Button type="button" variant="primary" className="flex-1 rounded-full"
              onClick={() => { if (visit.poster_id) navigate(`/messages?jobId=${encodeURIComponent(jobId)}&userId=${visit.poster_id}`); }}>Message {them}</Button>
          </div>
        </>
      )}
      <CancelConfirm open={confirmCancel} onOpenChange={setConfirmCancel} onYes={cancel} busy={busy === "cancel"} />
    </section>
  );
}

function PosterVisit({ visit, jobId, job, onChanged }: { visit: JobVisit; jobId: string; job?: VisitJobDays; onChanged: () => void }) {
  const navigate = useNavigate();
  const [pick, setPick] = useState<string | null>(visit.slots.length === 1 ? visit.slots[0].local : null);
  const [suggesting, setSuggesting] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { busy, run } = useVisitAction(onChanged);
  const name = visit.helper_first;
  const cancel = () => void run("cancel", () => cancelJobVisit(visit.id), "Visit cancelled.").then(() => setConfirmCancel(false));

  return (
    <div data-visit-id={visit.id} data-visit-status={visit.status} className={`${CARD} space-y-3`}>
      {visit.status === "requested" && (
        <>
          <div>
            <p className="text-ds-15 font-semibold">{name} wants to see the job</p>
            <p className="text-ds-13 text-muted-foreground">Pick a time that works, suggest another, or say no. They see the address only once you say yes.</p>
          </div>
          {visit.note && <p data-visit-note="" className="break-words text-ds-14">"{visit.note}"</p>}
          <div role="radiogroup" aria-label={`Times ${name} can come`} className="flex flex-wrap gap-2">
            {visit.slots.map((s) => (
              <ChoicePill key={s.at} selected={pick === s.local} onClick={() => setPick(s.local)}>{s.label}</ChoicePill>
            ))}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1 rounded-full" disabled={busy !== null} onClick={() => setSuggesting(true)}>Suggest a time</Button>
            <Button type="button" variant="primary" className="flex-1 rounded-full" disabled={busy !== null || !pick}
              onClick={() => pick && void run("accept", () => answerJobVisit(visit.id, "accept", pick), `Visit set. ${name} can see the address now.`)}>Accept</Button>
          </div>
          <Button type="button" variant="link" size="sm" className="px-0" disabled={busy !== null}
            onClick={() => void run("decline", () => answerJobVisit(visit.id, "decline"), "Declined.")}>Say no to a visit</Button>
          <VisitTimesSheet
            job={job}
            open={suggesting}
            onOpenChange={setSuggesting}
            title="Suggest a time"
            intro={`${name} can accept it or say no.`}
            max={1}
            withNote={false}
            sendLabel={`Send to ${name}`}
            onSend={async (slots) => {
              await answerJobVisit(visit.id, "suggest", slots[0]);
              toast(`Sent. ${name} will answer.`);
              onChanged();
            }}
          />
        </>
      )}
      {visit.status === "suggested" && (
        <>
          <div>
            <p className="text-ds-15 font-semibold">Waiting on {name}</p>
            <p className="text-ds-13 text-muted-foreground">You suggested {visit.suggested_label}.</p>
          </div>
          <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setConfirmCancel(true)}>Cancel visit</Button>
        </>
      )}
      {visit.status === "accepted" && (
        <>
          <div>
            <p className="text-ds-15 font-semibold">{name} comes to see the job</p>
            <p className="text-ds-14">{visit.visit_label}</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1 rounded-full" disabled={busy !== null} onClick={() => setConfirmCancel(true)}>Cancel visit</Button>
            <Button type="button" variant="primary" className="flex-1 rounded-full"
              onClick={() => { if (visit.helper_id) navigate(`/messages?jobId=${encodeURIComponent(jobId)}&userId=${visit.helper_id}`); }}>Message {name}</Button>
          </div>
        </>
      )}
      <CancelConfirm open={confirmCancel} onOpenChange={setConfirmCancel} onYes={cancel} busy={busy === "cancel"} />
    </div>
  );
}

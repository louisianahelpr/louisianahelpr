/**
 * /rentals/requests/:id — one repair request, for both sides. The record (Q46)
 * shows every date, and every state is worded for the person reading it
 * (HOM-45). The landlord approves (then posts the pre-filled job and pays,
 * Q39), takes care of it themselves, or says no with a reason the tenant sees;
 * an approved request with no job can still be turned down or marked done
 * (HOM-14). The tenant takes back an unanswered request, answers a visit time
 * (HOM-35) and says whether it was fixed (Q42), with or without a job (HOM-15).
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/ui/ErrorState";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAgeGate } from "@/hooks/useAgeGate";
import { answerFixed, approveRequest, cancelRequestJob, closeRequest, confirmVisit, declineRequest, declineVisit, fetchRequest, fetchRequestJobState, fetchRequestPhotos, readTold, signedFileUrl, withdrawRequest, type MaintenancePhoto } from "@/lib/rentals/api";
import { DECLINE_REASON_LABEL, categoryLabel, declineReasonLabel, homeName, rentalsErrorMessage, requestStatusLabel, urgencyLabel, type DeclineReason, type HomeSide } from "@/lib/rentals/copy";
import { confirmConsequential } from "@/lib/toastPolicy";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { EmergencyDetailsForm, EmergencyToldCard } from "./EmergencyReport";
import { HomeChatButton } from "./HomeChatButton";
import { HomeTalkFromLink } from "./listings/HomeTalk";
import { RentalsCard, fmtDate } from "./rentalsUi";
import RequestJobPhotos from "./RequestJobPhotos";
import { MaintenanceRequestSkeleton, MaintenanceRequestUnavailable, isRequestId } from "./RentalsSkeletons";

/** The tenant's photos: small here, and each opens full size in the app's own viewer (HOM-29). */
function RequestPhotos({ photos }: { photos: MaintenancePhoto[] }) {
  const paths = photos.map((p) => p.storage_path);
  const key = paths.join("\n");
  // "" = could not be opened.
  const [urls, setUrls] = useState<(string | null)[]>([]);
  useEffect(() => {
    let live = true;
    const list = key.split("\n");
    setUrls(list.map(() => null));
    list.forEach((path, i) => {
      signedFileUrl(path).then((u) => u, () => "").then((u) => {
        if (live) setUrls((cur) => cur.map((x, j) => (j === i ? u : x)));
      });
    });
    return () => {
      live = false;
    };
  }, [key]);
  const isVideo = (path: string) => /\.(mp4|mov)$/i.test(path);
  const { open, viewer } = useInAppPhotoViewer(urls.map((u, i) => (u && !isVideo(paths[i] ?? "") ? u : null)), paths.map((_, i) => t("hm.rq.photoN", { n: i + 1 })));
  return (
    <div className="flex flex-wrap gap-2">
      {paths.map((path, i) => {
        const url = urls[i];
        if (url === "") return <span key={path} className="text-xs text-muted-foreground">{t("hm.rq.photoGone")}</span>;
        if (!url) return <span key={path} className="block h-24 w-24 rounded-lg bg-muted" aria-hidden />;
        return isVideo(path) ? (
          <video key={path} src={url} controls className="h-24 w-24 rounded-lg object-cover" />
        ) : (
          <PhotoOpenButton key={path} className="block h-24 w-24 overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("hm.rq.openPhoto", { n: i + 1 })} onClick={() => open(i)}>
            <img src={url} alt={t("hm.rq.photoN", { n: i + 1 })} className="h-full w-full object-cover" onError={() => setUrls((cur) => cur.map((x, j) => (j === i ? "" : x)))} />
          </PhotoOpenButton>
        );
      })}
      {viewer}
    </div>
  );
}

/** What is happening with an approved repair's job, for the tenant. */
function jobLine(booking: string, jobStatus: string | null): string {
  if (booking !== "booked") return t("hm.rq.job.notYet");
  if (jobStatus === "pending_approval" || jobStatus === "completed") return t("hm.rq.job.done");
  if (jobStatus === "in_progress" || jobStatus === "revision_requested") return t("hm.rq.job.working");
  return t("hm.rq.job.booked");
}

/** The landlord's no, or "I'll do it myself", with the reason the tenant sees (Q46). */
function DeclineForm({ pending, onSend }: { pending: boolean; onSend: (reason: DeclineReason, text: string) => void }) {
  const [reason, setReason] = useState<DeclineReason | "">("");
  const [reasonText, setReasonText] = useState("");
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium mb-1">{t("hm.rq.orSay")}</legend>
      {(Object.keys(DECLINE_REASON_LABEL) as DeclineReason[]).map((k) => (
        <label key={k} className="flex min-h-11 items-center gap-2 text-sm">
          <input type="radio" className="h-4 w-4 min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }} name="decline-reason" checked={reason === k} onChange={() => setReason(k)} />
          {declineReasonLabel(k)}
        </label>
      ))}
      <Textarea
        rows={2}
        maxLength={500}
        aria-label={t("hm.rq.reasonDetails")}
        placeholder={reason === "other" ? t("hm.rq.explain") : t("hm.rq.addDetails")}
        value={reasonText}
        onChange={(e) => setReasonText(e.target.value)}
      />
      <Button type="button" size="sm" variant="outline" disabled={!reason || pending} onClick={() => reason && onSend(reason, reasonText)}>
        {t("hm.rq.sendAnswer")}
      </Button>
    </fieldset>
  );
}

export default function MaintenanceRequestView() {
  useLanguage();
  const { id = "" } = useParams();
  const { user } = useCurrentUser();
  const uid = user?.id ?? "";
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Q1586(c): Post a Job is greyed out under 18 (the server refuses a property to a minor anyway).
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  const [note, setNote] = useState("");
  const [visitNote, setVisitNote] = useState("");
  const [refusingVisit, setRefusingVisit] = useState(false);
  const [changing, setChanging] = useState(false);
  const [sayingNo, setSayingNo] = useState(false);

  // A link that cannot name a request never queries (the database would answer
  // a malformed id with an error, read as "something went wrong").
  const validId = isRequestId(id);
  const q = useQuery({
    queryKey: ["rentals-request", id],
    enabled: validId && !!uid,
    queryFn: async () => ({ r: await fetchRequest(id), photos: await fetchRequestPhotos(id), job: await fetchRequestJobState(id) }),
  });
  const done = () => {
    setChanging(false);
    setSayingNo(false);
    setRefusingVisit(false);
    setNote("");
    setVisitNote("");
    void qc.invalidateQueries({ queryKey: ["rentals-home"] });
    void qc.invalidateQueries({ queryKey: ["rentals-request-job", id] });
    return qc.invalidateQueries({ queryKey: ["rentals-request", id] });
  };
  // HOM-24: the answer goes to the other person, so it is confirmed out loud (toastPolicy).
  const told = (words: string) => () => {
    confirmConsequential(words);
    return done();
  };
  const onError = (e: unknown) => toast.error(rentalsErrorMessage(e));
  const approve = useMutation({ mutationFn: () => approveRequest(id), onSuccess: told(t("hm.rq.told.tenant")), onError });
  const decline = useMutation({ mutationFn: ({ reason, text }: { reason: DeclineReason; text: string }) => declineRequest(id, reason, text), onSuccess: told(t("hm.rq.told.tenant")), onError });
  const close = useMutation({ mutationFn: () => closeRequest(id), onSuccess: told(t("hm.rq.told.tenant")), onError });
  const withdraw = useMutation({ mutationFn: () => withdrawRequest(id), onSuccess: done, onError });
  const fixed = useMutation({ mutationFn: (yes: boolean) => answerFixed(id, yes, note), onSuccess: told(t("hm.rq.told.landlord")), onError });
  const cancelJob = useMutation({ mutationFn: () => cancelRequestJob(id), onSuccess: done, onError });
  // The exact time on screen is sent: the server refuses it if the Helpr changed it since (visit_time_changed).
  const okVisit = useMutation({ mutationFn: (at: string) => confirmVisit(id, at), onSuccess: told(t("hm.rq.told.helpr")), onError });
  const noVisit = useMutation({ mutationFn: (at: string) => declineVisit(id, at, visitNote), onSuccess: told(t("hm.rq.told.helpr")), onError });

  const title = t("hm.req.formLabel");
  if (!validId) return <MaintenanceRequestUnavailable />;
  if (q.isError) return <AppPage title={title} backTo="/rentals"><ErrorState onRetry={() => q.refetch()} /></AppPage>;
  if (!q.data) return <MaintenanceRequestSkeleton />;
  const r = q.data.r;
  if (!r) return <MaintenanceRequestUnavailable />;

  const isLandlord = r.landlord_id === uid;
  const isTenant = r.tenant_id === uid;
  const side: HomeSide = isLandlord ? "landlord" : "tenant";
  // The link is written before payment: only a FUNDED job is "booked"
  // (rentals_request_job_state; lh-money-escrow review #1).
  const job = q.data.job;
  const workStarted = job.booking === "booked" && ["in_progress", "pending_approval", "completed", "revision_requested", "disputed"].includes(job.jobStatus ?? "");
  // Visit time (owner Q41): the hired Helpr's offer, shown only while it is for the request's current, booked job.
  const visitJob = job.booking === "booked" && r.visit_job_id != null && r.visit_job_id === r.job_id;
  const visitAt = visitJob ? r.visit_proposed_for : null;
  const mayAnswerFixed = isTenant && ((r.status === "approved" && workStarted) || r.status === "landlord_handling" || r.status === "done");
  const answered = r.tenant_answered_at != null;
  // Approved, nothing booked, paid or being paid: the landlord may still go another way.
  const free = r.status === "approved" && job.booking === "none";

  return (
    <AppPage title={title} backTo={isLandlord ? "/rentals?tab=own" : "/rentals?tab=rent"}>
      <div className="space-y-4">
        <RentalsCard title={categoryLabel(r.category)}>
          <p className="text-sm font-semibold" data-testid="request-status">{requestStatusLabel(r, side)}</p>
          {r.auto_approved && r.status === "approved" && (
            <p className="text-xs text-muted-foreground">{isLandlord ? t("hm.rq.autoLandlord") : t("hm.rq.autoTenant")}</p>
          )}
          <p className="text-sm whitespace-pre-wrap">{r.details_pending ? t("hm.em.noDetailsYet") : r.description}</p>
          <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">{t("hm.rq.where")}</dt>
            <dd>{homeName(r.property_label, r.unit_label)}</dd>
            <dt className="text-muted-foreground">{t("hm.rq.urgency")}</dt>
            <dd>{urgencyLabel(r.urgency)}</dd>
            {!r.details_pending && (
              <>
                <dt className="text-muted-foreground">{t("hm.rq.comeIn")}</dt>
                <dd>{r.access_windows || t("hm.rq.notGiven")}</dd>
                <dt className="text-muted-foreground">{t("hm.rq.pets")}</dt>
                <dd>{r.pets_on_site ? t("hm.rq.petsYes") : t("hm.rq.petsNo")}</dd>
                <dt className="text-muted-foreground">{t("hm.rq.entry")}</dt>
                <dd>{r.ok_to_enter_alone ? t(isTenant ? "hm.rq.entryOkMine" : "hm.rq.entryOk") : t(isTenant ? "hm.rq.entryHomeMine" : "hm.rq.entryHome")}</dd>
              </>
            )}
            <dt className="text-muted-foreground">{t("hm.rq.sent")}</dt>
            <dd>{fmtDate(r.created_at)}</dd>
            {r.decided_at && (
              <>
                <dt className="text-muted-foreground">{t("hm.rq.answered")}</dt>
                <dd>{fmtDate(r.decided_at)}</dd>
              </>
            )}
          </dl>
          {q.data.photos.length > 0 && <RequestPhotos photos={q.data.photos} />}
          {(r.status === "declined" || r.status === "landlord_handling") && r.decline_reason_code && (
            <p className="text-sm">
              <span className="font-semibold">{isLandlord ? t("hm.rq.yourAnswer") : t("hm.rq.landlordSays")} </span>
              {declineReasonLabel(r.decline_reason_code)}
              {r.decline_reason_text ? `: ${r.decline_reason_text}` : ""}
            </p>
          )}
          {r.tenant_answered_at && (
            <p className="text-sm">
              <span className="font-semibold">{t("hm.rq.wasItFixed")} </span>
              {r.tenant_says_fixed ? t("hm.yes") : t("hm.no")} ({fmtDate(r.tenant_answered_at)})
              {r.tenant_fixed_note ? `: ${r.tenant_fixed_note}` : ""}
            </p>
          )}
          {r.tenancy_id && (
            <HomeChatButton tenancyId={r.tenancy_id} name={isLandlord ? t("hm.yourTenant") : t("hm.yourLandlord")} />
          )}
        </RentalsCard>

        {/* HOM-03: what went out to the landlord, and the details that are still missing. */}
        {isTenant && r.urgency === "emergency" && r.status === "submitted" && r.emergency_told != null && <EmergencyToldCard told={readTold(r.emergency_told)} />}
        {isTenant && r.details_pending && (r.status === "submitted" || r.status === "approved") && (
          <RentalsCard title={t("hm.em.addDetails")}>
            <EmergencyDetailsForm uid={uid} requestId={r.id} category={r.category === "other" ? "" : r.category} onSent={done} />
          </RentalsCard>
        )}

        {isLandlord && r.status === "submitted" && (
          <RentalsCard title={t("hm.rq.answerTitle")}>
            <Button type="button" size="sm" disabled={approve.isPending} onClick={() => approve.mutate()}>
              {t("hm.rq.approve")}
            </Button>
            <p className="text-xs text-muted-foreground">{t("hm.rq.approveHint")}</p>
            <DeclineForm pending={decline.isPending} onSend={(reason, text) => decline.mutate({ reason, text })} />
          </RentalsCard>
        )}

        {/* Q2058 (owner Q42): the Helpr's before/after photos, for both sides, once the job is booked. */}
        {job.booking === "booked" && <RequestJobPhotos requestId={r.id} />}
        {isLandlord && r.status === "approved" && job.booking === "none" && (
          <RentalsCard title={t("hm.rq.postTitle")}>
            <p className="text-sm">{t("hm.rq.postBody")}</p>
            <Button
              type="button"
              size="sm"
              {...ageGatedProps("post")}
              onClick={ageGate("post", () => navigate(`/post-job?maintenance=${r.id}`))}
            >
              {t("hm.rq.post")}
            </Button>
          </RentalsCard>
        )}
        {isLandlord && r.status === "landlord_handling" && (
          <RentalsCard title={t("hm.rq.selfTitle")}>
            <p className="text-sm">{t("hm.rq.selfBody")}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={close.isPending} onClick={() => close.mutate()}>
                {t("hm.rq.markDone")}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={approve.isPending} onClick={() => approve.mutate()}>
                {t("hm.rq.postInstead")}
              </Button>
            </div>
          </RentalsCard>
        )}
        {isLandlord && free && (
          <RentalsCard title={t("hm.rq.otherWay")}>
            {sayingNo ? (
              <DeclineForm pending={decline.isPending} onSend={(reason, text) => decline.mutate({ reason, text })} />
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" disabled={close.isPending} onClick={() => close.mutate()}>
                  {t("hm.rq.markDone")}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setSayingNo(true)}>
                  {t("hm.rq.changeAnswer")}
                </Button>
              </div>
            )}
          </RentalsCard>
        )}
        {isLandlord && job.booking === "paying" && <p className="text-sm">{t("hm.rq.paying")}</p>}
        {isLandlord && job.booking === "refunding" && <p className="text-sm">{t("hm.rq.refunding")}</p>}
        {isLandlord && r.status === "approved" && job.booking === "unpaid" && (
          <RentalsCard title={t("hm.rq.unpaidTitle")}>
            <p className="text-sm">{t("hm.rq.unpaidBody")}</p>
            <Button type="button" size="sm" variant="outline" disabled={cancelJob.isPending} onClick={() => cancelJob.mutate()}>
              {t("hm.rq.cancelJob")}
            </Button>
          </RentalsCard>
        )}
        {isLandlord && job.booking === "booked" && job.jobId && (
          <p className="text-sm">
            {workStarted && (job.jobStatus === "completed" || job.jobStatus === "pending_approval") ? t("hm.rq.job.done") : t("hm.rq.booked")}{" "}
            <Link to={`/jobs/${job.jobId}`} className="underline font-semibold">{t("hm.rq.openJob")}</Link>
          </p>
        )}
        {isTenant && r.status === "approved" && <p className="text-sm" data-testid="tenant-job-line">{jobLine(job.booking, job.jobStatus)}</p>}

        {r.status === "approved" && visitJob && !visitAt && r.visit_declined_at && (
          <p className="text-sm">{isTenant ? t("hm.rq.visit.askedMine") : t("hm.rq.visit.asked")}</p>
        )}
        {r.status === "approved" && visitAt && (
          <RentalsCard title={t("hm.rq.visit.title")}>
            <p className="text-sm">{t("hm.rq.visit.offered", { when: fmtDate(visitAt) })}</p>
            {r.visit_confirmed_at ? (
              <p className="text-sm">{isTenant ? t("hm.rq.visit.okMine") : t("hm.rq.visit.ok")}</p>
            ) : !isTenant ? (
              <p className="text-sm">{t("hm.rq.visit.waiting")}</p>
            ) : refusingVisit ? (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  noVisit.mutate(visitAt);
                }}
              >
                <label className="block space-y-1 text-sm">
                  <span className="block font-medium">{t("hm.rq.visit.when")}</span>
                  <Input value={visitNote} maxLength={200} placeholder={t("hm.rq.visit.whenExample")} onChange={(e) => setVisitNote(e.target.value)} />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setRefusingVisit(false)}>{t("hm.back")}</Button>
                  <Button type="submit" size="sm" disabled={noVisit.isPending}>{t("hm.rq.visit.ask")}</Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={okVisit.isPending} onClick={() => okVisit.mutate(visitAt)}>
                  {t("hm.rq.visit.yes")}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setRefusingVisit(true)}>
                  {t("hm.rq.visit.no")}
                </Button>
              </div>
            )}
          </RentalsCard>
        )}

        {isTenant && r.status === "submitted" && (
          <Button type="button" size="sm" variant="outline" disabled={withdraw.isPending} onClick={() => withdraw.mutate()}>
            {t("hm.rq.takeBack")}
          </Button>
        )}
        {mayAnswerFixed && answered && !changing && (
          <Button type="button" size="sm" variant="outline" onClick={() => setChanging(true)}>
            {t("hm.rq.changeAnswer")}
          </Button>
        )}
        {mayAnswerFixed && (!answered || changing) && (
          <RentalsCard title={t("hm.rq.wasItFixed")}>
            <p className="text-xs text-muted-foreground">{t(r.status === "approved" ? "hm.rq.fixedHintJob" : "hm.rq.fixedHintSelf")}</p>
            <Textarea
              rows={2}
              maxLength={500}
              aria-label={t("hm.rq.noteLabel")}
              placeholder={t("hm.rq.noteOptional")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" disabled={fixed.isPending} onClick={() => fixed.mutate(false)}>
                {t("hm.rq.notFixed")}
              </Button>
              <Button type="button" size="sm" disabled={fixed.isPending} onClick={() => fixed.mutate(true)}>
                {t("hm.rq.itsFixed")}
              </Button>
            </div>
          </RentalsCard>
        )}
      </div>
      <HomeTalkFromLink param="home_talk" />
    </AppPage>
  );
}

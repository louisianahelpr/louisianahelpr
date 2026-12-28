/**
 * GET STARTED (owner 11-14: of 37 new members in 14 days, 18 saw Home once and left and none posted a job; "Is there
 * any kind of guide that walks them through to show them how to find or do things"). A checklist on Home, worded from
 * the old first run's picks (components/tour/startPicks.ts; none picked = every starting step), each step a row that goes straight where
 * it is done. Steps tick themselves from the member's REAL rows (an application, a posted job, a listed item, a saved
 * item, a profile photo, job alerts), never from a tap. One checklist pattern: ChecklistProgress, every
 * step shown. "Hide" puts it away on this device until the member shows it again from Customize; it goes when every step is done.
 *
 * Who sees it: a new member on Home's new-member block (`fresh`), and, from then on, for 30 days on that device while
 * steps are left (so ticking the first step does not make the guide vanish with the rest of the welcome).
 * Guard: src/test/newMemberHome1114.test.tsx.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { PAID_OR_NO_CHECKOUT } from "@/lib/neverPaidStatuses";
import { GET_STARTED_EVENT, GUIDE_DAYS, readState, writeState, type GuideState } from "./getStartedState";
import { useAgeGate } from "@/hooks/useAgeGate";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useAvatarShowsPhoto } from "@/lib/avatarVerdicts";
import { ListRow } from "@/components/ui/ListRow";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import { useStartPicks, type StartPick } from "@/components/tour/startPicks";
import { useUnfinishedPost } from "@/hooks/useUnfinishedPost";
import { GUEST_POST_RESUME_PATH } from "@/lib/guestPostDraft";
import { ChecklistProgress } from "./ChecklistProgress";
import { optInToEmails } from "./emailsOptIn";
import { GuideZipForm } from "./GuideZipForm";
import { toast } from "sonner";
import { report } from "@/lib/errorLogger";
import { JOB_ALERTS_PATH, SKILLS_FOCUS_PATH, useJobsNearYou } from "./FirstJobHome";
import { readTourSeen, TOUR_SEEN_EVENT } from "@/components/tour/tourSeen";
import "@/lib/i18n/enHome";
import "@/lib/i18n/enNewMember";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

// FTU-0095: the saved state lives in getStartedState.ts so Customize can bring a hidden guide back.
export { getStartedKey } from "./getStartedState";

type GuideStepKey = "tour" | "apply" | "skills" | "post" | "list" | "shop" | "save" | "photo" | "town" | "alerts" | "emails";
interface GuideFacts { applied: boolean; posted: boolean; listed: boolean; saved: boolean; bought: boolean; photo: boolean; town: boolean; alertsOn: boolean; skills: boolean; tourSeen: boolean; emailsOn: boolean }
/** Fix queue Q3-05: `tour` puts "Take a quick tour" first (FTU-0106); `shop` adds "Find a deal on Declutter" (FTU-0070),
 *  led with when `fewJobs` (fewer than 3 open jobs) and the member made no start picks. */
/** FTU-0107 (Q3-41): `emails` adds "Email me jobs and items near me" for a member who never opted in to email. */
/** HSU-17: `noJobs`, the open-jobs read answered with none: "Apply to your first job" led to an empty page, so it waits. */
/** FTU-0104: `jobsOpen` false (the member hid Jobs in Customize) drops the apply, post and alerts steps. */
export interface GuideOpts { tour?: boolean; shop?: boolean; fewJobs?: boolean; emails?: boolean; jobsOpen?: boolean; noJobs?: boolean }
/** FTU-0068 / V-084: the plain line under a step, so "apply" (earn), "list" (sell) and "post" (hire) read apart. */
const SUB: Partial<Record<GuideStepKey, MsgKey>> = { tour: "home.gs.tourSub", apply: "home.gs.applySub", skills: "home.gs.skillsSub", list: "home.gs.listSub", shop: "home.gs.shopSub", post: "home.gs.postSub", emails: "home.gs.emailsSub" };
/** The fewest open jobs (statewide read) for jobs to lead Get started; under it the buying step leads (FTU-0070). */
const FEW_JOBS = 3;

/** The steps for these picks, in order: the picked ones first (in the picker's order), then photo and alerts. */
export function guideSteps(picks: StartPick[], declutterOpen: boolean, alertsOff: boolean | null = null, noTown = false, opts: GuideOpts = {}): GuideStepKey[] {
  const by: Record<StartPick, GuideStepKey> = { earn: "apply", hire: "post", sell: "list", deal: "save" };
  // FTU-0104: a section the member hid ("Hidden sections leave Home") gives no steps, the same as a closed one.
  const jobsOpen = opts.jobsOpen !== false;
  const chosen = (picks.length ? picks : (["earn", "sell", "hire"] as StartPick[]))
    .filter((p) => declutterOpen || (p !== "sell" && p !== "deal"))
    .filter((p) => jobsOpen || (p !== "earn" && p !== "hire"))
    .map((p) => by[p]);
  let out: GuideStepKey[] = chosen.length ? chosen : jobsOpen ? ["apply", "post"] : declutterOpen ? ["list"] : [];
  // FTU-0070 (fix queue Q3-05): buyers had no step. With almost no open jobs, a member with no picks starts where the
  // real supply is: shop, list, then apply and post.
  if (opts.shop && declutterOpen && !out.includes("save")) {
    if (opts.fewJobs && picks.length === 0) out = ["shop", ...out.filter((k) => k === "list"), ...out.filter((k) => k !== "list")];
    else {
      const list = out.indexOf("list");
      out.splice(list >= 0 ? list + 1 : out.length, 0, "shop");
    }
  }
  // FTU-0074 (fix queue 12-03): "Pick what you can do" right after "Apply to your first job". FirstJobHome's own skills
  // step is hidden while this guide shows, so without it a new member never met the step (Find a Helpr lists only
  // members who show skills).
  const apply = out.indexOf("apply");
  if (apply >= 0) out.splice(opts.noJobs ? apply : apply + 1, opts.noJobs ? 1 : 0, "skills");
  out.push("photo");
  // FTU-1692 (review 12-03): sign-up never asks for a town, so with no town or ZIP on the profile the job lists can't
  // be "near you". Only for a member missing one, the same rule as alerts: never a step that is already done.
  // GRO-06: first after the tour, not eighth: 25 of the 29 newest members never got to it (2026-12-27).
  if (noTown) out.unshift("town");
  // Job alerts help whoever came to find work (or picked nothing): they tell them about new jobs near them.
  // FTU-0073 (audit 12-03): alerts are on by default (20260911201653), so the step is only for a member who turned
  // them off. Listing it for everyone opened the card on a struck-through chore the member never did ("1 of 5").
  if (jobsOpen && alertsOff === true && (picks.length === 0 || picks.includes("earn"))) out.push("alerts");
  // FTU-0107 (fix queue Q3-41): Apple/Google sign-ups never see sign-up's email box, so this is their one way to the
  // welcome and tips emails (they need profiles.marketing_consent, Q2299).
  if (opts.emails) out.push("emails");
  // FTU-0106 (fix queue Q3-05): the tour was only behind Help's "Take the tour again"; a new member meets it first here.
  if (opts.tour) out.unshift("tour");
  return out;
}

const DONE: Record<GuideStepKey, (f: GuideFacts) => boolean> = {
  tour: (f) => f.tourSeen,
  shop: (f) => f.saved || f.bought,
  apply: (f) => f.applied,
  skills: (f) => f.skills,
  post: (f) => f.posted,
  list: (f) => f.listed,
  save: (f) => f.saved,
  photo: (f) => f.photo,
  town: (f) => f.town,
  alerts: (f) => f.alertsOn,
  emails: (f) => f.emailsOn,
};

/** The member's real rows behind each tick: head counts only (RLS: a member reads their own). */
function useGuideFacts(userId: string | undefined, enabled: boolean, shop: boolean) {
  return useQuery({
    queryKey: ["home", "get-started", userId, shop],
    enabled: enabled && !!userId,
    queryFn: async () => {
      const id = userId!;
      const head = { count: "exact" as const, head: true };
      const [apps, posted, listed, saved] = await Promise.all([
        supabase.from("applications").select("id", head).eq("helper_id", id),
        // FTU-0079: an abandoned checkout is not "Post your first job" done.
        supabase.from("jobs").select("id", head).eq("customer_id", id).or(PAID_OR_NO_CHECKOUT),
        supabase.from("declutter_items").select("id", head).eq("seller_id", id).neq("status", "draft"),
        supabase.from("declutter_watchlist").select("item_id", head).eq("user_id", id),
      ]);
      const n = (r: { count: number | null; error: { message: string } | null; status: number }) => unwrap({ data: r.count, error: r.error, status: r.status }) ?? 0;
      // FTU-0070: the buying step also ticks on a paid Declutter order (asked only while that step shows).
      const bought = shop ? n(await supabase.from("declutter_orders").select("id", head).eq("buyer_id", id).not("paid_at", "is", null)) > 0 : false;
      return { applied: n(apps) > 0, posted: n(posted) > 0, listed: n(listed) > 0, saved: n(saved) > 0, bought };
    },
  });
}

/** FTU-0078: Home's first-job read (firstJobState.ts useFirstJobState) answered with an error. Reads the cache only. */
function useFirstJobReadFailed(userId: string | undefined): boolean {
  const qc = useQueryClient();
  return useSyncExternalStore(
    (cb) => qc.getQueryCache().subscribe(cb),
    () => qc.getQueryState(["home", "first-job-state", userId])?.status === "error",
  );
}

export function GetStartedGuide({ userId, fresh, declutterOpen, hasPhoto, photoSrc, hasSkills = false, alertsOff, noTown = false, tour = false, shop = false, emailsOff = false, jobsOpen = true }: {
  /** FTU-0104: false when the member hid Jobs in Customize: no apply, post or alerts steps. */
  jobsOpen?: boolean;
  /** FTU-0106: "Take a quick tour" leads the list (Home passes it). */
  tour?: boolean;
  /** FTU-0070: the buying step, ordered by how many open jobs there are (Home passes it). */
  shop?: boolean;
  userId: string | undefined;
  /** FTU-0074: the profile lists what they can do (profiles.skills is not empty). */
  hasSkills?: boolean;
  /** Home's new-member block is showing: the guide starts (and is remembered on this device). */
  fresh: boolean;
  declutterOpen: boolean;
  hasPhoto: boolean;
  /** V-087: the profile's avatar_url; the photo step ticks only while an avatar shows it as a real photo. */
  photoSrc?: string | null;
  /** Job alerts are off on both channels (useFirstJobState); null while that read is out. */
  alertsOff: boolean | null;
  /** FTU-1692: the profile is read and has no town and no ZIP. */
  noTown?: boolean;
  /** FTU-0107: the profile is read and marketing_consent is not true. */
  emailsOff?: boolean;
}) {
  const navigate = useNavigate();
  const gate = useAgeGate();
  const { t } = useLanguage();
  const picks = useStartPicks(userId);
  const [state, setState] = useState<GuideState | null>(() => (userId ? readState(userId) : null));
  useEffect(() => {
    if (!userId) return;
    const s = readState(userId);
    if (!s && fresh) {
      const started = { startedAt: Date.now() };
      writeState(userId, started);
      setState(started);
    } else setState(s);
  }, [userId, fresh]);
  // FTU-0095: Customize's "Show" row rewrites the state; a guide already mounted picks it up.
  useEffect(() => {
    if (!userId) return;
    const sync = () => setState(readState(userId));
    window.addEventListener(GET_STARTED_EVENT, sync);
    return () => window.removeEventListener(GET_STARTED_EVENT, sync);
  }, [userId]);
  const recent = !!state && Date.now() - state.startedAt < GUIDE_DAYS * 86_400_000;
  const shown = !!userId && !state?.dismissed && (fresh || recent);
  const facts = useGuideFacts(userId, shown, shop && declutterOpen);
  // FTU-1693: a job typed but not paid for is the step to finish, not "Post your first job".
  const unfinished = useUnfinishedPost(shown && facts.data?.posted === false);
  // FTU-0070: the same open-jobs read as the strip under the guide (one cached query).
  const near = useJobsNearYou(shown && shop && declutterOpen);
  const fewJobs = (near.data?.length ?? 0) < FEW_JOBS;
  const noJobs = near.isSuccess && near.data.length === 0;
  const [tourSeen, setTourSeen] = useState(() => readTourSeen(userId));
  useEffect(() => {
    setTourSeen(readTourSeen(userId));
    const sync = () => setTourSeen(readTourSeen(userId));
    window.addEventListener(TOUR_SEEN_EVENT, sync);
    return () => window.removeEventListener(TOUR_SEEN_EVENT, sync);
  }, [userId]);
  // FTU-0078 (audit 12-03): Home's first-job read (alertsOff) failing left it null for good, and the placeholder below
  // with it. Its query's own state says when it has failed; then alerts count as on (their default). Read from the
  // cache, never observed: a disabled observer would put a forever-pending query there, and Home's top waits on that
  // key (homeTopSettled useQuerySettled) for its 4 s cap.
  const firstJobFailed = useFirstJobReadFailed(userId);
  const photoShows = useAvatarShowsPhoto(photoSrc);
  const alertsKnown = alertsOff !== null || firstJobFailed;
  // FTU-0107: after the tap the step stays and ticks, even once the refreshed profile says consent is on.
  const [optedIn, setOptedIn] = useState(false);
  const emails = emailsOff || optedIn;
  // GRO-06: the same for the ZIP, asked right here in the step.
  const [zipOpen, setZipOpen] = useState(false);
  const [zipSaved, setZipSaved] = useState(false);
  const askTown = noTown || zipSaved;
  const keys = useMemo(() => guideSteps(picks, declutterOpen, alertsOff, askTown, { tour, shop, fewJobs, emails, jobsOpen, noJobs }), [picks, declutterOpen, alertsOff, askTown, tour, shop, fewJobs, emails, jobsOpen, noJobs]);
  // FTU-0095 (fix queue 12-03): an accidental Hide can be taken back on the spot.
  const [justHid, setJustHid] = useState(false);

  if (!shown) {
    if (!justHid || !state) return null;
    const undo = () => {
      const back = { startedAt: state.startedAt };
      writeState(userId!, back);
      setState(back);
      setJustHid(false);
    };
    return (
      <p role="status" data-get-started-hidden="" className="flex items-center gap-2 px-1 text-ds-13 text-muted-foreground">
        {t("home.gs.hidden")}
        <Button type="button" variant="link" size="sm" data-get-started-undo="" onClick={undo} className="px-1 -my-2 text-ds-13 font-semibold">
          {t("home.gs.undo")}
        </Button>
      </p>
    );
  }
  if (facts.isPending || !alertsKnown || (shop && declutterOpen && near.isPending)) {
    // Hold the checklist's own height while its reads are out, so the strips below never move when it lands.
    return <div data-get-started-loading="" aria-hidden className="px-1" style={{ minHeight: 40 + 44 * keys.length }} />;
  }
  // A failed count read draws the checklist anyway, that step not done yet (FTU-0078): never a blank box with no words.
  const read = facts.data ?? { applied: false, posted: false, listed: false, saved: false, bought: false };
  const f: GuideFacts = { ...read, tourSeen, photo: hasPhoto && (photoSrc === undefined || photoShows), town: !noTown || zipSaved, alertsOn: alertsOff !== true, skills: hasSkills, emailsOn: optedIn || !emailsOff };
  const go: Record<GuideStepKey, () => void> = {
    tour: () => navigate("/home?tour=1"), // TourReplayHost opens the coach marks
    shop: () => navigate("/declutter"),
    apply: () => navigate("/jobs"),
    skills: () => navigate(SKILLS_FOCUS_PATH),
    post: gate.gate("post", () => navigate(unfinished ? GUEST_POST_RESUME_PATH : "/post-job")),
    list: () => navigate(SELL_START_PATH),
    save: () => navigate("/declutter"),
    photo: () => navigate("/profile?tab=profile"),
    town: () => setZipOpen((o) => !o && !zipSaved),
    alerts: () => navigate(JOB_ALERTS_PATH), // FTU-0487: opens at the New job alerts row
    emails: () => {
      if (optedIn) return;
      optInToEmails(userId!).then(
        // The step ticking is the confirmation: a toast.success with no action is a no-op app-wide (applyToastPolicy).
        () => setOptedIn(true),
        (err: unknown) => { report(err, { tags: { source: "GetStarted.emailsOptIn" } }); toast.error(t("home.gs.emailsFailed")); },
      );
    },
  };
  const steps = keys.map((k) => ({ key: k, label: k === "post" && unfinished && !f.posted ? t("home.gs.postFinish", { job: unfinished.price ? `${unfinished.title} · ${unfinished.price}` : unfinished.title }) : t(`home.gs.${k}`), done: DONE[k](f), go: go[k] }));
  if (steps.every((s) => s.done)) return null;
  const hide = () => {
    const next = { startedAt: state?.startedAt ?? Date.now(), dismissed: true };
    writeState(userId!, next);
    setState(next);
    setJustHid(true);
  };
  return (
    <section data-testid="get-started" aria-label={t("home.gs.title")} className="liquid-glass p-card">
      <ChecklistProgress
        title={t("home.gs.title")}
        // First launch 12-03: a new member who came for Declutter sees "Apply to your first job" first; any step is fine.
        subtitle={t("home.gs.sub")}
        steps={steps}
        rows={
          <ul className="mt-1 flex flex-col">
            {steps.map((s) => (
              <li key={s.key}>
                <ListRow onClick={s.go} data-checklist-step={s.key} data-done={s.done ? "" : undefined} className="justify-start gap-2.5 rounded-lg px-1 text-ds-14">
                  <span aria-hidden className={`h-5 w-5 shrink-0 rounded-full flex items-center justify-center ${s.done ? "bg-primary" : "border-[1.5px] border-border"}`}>
                    {/* lucide's check, drawn here: importing the Check icon moved it between the shared icon chunks
                        and every route's first load grew (/admin, /profile; critical-path budget, 11-14). */}
                    {s.done && <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={ICON_STROKE_PX} strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 text-primary-foreground"><path d="M20 6 9 17l-5-5" vectorEffect="non-scaling-stroke" /></svg>}
                  </span>
                  <span className={`min-w-0 flex-1 ${s.done ? "text-muted-foreground line-through" : "font-semibold text-foreground"}`}>
                    {s.label}
                    {SUB[s.key] && !s.done && <span data-checklist-step-sub="" className="block text-ds-13 font-normal text-muted-foreground">{t(SUB[s.key]!)}</span>}
                    {s.done && <span className="sr-only"> · {t("home.gs.done")}</span>}
                  </span>
                  {!s.done && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
                </ListRow>
                {s.key === "town" && zipOpen && !s.done && <GuideZipForm userId={userId!} onSaved={() => { setZipSaved(true); setZipOpen(false); }} />}
              </li>
            ))}
          </ul>
        }
        trailing={
          <Button type="button" variant="link" size="sm" data-get-started-hide="" aria-label={t("home.gs.hideAria")} onClick={hide} className="px-1 -my-2 text-ds-13 font-semibold text-muted-foreground">
            {t("home.gs.hide")}
          </Button>
        }
      />
      {/* FTU-0071 (Q3-05 review): Home had no way to fees or safety; one small line under the steps while the card shows. */}
      <p data-get-started-help="" className="mt-2 px-1 text-ds-13 text-muted-foreground">
        <InlineTextButton data-get-started-fees="" onClick={() => navigate("/fees")} className="text-ds-13">{t("home.gs.fees")}</InlineTextButton>
        <span aria-hidden> · </span>
        <InlineTextButton data-get-started-safety="" onClick={() => navigate("/safety")} className="text-ds-13">{t("home.gs.safety")}</InlineTextButton>
      </p>
    </section>
  );
}

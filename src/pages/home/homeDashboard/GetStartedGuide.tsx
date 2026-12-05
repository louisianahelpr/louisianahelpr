/**
 * GET STARTED (owner 11-14: of 37 new members in 14 days, 18 saw Home once and left and none posted a job; "Is there
 * any kind of guide that walks them through to show them how to find or do things"). A checklist on Home, worded from
 * the old first run's picks (components/tour/startPicks.ts; none picked = every starting step), each step a row that goes straight where
 * it is done. Steps tick themselves from the member's REAL rows (an application, a posted job, a listed item, a saved
 * item, a profile photo, job alerts), never from a tap. One checklist pattern: FirstJobHome's ChecklistProgress, every
 * step shown. "Hide" puts it away for good on this device; it goes when every step is done.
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
import { safeStorage } from "@/lib/safeStorage";
import { useAgeGate } from "@/hooks/useAgeGate";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAvatarShowsPhoto } from "@/lib/avatarVerdicts";
import { ListRow } from "@/components/ui/ListRow";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import { useStartPicks, type StartPick } from "@/components/tour/startPicks";
import { ChecklistProgress, SKILLS_FOCUS_PATH } from "./FirstJobHome";
import "@/lib/i18n/enHome";
import "@/lib/i18n/enNewMember";
import { useLanguage } from "@/lib/i18n/language";

const GUIDE_DAYS = 30;
export const getStartedKey = (userId: string) => `helpr_get_started_${userId}`;
type GuideState = { startedAt: number; dismissed?: boolean };

function readState(userId: string): GuideState | null {
  try {
    const raw = safeStorage.getItem(getStartedKey(userId));
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof (v as GuideState).startedAt === "number" ? (v as GuideState) : null;
  } catch {
    return null; // blocked or malformed storage: treated as never started
  }
}
function writeState(userId: string, s: GuideState) {
  try {
    safeStorage.setItem(getStartedKey(userId), JSON.stringify(s));
  } catch {
    /* best-effort: without it the guide shows only while Home's new-member block does */
  }
}

type GuideStepKey = "apply" | "skills" | "post" | "list" | "save" | "photo" | "town" | "alerts";
interface GuideFacts { applied: boolean; posted: boolean; listed: boolean; saved: boolean; photo: boolean; town: boolean; alertsOn: boolean; skills: boolean }

/** The steps for these picks, in order: the picked ones first (in the picker's order), then photo and alerts. */
export function guideSteps(picks: StartPick[], declutterOpen: boolean, alertsOff: boolean | null = null, noTown = false): GuideStepKey[] {
  const by: Record<StartPick, GuideStepKey> = { earn: "apply", hire: "post", sell: "list", deal: "save" };
  const chosen = (picks.length ? picks : (["earn", "sell", "hire"] as StartPick[]))
    .filter((p) => declutterOpen || (p !== "sell" && p !== "deal"))
    .map((p) => by[p]);
  const out: GuideStepKey[] = chosen.length ? chosen : ["apply", "post"];
  // FTU-0074 (fix queue 12-03): "Pick what you can do" right after "Apply to your first job". FirstJobHome's own skills
  // step is hidden while this guide shows, so without it a new member never met the step (Find a Helpr lists only
  // members who show skills).
  const apply = out.indexOf("apply");
  if (apply >= 0) out.splice(apply + 1, 0, "skills");
  out.push("photo");
  // FTU-1692 (review 12-03): sign-up never asks for a town, so with no town or ZIP on the profile the job lists can't
  // be "near you". Only for a member missing one, the same rule as alerts: never a step that is already done.
  if (noTown) out.push("town");
  // Job alerts help whoever came to find work (or picked nothing): they tell them about new jobs near them.
  // FTU-0073 (audit 12-03): alerts are on by default (20260911201653), so the step is only for a member who turned
  // them off. Listing it for everyone opened the card on a struck-through chore the member never did ("1 of 5").
  if (alertsOff === true && (picks.length === 0 || picks.includes("earn"))) out.push("alerts");
  return out;
}

const DONE: Record<GuideStepKey, (f: GuideFacts) => boolean> = {
  apply: (f) => f.applied,
  skills: (f) => f.skills,
  post: (f) => f.posted,
  list: (f) => f.listed,
  save: (f) => f.saved,
  photo: (f) => f.photo,
  town: (f) => f.town,
  alerts: (f) => f.alertsOn,
};

/** The member's real rows behind each tick: head counts only (RLS: a member reads their own). */
function useGuideFacts(userId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["home", "get-started", userId],
    enabled: enabled && !!userId,
    queryFn: async () => {
      const id = userId!;
      const head = { count: "exact" as const, head: true };
      const [apps, posted, listed, saved] = await Promise.all([
        supabase.from("applications").select("id", head).eq("helper_id", id),
        supabase.from("jobs").select("id", head).eq("customer_id", id),
        supabase.from("declutter_items").select("id", head).eq("seller_id", id).neq("status", "draft"),
        supabase.from("declutter_watchlist").select("item_id", head).eq("user_id", id),
      ]);
      const n = (r: { count: number | null; error: { message: string } | null; status: number }) => unwrap({ data: r.count, error: r.error, status: r.status }) ?? 0;
      return { applied: n(apps) > 0, posted: n(posted) > 0, listed: n(listed) > 0, saved: n(saved) > 0 };
    },
  });
}

/** FTU-0078: Home's first-job read (FirstJobHome useFirstJobState) answered with an error. Reads the cache only. */
function useFirstJobReadFailed(userId: string | undefined): boolean {
  const qc = useQueryClient();
  return useSyncExternalStore(
    (cb) => qc.getQueryCache().subscribe(cb),
    () => qc.getQueryState(["home", "first-job-state", userId])?.status === "error",
  );
}

export function GetStartedGuide({ userId, fresh, declutterOpen, hasPhoto, photoSrc, hasSkills = false, alertsOff, noTown = false }: {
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
  const recent = !!state && Date.now() - state.startedAt < GUIDE_DAYS * 86_400_000;
  const shown = !!userId && !state?.dismissed && (fresh || recent);
  const facts = useGuideFacts(userId, shown);
  // FTU-0078 (audit 12-03): Home's first-job read (alertsOff) failing left it null for good, and the placeholder below
  // with it. Its query's own state says when it has failed; then alerts count as on (their default). Read from the
  // cache, never observed: a disabled observer would put a forever-pending query there, and Home's top waits on that
  // key (homeTopSettled useQuerySettled) for its 4 s cap.
  const firstJobFailed = useFirstJobReadFailed(userId);
  const photoShows = useAvatarShowsPhoto(photoSrc);
  const alertsKnown = alertsOff !== null || firstJobFailed;
  const keys = useMemo(() => guideSteps(picks, declutterOpen, alertsOff, noTown), [picks, declutterOpen, alertsOff, noTown]);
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
  if (facts.isPending || !alertsKnown) {
    // Hold the checklist's own height while its reads are out, so the strips below never move when it lands.
    return <div data-get-started-loading="" aria-hidden className="px-1" style={{ minHeight: 40 + 44 * keys.length }} />;
  }
  // A failed count read draws the checklist anyway, that step not done yet (FTU-0078): never a blank box with no words.
  const read = facts.data ?? { applied: false, posted: false, listed: false, saved: false };
  const f: GuideFacts = { ...read, photo: hasPhoto && (photoSrc === undefined || photoShows), town: !noTown, alertsOn: alertsOff !== true, skills: hasSkills };
  const go: Record<GuideStepKey, () => void> = {
    apply: () => navigate("/jobs"),
    skills: () => navigate(SKILLS_FOCUS_PATH),
    post: gate.gate("post", () => navigate("/post-job")),
    list: () => navigate(SELL_START_PATH),
    save: () => navigate("/declutter"),
    photo: () => navigate("/profile?tab=profile"),
    town: () => navigate("/profile?tab=profile"),
    alerts: () => navigate("/profile?tab=notifications"),
  };
  const steps = keys.map((k) => ({ key: k, label: t(`home.gs.${k}`), done: DONE[k](f), go: go[k] }));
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
                    {s.key === "skills" && !s.done && <span data-checklist-step-sub="" className="block text-ds-13 font-normal text-muted-foreground">{t("home.gs.skillsSub")}</span>}
                    {s.done && <span className="sr-only"> · {t("home.gs.done")}</span>}
                  </span>
                  {!s.done && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
                </ListRow>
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
    </section>
  );
}

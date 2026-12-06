import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { loadModule, untilReload } from "@/lib/loadModule";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/ListRow";
import { ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { getCachedUserLocation } from "@/hooks/useUserLocation";
import { JobPrice } from "@/components/dashboard/JobPrice";
import { TIER_PERKS } from "@/lib/subscriptionTiers";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../../supabase/functions/_shared/escrowTiming";
import { STANDARD_PAYOUT_WINDOW_DAYS } from "@/lib/payoutTiming";
import { formatShortDate } from "@/lib/format";
import { hasDateWindow, jobDayLabel } from "@/lib/jobDateWindow";
import { JobMetaLine } from "@/components/job/JobMetaLine";
import { getCity } from "@/lib/locationUtils";
import { takeHomeFirstJobPrefetch } from "./homePrefetchTake";
import type { Profile } from "@/components/profile/profileLanding/types";
import "@/lib/i18n/enHome";
import { t as tr } from "@/lib/i18n/language";

// The paused-payout note under the checklist: its code is fetched only when it can show (payout setup paused, payouts
// not on, and the checklist drawn, which the new-member guide hides), not on every member's Home (land #5157, Q178).
const PayoutSetupPausedNotice = lazy(() =>
  loadModule(() => import("@/components/payouts/PayoutSetupPausedNotice")).then((m) => (m ? { default: m.PayoutSetupPausedNotice } : untilReload())),
);

/** Jobs near you shows this many; the count beside the heading is the real total up to NEAR_CAP. */
const NEAR_SHOWN = 3;
const NEAR_CAP = 20;
/** "Pick what you do" lands on Edit profile's "I can help with" chips (app audit A3-C11). */
export const SKILLS_FOCUS_PATH = "/profile?tab=profile&focus=skills";

interface FirstJobState {
  /** No job history at all (never applied, posted, or worked one): the "first job" Home shows. */
  isNew: boolean;
  /** The job-match alerts are off on both channels (the alerts card shows only then). */
  alertsOff: boolean;
}

/**
 * Board 189 (spec v2 §9.35, "New Helpr Home"): is this member still before
 * their first job? Every account can do jobs (never role-based), so this is
 * about history, not a role. Unknown while loading or on a failed read: the
 * Home then shows its normal cards (null).
 *
 * A3-C20 (app audit 2026-10-29): "never applied" alone put "Get your first
 * job" at the top of Home for a poster with 366 jobs. A member is new only
 * with NO job history: no application, and no job they posted or were hired
 * on (a direct offer has no application). RLS lets a member count both sides
 * of their own jobs ("Users can view their own jobs").
 */
export function useFirstJobState(userId: string | undefined): FirstJobState | null {
  const { data } = useQuery({
    queryKey: ["home", "first-job-state", userId],
    enabled: !!userId,
    queryFn: async () => {
      // The entry already asked these three on a cold load of /home (src/boot/homePrefetch.ts): taken once.
      const pre = await takeHomeFirstJobPrefetch(userId!);
      if (pre) return firstJobState(pre.appCount, pre.jobCount, pre.prefs);
      // Independent reads, asked together (they ran one after another: three round trips before Home's first card).
      const [apps, mine, prefsRead] = await Promise.all([
        supabase.from("applications").select("id", { count: "exact", head: true }).eq("helper_id", userId!),
        supabase
          .from("jobs")
          .select("id", { count: "exact", head: true })
          .or(`customer_id.eq.${userId},helper_id.eq.${userId}`),
        supabase.from("notification_preferences").select("job_matches, email_job_matches").eq("user_id", userId!).maybeSingle(),
      ]);
      // A head-only count: unwrap() throws the read error (Q1182) and hands back the count.
      const appCount = unwrap({ data: apps.count, error: apps.error, status: apps.status });
      const jobCount = unwrap({ data: mine.count, error: mine.error, status: mine.status });
      return firstJobState(appCount, jobCount, unwrap(prefsRead));
    },
  });
  return data ?? null;
}

function firstJobState(
  appCount: number | null,
  jobCount: number | null,
  prefs: { job_matches?: boolean | null; email_job_matches?: boolean | null } | null,
): FirstJobState {
  return {
    isNew: (appCount ?? 0) === 0 && (jobCount ?? 0) === 0,
    alertsOff: !!prefs && prefs.job_matches === false && prefs.email_job_matches === false,
  };
}

/** A budget splits across helpers_needed only on a group job. */
const crewSize = (j: NearJob): number => (j.is_group_job && j.helpers_needed ? j.helpers_needed : 1);

interface NearJob {
  id: string;
  title: string;
  budget: number;
  urgent_fee: number | null;
  helpers_needed: number | null;
  is_group_job: boolean | null;
  date_needed: string | null;
  /** Q2408: the window's last day (20261104080753); null for a one-day job. */
  date_window_end?: string | null;
  location: string | null;
  parish: string | null;
  distance_band: string | null;
  pricing_mode: string | null;
  helper_fee_flat_cents: number | null;
  helper_fee_percent: number | null;
}

/** The open jobs nearest the member (the Browse ranking): one read shared by FirstJobHome and Home's new-member block. */
export function useJobsNearYou(enabled = true) {
  const loc = getCachedUserLocation();
  return useQuery({
    queryKey: ["home", "jobs-near-you", loc?.lat ?? null, loc?.lng ?? null],
    enabled,
    queryFn: async () =>
      unwrap(await supabase.rpc("get_ranked_open_jobs", {
        p_limit: NEAR_CAP,
        p_offset: 0,
        ...(loc ? { p_lat: loc.lat, p_lng: loc.lng } : {}),
      })) as unknown as NearJob[],
  });
}

/** The distance bands get_ranked_open_jobs gives a job within 30 miles; anything else is not "near". */
const NEAR_BANDS = new Set(["Under 5 mi", "5-15 mi", "15-30 mi"]);

/**
 * FTU-1740 (fix queue 12-03): the strip is "Jobs near you" only when at least one job is within 30 miles; otherwise
 * (no place known, or every job farther) it is "Open jobs in Louisiana". A band that is not null already means the
 * server knew the member's place (the device fix Home sent, or the saved profile place get_ranked_open_jobs falls back
 * to), so a member with a saved place on a new device still gets "Jobs near you", as the welcome email does.
 */
export function nearHeading(jobs: readonly { distance_band: string | null }[]): string {
  return jobs.some((j) => !!j.distance_band && NEAR_BANDS.has(j.distance_band)) ? tr("home.fj.near") : tr("home.fj.nearLa");
}

/** V-078 (fix queue 12-03): the count says how many rows are shown out of how many ("3 of 4"), never a bare 4 over 3 rows. */
export function nearCount(total: number): string {
  const n = total >= NEAR_CAP ? `${NEAR_CAP}+` : String(total);
  return total > NEAR_SHOWN ? tr("home.fj.nearOf", { shown: NEAR_SHOWN, n }) : n;
}

/** "Jobs near you · 3 of 12": the three nearest open jobs, each opening its job page (Apply is there), priced by JobPrice. */
export function JobsNearYouList({ jobs, seeAll }: { jobs: NearJob[]; seeAll?: React.ReactNode }) {
  const navigate = useNavigate();
  if (!Array.isArray(jobs) || jobs.length === 0) return null;
  const heading = nearHeading(jobs);
  return (
        <section aria-label={heading} data-home-jobs-near="" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {heading} · {nearCount(jobs.length)}
            </h2>
            {seeAll}
          </div>
          <div className="liquid-glass flex flex-col divide-y divide-border/60">
            {jobs.slice(0, NEAR_SHOWN).map((j) => (
              <ListRow key={j.id} title={j.title} onClick={() => navigate(`/jobs/${j.id}`)} className="min-h-11 flex items-center gap-3 px-card py-3 text-left">
                <span className="flex-1 min-w-0">
                  <span className="block text-ds-15 font-semibold text-foreground truncate">{j.title}</span>
                  {/* Polish audit 11-27 #3: the shared details line (pin, calendar), never a cut "·" string. */}
                  <JobMetaLine className="text-ds-13 text-muted-foreground" place={getCity(j.location ?? "") || j.parish} extra={j.distance_band}
                    day={hasDateWindow(j) ? jobDayLabel(j) : j.date_needed ? formatShortDate(j.date_needed) : null} />
                </span>
                {j.pricing_mode === "quotes" ? (
                  <span className="shrink-0 text-ds-13 font-semibold text-foreground">{tr("home.fj.quotes")}</span>
                ) : (
                  <JobPrice
                    budget={j.budget}
                    effectiveFee={TIER_PERKS.free.platformFeePercent}
                    urgentFee={j.urgent_fee ?? 0}
                    helpersNeeded={crewSize(j)}
                    feeStamp={{ helper_fee_flat_cents: j.helper_fee_flat_cents, helper_fee_percent: j.helper_fee_percent }}
                  />
                )}
              </ListRow>
            ))}
          </div>
        </section>
  );
}

/**
 * The first-job Home (board 189): a five-step checklist from the member's real
 * profile, the open jobs nearest them (the Browse ranking, priced by the ONE
 * money component), an alerts card only while job alerts are off, and a plain
 * "How you get paid" from the shared payout constants.
 */
export function FirstJobHome({ profile, alertsOff, withGuide = false }: {
  profile: Profile | null;
  alertsOff: boolean;
  /** Home's new-member block is on screen (owner 11-14): it shows the jobs near them and its Get started guide holds
   *  steps (one checklist, never two), so this card keeps only "How you get paid". */
  withGuide?: boolean;
}) {
  const navigate = useNavigate();
  const near = useJobsNearYou(!withGuide);

  const skills = (profile?.skills ?? "").trim();
  // Owner ruling 2026-10-23: payout setup is paused while Stripe reviews our
  // account. An unfinished payout step leaves the checklist and the paused
  // notice sits under it instead.
  const setupPaused = usePayoutSetupPaused();
  const payoutsDone = profile?.stripe_payouts_enabled === true;
  // Not while the profile is still loading (null is not "not set up").
  const payoutStepPaused = setupPaused && !!profile && !payoutsDone;
  // AUD31-65: no ID step. Owner rule: the ID check happens once, at hire or first payout, never at sign-up, post,
  // buy or list (the hire and payout doors ask for it themselves).
  const allSteps = [
    { key: "skills", label: skills ? tr("home.fj.skillsWith", { skills }) : tr("home.fj.skills"), done: !!skills, go: () => navigate(SKILLS_FOCUS_PATH) },
    { key: "about", label: tr("home.fj.about"), done: !!profile?.avatar_url && !!(profile?.bio ?? "").trim(), go: () => navigate("/profile?tab=profile") },
    { key: "payouts", label: tr("home.fj.payouts"), done: payoutsDone, go: () => navigate("/profile?tab=payment") },
    { key: "apply", label: tr("home.fj.apply"), done: false, go: () => navigate("/jobs") },
  ];
  const steps = allSteps.filter((st) => st.key !== "payouts" || !payoutStepPaused);
  const jobs = near.data ?? [];

  return (
    <div className="flex flex-col gap-section" data-testid="first-job-home">
      {/* FTU-0098 (fix queue 12-03): the same card as Get started and the poster's first-job checklist. */}
      {!withGuide && <section aria-label={tr("home.fj.title")} className="liquid-glass p-card flex flex-col gap-1">
        <ChecklistProgress title={tr("home.fj.title")} steps={steps} />
        {payoutStepPaused && <Suspense fallback={null}><PayoutSetupPausedNotice compact className="mt-2" /></Suspense>}
      </section>}

      {!withGuide && <JobsNearYouList jobs={jobs} />}

      {alertsOff && !withGuide && (
        <section aria-label={tr("home.fj.alertsAria")} className="liquid-glass p-card flex items-center gap-3">
          <span className="flex-1 min-w-0">
            <span className="block text-ds-15 font-semibold text-foreground">{tr("home.fj.alertsTitle")}</span>
            <span className="block text-ds-13 text-muted-foreground">{tr("home.fj.alertsBody")}</span>
          </span>
          <Button type="button" variant="primary" size="sm" onClick={() => navigate("/profile?tab=notifications")} className="shrink-0 px-5 text-ds-15 font-semibold">
            {tr("home.fj.turnOn")}
          </Button>
        </section>
      )}

      {/* V-085 + FTU-0072 (fix queue 12-03): a card like every other section, with the same small all-caps label and one
          plain sentence, for whoever hires AND whoever works (never role-based); "Read more" opens both sides' words. */}
      <section aria-label={tr("home.fj.howPays")} data-how-paid="" className="liquid-glass p-card flex flex-col gap-1">
        <h2 className="text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">{tr("home.fj.howPays")}</h2>
        <details className="group">
          <summary className="min-h-11 flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
            <span className="flex-1 min-w-0 text-ds-14 text-foreground">{tr("home.fj.paysShort")}</span>
            <span className="shrink-0 text-ds-13 font-semibold text-primary group-open:hidden">{tr("home.fj.readMore")}</span>
            <span className="shrink-0 hidden text-ds-13 font-semibold text-primary group-open:inline">{tr("home.hide")}</span>
          </summary>
          <p className="text-ds-13 text-muted-foreground pb-2">{tr("home.fj.hireBody")}</p>
          <p className="text-ds-13 text-muted-foreground pb-2">
            {/* The day counts are the shared payout constants (the English reads STANDARD_PAYOUT_PHRASE / _WINDOW). */}
            {tr("home.fj.paidBody", { days: STANDARD_PAYOUT_DAYS_AFTER_APPROVAL, bankDays: STANDARD_PAYOUT_WINDOW_DAYS })}
          </p>
        </details>
      </section>
    </div>
  );
}

/**
 * A first-week checklist as ONE progress line (design audit A D2, owner approved 11-08): "<title> · 1 of 3", a segmented
 * bar (one segment per step, olive when done), then "Next: <the first step not done>" which goes where that step is
 * done. Shared by the first-job card and the poster's first-job card (UX-5) so the two look alike.
 * Guards: src/test/posterFirstJobCard.test.tsx, src/test/homeChecklistOneLine.test.tsx.
 */
export function ChecklistProgress({ title, subtitle, steps, rows, trailing }: {
  title: string;
  /** First launch 12-03: one muted line right under the title row (Get started: "Start anywhere. It's all one account."). */
  subtitle?: string;
  steps: { key: string; label: string; done: boolean; go: () => void }[];
  /** Drawn in place of the one "Next:" line: Home's Get started guide lists every step as its own row (owner 11-14,
   *  GetStartedGuide.tsx draws them, so their code loads with the guide and not with Home's first screen). */
  rows?: React.ReactNode;
  /** Beside the count, at the end of the title line (the guide's "Hide"). */
  trailing?: React.ReactNode;
}) {
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  return (
    <div data-checklist-progress="" className="flex flex-col">
      <div className="flex items-baseline gap-1.5">
        <h2 className="text-ds-15 font-semibold text-foreground">{title}</h2>
        <span className="text-ds-13 text-muted-foreground">· {tr("home.ck.count", { done: doneCount, total: steps.length })}</span>
        {trailing && <span className="ml-auto">{trailing}</span>}
      </div>
      {subtitle && <p data-checklist-subtitle="" className="mt-0.5 text-ds-13 text-muted-foreground">{subtitle}</p>}
      <div role="progressbar" aria-label={tr("home.ck.aria", { title, done: doneCount, total: steps.length })} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount} className="mt-2 flex gap-1">
        {/* Filled left to right by the count (coordinator 11-15: "2 of 4" lit segments 3 and 4 when the two done steps
            were listed last). The bar is a count, not a map of which step is done; the rows say that. */}
        {steps.map((s, i) => (
          <span key={s.key} data-segment={i} data-filled={i < doneCount ? "" : undefined} className={`h-1.5 flex-1 rounded-full ${i < doneCount ? "bg-primary" : "bg-border"}`} />
        ))}
      </div>
      {rows ?? (next && (
        <button type="button" onClick={next.go} data-checklist-next={next.key} className="min-h-11 w-full flex items-center gap-1.5 text-left text-ds-13 text-muted-foreground">
          <span className="min-w-0 flex-1">{tr("home.ck.next")} <span className="font-semibold text-foreground">{next.label}</span></span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </button>
      ))}
    </div>
  );
}

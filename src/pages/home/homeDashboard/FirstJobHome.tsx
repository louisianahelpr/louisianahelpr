import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { loadModule, untilReload } from "@/lib/loadModule";
import { useNavigate } from "react-router-dom";
import { ListRow } from "@/components/ui/ListRow";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { useHomePlace } from "./homePlace";
import { JobPrice } from "@/components/dashboard/JobPrice";
import { TIER_PERKS } from "@/lib/subscriptionTiers";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../../supabase/functions/_shared/escrowTiming";
import { STANDARD_PAYOUT_WINDOW_DAYS } from "@/lib/payoutTiming";
import { formatShortDate } from "@/lib/format";
import { hasDateWindow, jobDayLabel } from "@/lib/jobDateWindow";
import { JobMetaLine } from "@/components/job/JobMetaLine";
import { skillWords } from "@/lib/jobCategories";
import { getCity } from "@/lib/locationUtils";
import { ChecklistProgress } from "./ChecklistProgress";
import { JobAlertsCard } from "./jobAlertsOnDemand";
import type { Profile } from "@/components/profile/profileLanding/types";
import "@/lib/i18n/enHome";
import { getLang, rowPhrase, t as tr } from "@/lib/i18n/language";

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
/** FTU-0487: "Turn on job alerts" opens Notifications at the New job alerts row (useShowFollowScroll). FTU-0101: Home's
 *  card turns them on in place (JobAlertsCard); its "More settings" and Get started's step still open that row. */
export { JOB_ALERTS_PATH } from "./jobAlertsOnDemand";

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
  // FTU-0069 (Q3-05 review): the device fix, else the profile's place (homePlace.ts), so "near you" is near the member.
  const { place: loc, ready } = useHomePlace();
  return useQuery({
    queryKey: ["home", "jobs-near-you", loc?.lat ?? null, loc?.lng ?? null],
    enabled: enabled && ready,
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
                  <JobMetaLine className="text-ds-13 text-muted-foreground" place={getCity(j.location ?? "") || j.parish} extra={j.distance_band ? rowPhrase(j.distance_band) : null}
                    day={hasDateWindow(j) ? rowPhrase(jobDayLabel(j)) : j.date_needed ? formatShortDate(j.date_needed, getLang() === "es" ? "es-US" : "en-US") : null} />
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

  const skills = skillWords((profile?.skills ?? "").trim());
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
  // HSU-17: no "Apply to your first job" while there is no open job to apply to.
  const noJobs = near.isSuccess && near.data.length === 0;
  const steps = allSteps.filter((st) => (st.key !== "payouts" || !payoutStepPaused) && (st.key !== "apply" || !noJobs));
  const jobs = near.data ?? [];

  return (
    <div className="flex flex-col gap-section" data-testid="first-job-home">
      {/* FTU-0098 (fix queue 12-03): the same card as Get started and the poster's first-job checklist. */}
      {!withGuide && <section aria-label={tr("home.fj.title")} className="liquid-glass p-card flex flex-col gap-1">
        <ChecklistProgress title={tr("home.fj.title")} steps={steps} />
        {payoutStepPaused && <Suspense fallback={null}><PayoutSetupPausedNotice compact className="mt-2" /></Suspense>}
      </section>}

      {!withGuide && <JobsNearYouList jobs={jobs} />}

      {alertsOff && !withGuide && <JobAlertsCard userId={profile?.user_id ?? null} />}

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

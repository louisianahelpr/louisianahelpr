import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { jobCategoryLabel } from "@/lib/jobCategories";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { LandingProof, useProofLine } from "./LandingProof";
import { JOBS_SHELL, LandingBrowseShell, NO_JOBS_DECLUTTER_SHELL } from "./LandingBrowseShell";
import { FreshDeclutterSection } from "./FreshDeclutterSection";
import { useGuestSpanish } from "./useGuestSpanish";
import { JobMetaLine } from "@/components/job/JobMetaLine";
import { getCity } from "@/lib/locationUtils";
import { formatPriceExact } from "@/lib/format";
import { loadModule, untilReload } from "@/lib/loadModule";

/**
 * "Live now: Open jobs near you" (owner, 2026-10-23, landing option B): the
 * newest real open jobs, straight from open_jobs_browse, the same view the
 * public board reads (it already leaves out seed, ownerless and closed jobs,
 * and anon may read it). Nothing here is typed: no job, price or count is
 * written into the page.
 *
 * Loaded only when the section nears the screen, so the Supabase chunk never
 * joins the landing's first paint (the hero and useSectionsOpen keep the same
 * rule). A failed read says so and keeps the link to the board; an empty read
 * shows the Declutter listings in this place (D003, 11-10).
 */
/** Three jobs beside the finished-job card (owner 11-09: that card is the grid's first), four cards across from lg. */
const LIVE_JOBS_LIMIT = 3;
// FTU-1691: the guest take-home's setup-fee read, loaded beside the jobs read (never on the landing's first paint).
const onboardingFeeModule = () => loadModule(() => import("@/hooks/useOnboardingFee"));
/** One row's height: the skeleton's row (F011). */
const LIVE_JOBS_ROW_H = "h-[120px] lg:h-[176px]";
/** The finished-job card is at least a row tall, so it lines up with the cards beside it from lg. */
const LIVE_JOBS_ROW_H_MIN = "lg:min-h-[176px]";
/** One quiet retry before the failed state (a phone's network blip). */
const LIVE_JOBS_RETRY_MS = 1500;

const LIVE_JOBS_SELECT =
  "id, title, budget, date_needed, location, parish, category, pricing_mode, urgent_fee, helpers_needed, is_group_job, helper_fee_flat_cents, helper_fee_percent";

type LiveJob = {
  id: string;
  title: string;
  budget: number | string | null;
  date_needed: string | null;
  /** The view's masked place for a visitor (town, no street). JOB-043: the town leads, as Browse names it. */
  location?: string | null;
  parish: string | null;
  category: string | null;
  pricing_mode: string | null;
  urgent_fee?: number | string | null;
  helpers_needed?: number | null;
  is_group_job?: boolean | null;
  helper_fee_flat_cents?: number | string | null;
  helper_fee_percent?: number | string | null;
  /** The Helpr's take-home in dollars (computeNet, the /browse card's math), filled after load. */
  take_home?: number | null;
};

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ok"; jobs: LiveJob[] };

/**
 * Q104 (e2e-real-backend anon surface, 11-04: 19 requests in one route walk, budget 11): coming back to the landing
 * inside one page session re-read the same four jobs on every visit. A good answer is kept for LANDING_REUSE_MS and
 * drawn at once on the next visit, with no request; a failed read is never kept.
 */
export const LANDING_REUSE_MS = 5 * 60_000;
let recentJobs: { at: number; jobs: LiveJob[] } | null = null;
/** Tests only: forget the kept answer. */
export function forgetRecentLiveJobs() {
  recentJobs = null;
}
const keptJobs = () => (recentJobs && Date.now() - recentJobs.at < LANDING_REUSE_MS ? recentJobs.jobs : null);

/**
 * "$71" — the Helpr's take-home in exact cents, like the /browse card
 * (owner 2026-10-25, option A: the same job reads the same number on home and
 * browse; no caption, owner 2026-10-25: no fee talk on the card); a quotes
 * job has no set price. Without a computed take-home (an older percent-fee job,
 * which needs the viewer's tier) the poster's set price shows.
 */
export function liveJobPrice(j: Pick<LiveJob, "budget" | "pricing_mode" | "take_home">): string {
  if (j.pricing_mode === "quotes") return "Get quotes";
  const n = Number(j.budget);
  if (j.budget === null || !Number.isFinite(n) || n <= 0) return "Name a price";
  if (typeof j.take_home === "number" && Number.isFinite(j.take_home)) return `$${formatPriceExact(Math.max(0, j.take_home))}`;
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}


/** "Sat, Oct 24", read as a calendar date (no timezone shift). */
/**
 * JOB-043: the place a landing job card names: the town (getCity of the visitor's masked location), as /browse and
 * /search do (audit 11-21 P15), else "<parish> Parish", else nothing.
 */
export function liveJobPlace(j: Pick<LiveJob, "location" | "parish">, parishPattern = "{parish} Parish"): string | null {
  return getCity(j.location ?? "") || (j.parish ? parishPattern.replace("{parish}", j.parish) : null);
}

export function liveJobDate(d: string | null, locale = "en-US"): string | null {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return date.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
}

/**
 * FTU-0031: `onNoJobs` is for the landing (LandingBrowseSwitch), which already draws the Declutter grid right under
 * this section. With it, an empty read draws nothing here and tells the landing, which puts the no-jobs words on its
 * own grid, so the same six items never show twice. Without it (alone), the Declutter grid shows here as before (D003).
 */
export function LiveJobsSection({ onNoJobs }: { onNoJobs?: () => void } = {}) {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState<State>(() => {
    const kept = keptJobs();
    return kept ? { kind: "ok", jobs: kept } : { kind: "loading" };
  });
  // FTU-0056: "Try again" on the failed state starts the read over (a phone that just got its signal back).
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el || keptJobs()) return;
    let cancelled = false;
    const load = async (attempt = 0): Promise<void> => {
      try {
        // FTU-1691: a visitor has never been paid, so the take-home loses the one-time setup fee as it will after they
        // join (the same figure the job shows once signed in). The fee read starts now, beside the jobs read, so it
        // adds no round trip before the list shows. fetchOnboardingFeeCents reports its own failure; a failed read
        // leaves the fee out rather than hiding the jobs.
        // The import alone in its loader, the read on its result (dynamicImportThenDoesNoWork).
        const feeCentsP: Promise<number | null> = onboardingFeeModule()
          .then((m) => m ?? untilReload())
          .then((m) => m.fetchOnboardingFeeCents())
          .catch(() => null);
        const { supabase } = await import("@/integrations/supabase/client");
        // readJobsAheadOfDb: LIVE_JOBS_SELECT names helper_fee_percent, which the view gains in 20261025235701 (Q2400).
        const { readJobsAheadOfDb } = await import("@/lib/jobColumns");
        const { data, error } = await readJobsAheadOfDb(LIVE_JOBS_SELECT, (columns) => supabase
          .from("open_jobs_browse")
          .select(columns)
          .order("created_at", { ascending: false })
          .limit(LIVE_JOBS_LIMIT), { browseView: true });
        if (error) throw error;
        // The take-home with the /browse card's own math, loaded here (not at
        // module scope) so the landing's first paint stays as small as before.
        const { computeNet } = await import("@/components/dashboard/JobPrice");
        const [{ isGiveawayFixedPayJob }, feeCents] = await Promise.all([import("@/lib/helprFlatFee"), feeCentsP]);
        const feeDollars = (feeCents ?? 0) / 100;
        const jobs = ((data ?? []) as unknown as LiveJob[]).map((j) => {
          const budget = Number(j.budget);
          // A flat-stamped job (5% + 70c, every job since 10-21) prices without a
          // viewer tier; an older percent job has no tier for a guest, so it keeps
          // the set price.
          if (!Number.isFinite(budget) || budget <= 0 || j.helper_fee_flat_cents == null) return j;
          const helpers = j.is_group_job && j.helpers_needed ? j.helpers_needed : 1;
          const fee = isGiveawayFixedPayJob(j) ? 0 : feeDollars;
          const net = computeNet(budget, 0, Number(j.urgent_fee ?? 0), helpers, fee, j).netEarnings;
          return { ...j, take_home: Number.isFinite(net) ? net : null };
        });
        recentJobs = { at: Date.now(), jobs };
        if (!cancelled) setState({ kind: "ok", jobs });
      } catch (err) {
        // 11-04 13:40Z (iPhone Safari on /, error_logs 2a04fe45): one visitor saw the failed state and the log held
        // no cause, because this catch dropped it. A phone's network blip (or a chunk fetch) gets one quiet retry,
        // and a second failure is reported with its cause before the section says so.
        if (cancelled) return;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, LIVE_JOBS_RETRY_MS));
          if (!cancelled) return load(1);
          return;
        }
        void (async () => {
          try {
            const { report } = await import("@/lib/errorLogger");
            report(err, { tags: { source: "LiveJobsSection.load" } });
          } catch { /* the visible failed state below is the signal; logging must never throw */ }
        })();
        // Not silent: the section says the newest jobs did not load and keeps
        // the link to the full board (data-testid="landing-live-jobs-failed").
        setState({ kind: "failed" });
      }
    };
    // Every browser the app supports has IntersectionObserver; without one
    // (a test DOM) nothing is fetched and the board link still works.
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          void load();
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [tries]);

  const line = useProofLine();
  // F260q (owner 11-11): Spanish when the visitor's language is Spanish (enLanding.ts / esLanding.ts); the shell's
  // title, line and link are translated in LandingBrowseShell.
  const es = useGuestSpanish();
  const w = (key: string, english: string) => es?.[key] ?? english;
  const priceWords = (price: string) =>
    price === "Get quotes" ? w("landing.live.getQuotes", price) : price === "Name a price" ? w("landing.live.namePrice", price) : price;
  const noJobs = state.kind === "ok" && state.jobs.length === 0;
  useEffect(() => {
    if (noJobs) onNoJobs?.();
  }, [noJobs, onNoJobs]);
  // D003 (landing design audit 11-10, High): no open job means real Declutter listings here, never an empty card.
  if (noJobs) return onNoJobs ? null : <FreshDeclutterSection shell={NO_JOBS_DECLUTTER_SHELL} />;
  // The finished job is the grid's first card (owner 11-09, 10:31 PM: no block of its own), so the row holds it plus
  // the jobs: as many columns as cards (audit 2026-10-28 P5-6: never a half-empty row).
  const cols = 1 + (state.kind === "ok" ? Math.max(1, Math.min(state.jobs.length, LIVE_JOBS_LIMIT)) : LIVE_JOBS_LIMIT);

  return (
    <LandingBrowseShell
      sectionRef={ref}
      testId="landing-live-jobs"
      titleId="landing-live-jobs-title"
      title={JOBS_SHELL.title}
      line={line}
      seeAll={JOBS_SHELL.seeAll}
    >
      {state.kind === "failed" && (
        <>
          <ReportErrorScreen source="LiveJobsSection" title="Couldn't load the newest jobs." />
          <p className="text-ds-15" style={{ color: "var(--lp-body)" }} data-testid="landing-live-jobs-failed">
            {w("landing.live.failed", "We couldn’t load the newest jobs just now. The full board has every open job.")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            data-testid="landing-live-jobs-retry"
            onClick={() => {
              setState({ kind: "loading" });
              setTries((n) => n + 1);
            }}
          >
            {w("landing.tryAgain", "Try again")}
          </Button>
        </>
      )}
      {/* F011 (owner's UI audit 11-09): while loading, the finished job and ONE placeholder row on a phone (the jobs'
          row from lg). */}
      <ul
        className="grid gap-3 lg:gap-5 lg:[grid-template-columns:repeat(var(--live-n),minmax(0,1fr))]"
        style={{ "--live-n": cols } as React.CSSProperties}
        data-testid={state.kind === "ok" && state.jobs.length > 0 ? "landing-live-jobs-list" : "landing-live-jobs-grid"}
      >
        <li className={LIVE_JOBS_ROW_H_MIN} data-landing-proof-card="">
          <LandingProof />
        </li>
        {state.kind === "loading" &&
          Array.from({ length: LIVE_JOBS_LIMIT }, (_, i) => (
            <li key={i} aria-hidden data-testid="landing-live-jobs-skeleton" className={`rounded-2xl ${LIVE_JOBS_ROW_H} ${i > 0 ? "hidden lg:block" : ""}`} style={{ background: "var(--lp-subtle)" }} />
          ))}
        {state.kind === "ok" &&
          state.jobs.slice(0, LIVE_JOBS_LIMIT).map((j) => {
            const date = liveJobDate(j.date_needed, es ? "es-US" : "en-US");
            // JOB-043: the town first (getCity), as /browse and /search name it (audit 11-21 P15); the parish only when
            // the job has no town.
            const parish = liveJobPlace(j, w("landing.live.parish", "{parish} Parish"));
            const where = parish || date;
            // Design audit areas 11-18 #7: the date never breaks inside itself ("Sat, Dec" over a lone "5"). Polish audit
            // 11-27 #3: the shared details line (pin, calendar), so a line can no longer end on a "·"
            // ("East Baton Rouge Parish ·" over "Sat, Dec 5"); each part is one unbreakable run.
            const whereLine = <JobMetaLine place={parish} day={date} />;
            return (
              <li key={j.id} data-live-job="">
                <Link
                  to={`/browse?job=${encodeURIComponent(j.id)}`}
                  // Design audit 11-17 #32: at 1440 the prices sat at different heights (a two-line place under one
                  // price pushed it up). From lg the card stacks from the top and the title keeps two lines' room, so
                  // every price starts on one line across the row.
                  className="h-full rounded-2xl p-4 lg:p-6 flex lg:flex-col items-center lg:items-stretch justify-between lg:justify-start gap-3 transition-colors"
                  style={{ background: "var(--lp-ground)", color: "var(--lp-ink)" }}
                >
                  <span className="flex flex-col gap-1 lg:gap-3 min-w-0">
                    {j.category && (
                      <span className="hidden lg:block text-ds-13 font-semibold" style={{ color: "var(--lp-action-strong)" }}>
                        {w(`jc.${j.category}`, jobCategoryLabel(j.category))}
                      </span>
                    )}
                    <span className="text-ds-16 lg:text-ds-18 font-semibold line-clamp-2 break-words lg:min-h-[2lh]" title={j.title}>{j.title}</span>
                    {where && (
                      <span className="lg:hidden text-ds-13" style={{ color: "var(--lp-body)" }}>{whereLine}</span>
                    )}
                  </span>
                  <span className="flex flex-col gap-3 shrink-0 text-right lg:text-left">
                    <span className="landing-serif-text text-ds-24 lg:text-ds-32">{priceWords(liveJobPrice(j))}</span>
                    {where && (
                      <span className="hidden lg:block text-ds-14" style={{ color: "var(--lp-body)" }}>{whereLine}</span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
      </ul>
      {/* V-051 (visual audit 12-21): who runs it, right under the first real jobs, not only in the footer. */}
      <p className="text-ds-14 lg:text-ds-15" style={{ color: "var(--lp-body)" }} data-landing-built-here="">
        {w("landing.live.builtHere", "Built and run in Delcambre, Louisiana.")}
      </p>
    </LandingBrowseShell>
  );
}

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatName } from "@/lib/utils";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { MapPin, Calendar, Home, Loader2, Share2 } from "lucide-react";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { useAuthReady } from "@/hooks/useAuthReady";
import { unwrap } from "@/lib/supabaseResult";
import { getCategoryIcon } from "@/lib/categoryIcons";
import { formatPriceExact } from "@/lib/format";
import { posterPaidDollars } from "@/lib/posterJobCost";
import { shareFileNative, shareNative } from "@/lib/nativeShare";
import { report } from "@/lib/errorLogger";
import {
  buildHomeHistoryPdf,
  buildHomeHistorySummaryLines,
  formatHelperList,
  formatRecordDate,
  type HomeHistoryDocumentInput,
} from "@/lib/homeHistoryDocument";
import { categoryLabels } from "@/components/job-card/activityConstants";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { useFeedPhase } from "@/hooks/useFeedPhase";
import { JOB_READABLE_COLUMNS, readJobsAheadOfDb, readableJobRows, type ReadableJobRow } from "@/lib/jobColumns";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { useAgeGate } from "@/hooks/useAgeGate";
import { wordInLang } from "@/lib/i18n/inLang";

// jobs.offered_to_helper_id is not selectable (20260915045110): named columns.
type Job = ReadableJobRow;

/** `group_job_helpers` — a group job's full roster, the source `release-payout`
 *  fans transfers across. `jobs.helper_id` only ever holds the lead. */
interface GroupRosterRow {
  job_id: string;
  helper_id: string;
  joined_at: string | null;
}

interface CompletedJobWithHelper extends Job {
  /** EVERY Helpr who did the job, not just the lead. Empty when unresolved. */
  helperNames: string[];
  /** The poster's `profiles.full_name`, for the exported record's header. */
  ownerName: string | null;
}

/**
 * This page bills itself as "your home's permanent service history — who came
 * out, what it cost, and when". Two things follow from that sentence and
 * neither used to hold:
 *
 *  1. "WHEN" is the day the work was DONE, not the day the job was posted.
 *     Every date and every year heading was read off `created_at`, so a job
 *     posted in December and finished in January filed under the wrong year
 *     and showed the wrong date on a record a homeowner may hand to a buyer,
 *     an insurer or an appraiser.
 *  2. The date must be the PLATFORM's day. `formatTimestamp` (lib/format.ts)
 *     formats in the reader's own zone; `src/lib/workRecordDocument.ts` was
 *     fixed for exactly this today, because a job stamped
 *     `2026-08-01T00:00:00Z` printed as July everywhere in the United States.
 *     Grouping had the same bug one level up — `new Date(...).getFullYear()`
 *     is the DEVICE's year, so a job completed at 8pm Central on Dec 31 filed
 *     under the following year.
 */
const PLATFORM_TIME_ZONE = "America/Chicago";

/** The day the work actually happened, best-available. */
function serviceDate(job: Pick<Job, "created_at"> & { poster_completed_at?: string | null; helper_completed_at?: string | null }): string {
  return job.poster_completed_at ?? job.helper_completed_at ?? job.created_at;
}

/* `formatDate` lived here as its own copy of the same
   `toLocaleDateString(..., { timeZone: PLATFORM_TIME_ZONE })` the exported
   record now needs. It moved to `homeHistoryDocument.formatRecordDate` so the
   card and the PDF built FROM that card cannot print two different days for
   one job. */

/** The calendar year of an instant, in the platform's zone. */
function platformYear(dateStr: string): number {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return NaN;
  return Number(d.toLocaleDateString("en-CA", { timeZone: PLATFORM_TIME_ZONE }).slice(0, 4));
}

/**
 * FTU-0644: work that is not about a home (a dog walk, an errand, a delivery) is not part of a home's service record.
 * It stays one tap away ("Show all finished jobs"), never deleted.
 */
export const NON_HOME_CATEGORIES: ReadonlySet<string> = new Set(["errands", "delivery", "pet_care", "events", "declutter_help", "auto_repair"]);

/** FTU-0644: the place a record is filed under, the same words the card prints. */
export function recordPlace(job: Pick<Job, "parish" | "location">): string | null {
  return job.parish ?? job.location ?? null;
}

function groupByYear(jobs: CompletedJobWithHelper[]): { year: number; jobs: CompletedJobWithHelper[] }[] {
  const map = new Map<number, CompletedJobWithHelper[]>();
  // Order by the same instant the headings and labels use, so the list can't
  // read out of sequence against its own dates (the query still sorts by
  // created_at, which is a different ordering once completion dates differ).
  const ordered = [...jobs].sort(
    (a, b) => new Date(serviceDate(b)).getTime() - new Date(serviceDate(a)).getTime(),
  );
  for (const job of ordered) {
    const year = platformYear(serviceDate(job));
    if (!map.has(year)) map.set(year, []);
    map.get(year)!.push(job);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, jobs]) => ({ year, jobs }));
}

/**
 * HomeHistory — the Profile "Home History" tab.
 *
 * Was the standalone route `/home-history` until 2026-09-02. It was only ever
 * reached FROM Profile's own chrome, so it was a Profile tab implemented as a
 * route. It now renders the canonical tab body — <ProfileTabBody> under a
 * ProfileTabHeader — and NOT AppPage: AppPage is AppShell + that header, and
 * Profile.tsx already owns the AppShell, so keeping it would nest two 100dvh
 * viewport locks. The record grows without bound (every completed job, for the
 * life of the house) and scrolls in the AppShell container Profile owns.
 */
const HomeHistory = ({ onBack }: { onBack?: () => void }) => {
  const navigate = useNavigate();
  // Q1586(c): a saved birthday under 18 greys this Post entry out; a tap says why.
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  const { user } = useAuthReady();
  const userId = user?.id;

  const { data, isLoading, isError, refetch, status, fetchStatus } = useQuery({
    queryKey: ["home-history", userId],
    enabled: !!userId,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    queryFn: async () => {
      if (!userId) return [] as CompletedJobWithHelper[];

      // Fetch completed jobs where this user is the poster (customer)
      // onboarding_fee_amount (Q1346) is ahead of db-deploy: retried without it.
      const jobsRes = await readJobsAheadOfDb(`${JOB_READABLE_COLUMNS}, onboarding_fee_amount`, (columns) =>
        supabase
          .from("jobs")
          .select(columns)
          .eq("customer_id", userId)
          .eq("status", "completed")
          .order("created_at", { ascending: false }),
      );
      const jobs = readableJobRows<Job>(unwrap(jobsRes));

      if (jobs.length === 0) return [] as CompletedJobWithHelper[];

      // WHO CAME OUT — resolved from the CANONICAL columns, in this order.
      //
      // This used to be a single read of `applications WHERE status='accepted'`,
      // which is not where the app records who did a job. It is one of the ways
      // a job can ACQUIRE a helper, and the least universal one:
      //
      //   * INSTANT BOOK and DIRECT OFFERS never create an accepted application
      //     at all — `jobs.helper_id` is stamped straight away — so every one of
      //     those jobs lost its "done by" line entirely, silently, on the record
      //     that exists to say who came out. Measured 2026-09-01 against the
      //     mocked fixture: of three completed jobs, only the one with an
      //     accepted application rendered a name.
      //   * GROUP JOBS put ONE member in `jobs.helper_id` and the whole roster
      //     in `group_job_helpers` — the same split `release-payout/index.ts:162`
      //     and `useProfileTabData.ts:156` already read, because payouts fan out
      //     across that roster. Keyed by job id, the old Map kept whichever
      //     accepted application came last, so a three-Helpr job printed one
      //     name and the other two vanished from the property's history.
      //
      // So: `jobs.helper_id` is the lead, `group_job_helpers` supplies the rest
      // of a group roster, and the accepted application survives ONLY as a
      // fallback for legacy rows whose `helper_id` was never backfilled.
      const jobIds = jobs.map((j) => j.id);
      const groupIds = jobs.filter((j) => j.is_group_job).map((j) => j.id);

      const [appsRes, rosterRes] = await Promise.all([
        supabase
          .from("applications")
          .select("job_id, helper_id")
          .in("job_id", jobIds)
          .eq("status", "accepted"),
        groupIds.length
          ? supabase
              .from("group_job_helpers")
              .select("job_id, helper_id, joined_at")
              .in("job_id", groupIds)
          : Promise.resolve({ data: [] as GroupRosterRow[], error: null }),
      ]);
      const apps = unwrap(appsRes) as { job_id: string; helper_id: string }[];
      const roster = unwrap(rosterRes) as GroupRosterRow[];

      // job_id → helper ids, in the order they should be read out.
      const idsByJob = new Map<string, string[]>();
      const addHelper = (jobId: string, helperId: string | null | undefined) => {
        if (!helperId) return;
        const list = idsByJob.get(jobId) ?? [];
        if (!list.includes(helperId)) list.push(helperId);
        idsByJob.set(jobId, list);
      };
      for (const j of jobs) addHelper(j.id, j.helper_id);
      for (const r of [...roster].sort((a, b) => (a.joined_at ?? "").localeCompare(b.joined_at ?? ""))) {
        addHelper(r.job_id, r.helper_id);
      }
      for (const app of apps) addHelper(app.job_id, app.helper_id);

      // The OWNER's own row rides along with the helpers'. The exported record
      // names the property owner, and the authoritative spelling of that name
      // is `profiles.full_name` — not `user_metadata.full_name`, which is a
      // copy taken at signup and never updated by a profile rename.
      const helperIds = [...new Set([...idsByJob.values()].flat())].filter((id) => id !== userId);
      // Polish audit 11-27 #132: the Helprs' names come from get_safe_profiles, not `profiles`. RLS lets a member read
      // only their OWN profiles row (pg_policies, read 2026-11-28), so the old one-select read came back with no
      // Helpr rows and every job said "done by a Helpr" (the same class as GroupJobHelpers, Q1382). The owner's own
      // row still comes from `profiles`. Guard: src/pages/profile/HomeHistory.test.tsx (RLS-true mock).
      const [ownRes, safeRes] = await Promise.all([
        supabase.from("profiles").select("user_id, full_name").eq("user_id", userId),
        helperIds.length
          ? supabase.rpc("get_safe_profiles", { user_ids: helperIds })
          : Promise.resolve({ data: [] as { user_id: string; full_name: string | null }[], error: null }),
      ]);
      const profiles = [
        ...(unwrap(ownRes) as { user_id: string; full_name: string | null }[]),
        ...((unwrap(safeRes) ?? []) as { user_id: string; full_name: string | null }[]),
      ];
      // Your own name in full; every other member as "Marcus T." (owner 2026-10-21: we never show a
      // member's last name, only its first letter; this reverses the earlier full-name record).
      // A member with no name on file is "a Helpr" (spec v2 rebuild 2026-10-21:
      // "done by Name not on file" read as a data error on a permanent record).
      const profileMap = new Map(
        profiles.map((p) => [
          p.user_id,
          p.user_id === userId ? (p.full_name ?? "").trim() || "Name not on file" : formatName(p.full_name, "a Helpr"),
        ]),
      );

      return jobs.map((j) => ({
        ...j,
        ownerName: profileMap.get(userId) ?? null,
        helperNames: (idsByJob.get(j.id) ?? []).map(
          (id) => profileMap.get(id) ?? "a Helpr",
        ),
      })) as CompletedJobWithHelper[];
    },
  });

  // FTU-0644: home work first; other finished jobs behind one toggle; a place filter once records span places.
  const [showAll, setShowAll] = useState(false);
  const [place, setPlace] = useState<string | null>(null);
  const homeJobs = useMemo(() => (data ?? []).filter((j) => !NON_HOME_CATEGORIES.has(j.category ?? "other")), [data]);
  // With no home work at all, the other jobs show (an empty page with a hidden list helps no one).
  const otherCount = homeJobs.length > 0 ? (data ?? []).length - homeJobs.length : 0;
  const kindJobs = showAll || otherCount === 0 ? (data ?? []) : homeJobs;
  const places = useMemo(() => [...new Set(kindJobs.map(recordPlace).filter((p): p is string => !!p))], [kindJobs]);
  const placeOn = place !== null && places.includes(place) ? place : null;
  const shown = useMemo(() => (placeOn ? kindJobs.filter((j) => recordPlace(j) === placeOn) : kindJobs), [kindJobs, placeOn]);
  const grouped = useMemo(() => groupByYear(shown), [shown]);
  const loading = isLoading && !data;
  // Q571: offline with nothing loaded is not "No finished jobs yet".
  const offlineEmpty = useFeedPhase({ status, fetchStatus }) === "offline-empty";
  const [isSharing, setIsSharing] = useState(false);

  /**
   * Hand the record over as a real FILE.
   *
   * `<a download>`, `blob:`/`data:` URLs and `window.print()` are all inert in
   * the Capacitor WKWebView (CLAUDE.md), so none of them is the export for a
   * page that ships inside the app. This is the same path /work-record uses:
   * build the PDF, hand `shareFileNative` a `.pdf` with a real extension, and
   * let it choose the OS share sheet (Save to Files, Mail, Print, AirDrop) on
   * native or a download on web. Nothing here knows which branch ran.
   */
  /** Reads `grouped`, not the raw rows, so the record's order is the SCREEN's order. */
  function documentInput(): HomeHistoryDocumentInput {
    return {
      ownerName: data?.[0]?.ownerName ?? null,
      generatedAt: new Date(),
      // The SAME order the screen shows, and the same per-job figures — a
      // record that disagrees with the page it was exported from is worse than
      // no record.
      jobs: grouped.flatMap(({ jobs: yearJobs }) =>
        yearJobs.map((j) => ({
          title: j.title,
          category: categoryLabels[j.category ?? "other"] ?? "Other",
          serviceDate: serviceDate(j),
          helpers: j.helperNames,
          paid: posterPaidDollars(j),
          where: j.parish ?? j.location ?? null,
        })),
      ),
    };
  }

  async function handleShare() {
    // Building the PDF is async, so a double tap would stage two files and open
    // two sheets. Same guard, same shape, as /work-record's.
    if (!data || data.length === 0 || isSharing) return;
    setIsSharing(true);
    const input = documentInput();
    try {
      const file = await buildHomeHistoryPdf(input);
      const outcome = await shareFileNative({
        ...file,
        title: "Helpr Home Service Record",
        dialogTitle: "Share my home service record",
        source: "homeHistory",
        // This screen states the download in its own terms below, so the
        // generic confirmation would stack on top of it.
        suppressDownloadConfirmation: true,
      });
      // The web branch is a silent write to ~/Downloads and the page is
      // pixel-identical afterwards — the bare `toast(...)` callable, NOT
      // `toast.success`, which `src/lib/toastPolicy.ts` no-ops app-wide.
      if (outcome === "downloaded") {
        toast("Home record saved", { description: `${file.fileName} — attach it or print it.` });
      }
    } catch (err) {
      // The PDF couldn't be built (offline, chunk-load failure). Fall back to
      // the text summary — and note there is still NO url on it.
      report(err, { severity: "error", tags: { source: "homeHistory.buildPdf" } });
      await shareNative({
        title: "My Helpr home service record",
        text: buildHomeHistorySummaryLines(input).join("\n"),
        dialogTitle: "Share my home service record",
      });
    } finally {
      setIsSharing(false);
    }
  }

  return (
    // The canonical Profile tab body: <ProfileTabBody> under a ProfileTabHeader,
    // matching every other tab. Profile.tsx owns the AppShell and the centered
    // content column that used to come from AppPage.
    <ProfileTabBody>
      <ProfileTabHeader title="My home's job history" onBack={onBack} />
      {/* The shared section rhythm (--section-gap, Q191) between the
          per-year timeline sections — was a hand-typed space-y-5. */}
      <div className="space-y-section">
        {/* The SAME placeholder this tab showed a moment ago while its chunk
            loaded — not a second, differently-shaped one. It used to be three
            JobCardSkeletons: job-card rows with badge chips, a price tile and
            an apply-button footer, standing in for content that is nothing of
            the kind. See ProfileTabBodyReserve. */}
        {loading && <ProfileTabBodyReserve tab="home_history" />}

        {offlineEmpty && (
          <OfflineEmptyState
            body="Your home's service history will load here as soon as you're back online."
            onRetry={() => void refetch()}
          />
        )}

        {isError && !loading && !offlineEmpty && (
          <ErrorState
            variant="inline"
            title="We couldn't load your home history"
            onRetry={() => refetch()}
          />
        )}

        {/* House empty state — the same eyebrow / title / body / CTA shape
            (and shared card) that Browse and Messages use, instead of the
            bespoke copy of it this page used to carry. Same message, one
            fewer hand-rolled surface. */}
        {!loading && !isError && !offlineEmpty && (data ?? []).length === 0 && (
          <EmptyState
            variant="inline"
            icon={Home}
            title="No finished jobs yet"
            // V-354 (audit 12-16): no line starting with a dash. V-355: a faded example row and one line on why the
            // list helps, so a first-timer can picture the page once it fills in.
            body={
              <>
                <span className="block">Every finished job is saved here: who did it, what it cost, and the date. It's your home's service record.</span>
                <span data-home-history-sample="" className="mt-3 block rounded-xl border border-dashed border-border px-3 py-2 text-left">
                  <span className="block text-ds-11 font-semibold uppercase tracking-[0.06em] text-muted-foreground">Example</span>
                  <span className="block text-ds-13 text-muted-foreground">Lawn mowing · Mar 3 · $60 · done by Jordan B.</span>
                </span>
                <span className="mt-3 block">Handy for warranties, insurance, or selling your house.</span>
              </>
            }
            action={
              <span className="flex flex-col items-center gap-2">
                <BarkPillButton onClick={ageGate("post", () => navigate("/post-job"))} {...ageGatedProps("post")}>
                  Post your first job
                </BarkPillButton>
                {/* V-357 (audit 12-16): what posting costs, in the words the town pages already use (pub.town.free). */}
                <span data-home-history-cost="" className="text-ds-13 text-muted-foreground">
                  {wordInLang("pub.town.free", "Posting is free and you set the price. You see the full total before you pay.")}
                </span>
              </span>
            }
          />
        )}

        {/* SHARE THE RECORD — the export this page shipped without.
            /work-record, the helper-side twin on the same `.doc-card` surface,
            has had "Share record (PDF)" since 2026-08-31; this page promised "a
            permanent service history" a homeowner could hand to a buyer, an
            insurer or an appraiser and gave them no way to hand it to anybody.

            Same control, same treatment, same path as /work-record's — bark
            tint, bark hairline, bark type — so the two records read as one
            product rather than two authors. NOT `btn-grad-primary`: the gloss
            is the app's mark for a primary ACTION on a task screen, and both
            document screens deliberately wear the quieter document-export
            treatment. Parity with the sibling is what decides it.

            POSITION deviates from /work-record on purpose. There the sheet is
            one fixed card, so the control sits under it. Here the record is an
            unbounded list — every completed job for the life of the house — and
            an export parked below forty entries is an export nobody finds. It
            leads, which is also the order someone opening this screen to send
            it to their insurer actually wants. */}
        {!loading && !isError && (data ?? []).length > 0 && (
          <div data-print-hide className="flex">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => { void handleShare(); }}
              disabled={isSharing}
              aria-busy={isSharing}
              className="flex-1 sm:flex-none"
            >
              {isSharing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
              {isSharing ? "Preparing record\u2026" : "Share record (PDF)"}
            </Button>
          </div>
        )}

        {/* FTU-0644: one pill per place once the record spans more than one (a home and a rental, say). */}
        {!loading && !isError && places.length > 1 && (
          <div data-home-history-places="" role="group" aria-label="Filter by place" className="flex flex-wrap gap-2">
            {[null, ...places].map((p) => (
              <button
                key={p ?? "all"}
                type="button"
                aria-pressed={placeOn === p}
                onClick={() => setPlace(p)}
                className={`min-h-[44px] px-3.5 rounded-full text-ds-13 font-semibold transition-colors ${placeOn === p ? "btn-grad-primary text-[hsl(var(--parchment))]" : "bg-secondary/60 text-foreground ctl-tint"}`}
              >
                {p ?? "All places"}
              </button>
            ))}
          </div>
        )}

        {/* The year rule is a DIVIDER, so it only earns its place when there
            is something to divide. With a single year on the page it labels
            the whole list twice over — every card already prints its own full
            date — and "2026 ——— 1 job" was heavier chrome than the one entry
            underneath it. Two or more years and it goes back to doing real
            work. */}
        {!loading && !isError && grouped.map(({ year, jobs }) => (
          <section key={year}>
            {grouped.length > 1 && (
              <div className="flex items-center gap-3 mb-3">
                <span
                  className="font-sans font-semibold text-ds-13 tabular-nums"
                  style={{ color: "hsl(var(--ink-deep))" }}
                >
                  {year}
                </span>
                <div className="flex-1 h-px" style={{ background: "hsl(var(--olivewood) / 0.12)" }} />
                <span className="text-ds-10 text-muted-foreground">{jobs.length} {jobs.length === 1 ? "job" : "jobs"}</span>
              </div>
            )}

            {/* Timeline. The spine (dot + connector line) is only drawn once
                there are at least TWO entries to connect: with one card the
                line has nothing to run between and the lone dot reads as a
                stray UI artifact hanging off the left edge rather than as a
                timeline. Below the threshold the group renders as a plain
                stack and reclaims the 20px rail. */}
            <div className={jobs.length > 1 ? "relative pl-5" : "relative"}>
              {/* Vertical connector line */}
              {jobs.length > 1 && (
                <div
                  className="absolute left-[7px] top-3 bottom-3 w-px"
                  style={{ background: "hsl(var(--olivewood) / 0.15)" }}
                />
              )}

              <div className="space-y-3">
                {jobs.map((job) => {
                  const Icon = getCategoryIcon(job.category);
                  const cat = job.category ?? "other";
                  const label = categoryLabels[cat] ?? "Other";

                  return (
                    <div key={job.id} data-home-history-row="" className="relative">
                      {/* Timeline dot */}
                      {jobs.length > 1 && (
                        <div
                          className="absolute -left-5 top-4 w-3.5 h-3.5 rounded-full border-2 z-10"
                          style={{
                            background: "hsl(var(--parchment))",
                            borderColor: "hsl(var(--bark) / 0.35)",
                          }}
                        />
                      )}

                      {/* Job card. DELIBERATE deviation from the
                          `rounded-2xl liquid-glass p-card` card convention — a
                          plain white liquid-glass fill would make these
                          timeline entries read as app cards floating over the
                          page rather than as entries on a single record
                          sheet. Uses `.doc-card`, the SAME document-surface
                          material /work-record uses (the
                          document surface ladder in index.css) — this used
                          to hand-roll a `parchment/0.70` fill that measured
                          2-6/255 from the page canvas (a card that did not
                          read as a sheet, just a slightly different patch of
                          page), the exact contrast bug already fixed on its
                          two siblings. `.doc-card` sets material only
                          (fill/border/shadow); the geometry classes below are
                          unchanged. */}
                      <div
                        className="rounded-[20px] border border-border bg-card p-4 space-y-2.5"
                      >
                        {/* Top row: category badge + title */}
                        <div className="flex items-start gap-2.5">
                          <div
                            className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-primary/10 text-primary"
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                              <span
                                className="inline-flex items-center text-ds-12 font-semibold text-primary"
                              >
                                {label}
                              </span>
                            </div>
                            {/* FTU-0644: a record opens its job (receipt, photos, the Helpr). */}
                            <p className="text-ds-14 font-semibold leading-snug" style={{ color: "hsl(var(--ink-deep))" }}>
                              <Link to={`/jobs/${job.id}`} data-home-history-open="" className="hover:underline underline-offset-2">
                                {job.title}
                              </Link>
                            </p>
                            {job.helperNames.length > 0 && (
                              <p className="text-ds-11 text-muted-foreground mt-0.5">
                                done by{" "}
                                <span className="font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
                                  {formatHelperList(job.helperNames)}
                                </span>
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Meta row */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1 text-ds-11 text-muted-foreground">
                            <Calendar className="w-3 h-3 shrink-0" />
                            {formatRecordDate(serviceDate(job))}
                          </span>
                          {/* A currency symbol is typography, not an icon: the
                              "$" belongs in the same text node as the digits.
                              A DollarSign glyph beside the amount rendered as
                              "$ 200" — wrong stroke weight, a gap in the
                              middle of the figure, and no tabular alignment. */}
                          {/* WHAT IT COST, not what it was listed at. This
                              printed `job.budget` under a page that promises
                              "what it cost" — but the poster's card was charged
                              budget + service fee + urgent tip + LA sales tax
                              (see posterJobCost.ts). On a $640 job at an 11%
                              fee that is a $70 gap on a document a homeowner
                              may hand an insurer. `formatPriceExact`, not
                              `formatPrice`: a derived total carries cents (tax
                              does), and rounding a record's figure to whole
                              dollars is how it stops reconciling. The word
                              "paid" is part of the number — an unlabelled
                              figure here reads as the listing price, which is
                              exactly the thing it no longer is. */}
                          {posterPaidDollars(job) > 0 && (
                            <span className="inline-flex items-center gap-1 text-ds-11 font-medium tabular-nums" style={{ color: "hsl(var(--accent-ink))" }}>
                              ${formatPriceExact(posterPaidDollars(job))}
                              <span className="font-normal text-muted-foreground">paid</span>
                            </span>
                          )}
                          {job.location && (
                            <span className="inline-flex items-center gap-1 text-ds-11 text-muted-foreground">
                              <MapPin className="w-3 h-3 shrink-0" />
                              {job.parish ?? job.location}
                            </span>
                          )}
                        </div>

                        {/* Description excerpt */}
                        {job.description?.trim() && (
                          <p
                            className="font-sans text-ds-12 leading-snug line-clamp-2"
                            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                          >
                            {job.description}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        ))}

        {/* FTU-0644: the finished jobs that are not home work (pet care, errands, deliveries), one tap away. */}
        {!loading && !isError && otherCount > 0 && (
          <div className="flex justify-center">
            <Button type="button" variant="ghost" data-home-history-show-all="" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show home jobs only" : `Show all finished jobs (${otherCount} more)`}
            </Button>
          </div>
        )}
      </div>
    </ProfileTabBody>
  );
};

export default HomeHistory;

import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { PopoverPillTrigger } from "@/components/ui/PopoverPillTrigger";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";
import { ResultsAnnouncer } from "@/components/ui/ResultsAnnouncer";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { SCHEDULE_LAYOUT_CLASS } from "@/components/profile/scheduleLayout";
import { ChevronLeft, ChevronRight, CalendarDays, Search, Plus, ListFilter } from "lucide-react";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import type { ReadableJobRow } from "@/lib/jobColumns";
import { todayLocalISO } from "@/lib/dateUtils";
import { tierFeePercent } from "@/lib/subscriptionTiers";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { ProfileSectionError } from "@/components/profile/ProfileSectionError";

import { ScheduleCard } from "@/components/profile/schedule/ScheduleCard";
import { DayOffToggle } from "@/components/profile/schedule/DayOffToggle";
import { useDaysOff } from "@/hooks/useDaysOff";

// jobs.offered_to_helper_id is not client-selectable (20260915045110).
type Job = ReadableJobRow;

interface ScheduleTabProps {
  postedJobs: Job[];
  assignedJobs: Job[];
  loading: boolean;
  userId: string;
  onBack: () => void;
  /** When the parent owns the tab header (e.g. the merged
      Schedule + Availability tab), suppress the local one so the
      surface doesn't render two stacked headers. Default false to
      preserve standalone behavior. */
  hideHeader?: boolean;
  /** FTU-1394: the schedule read failed. The tab says so (with a retry) instead of "Calendar's clear". */
  loadError?: boolean;
  onRetry?: () => void;
}

type UpcomingFilter = "all" | "posted" | "working";
/** FTU-1397: the Upcoming list shows this many, then "Showing the next 10" with a link to the full list. */
const UPCOMING_CAP = 10;

const UPCOMING_FILTERS: { value: UpcomingFilter; label: string }[] = [
  // V-399 (audit 12-16): "All jobs", not a bare "All" (all what?).
  { value: "all", label: "All jobs" },
  { value: "posted", label: "Posted" },
  // FTU-0651 / FTU-1396 (fix queue 12-3 Q3-28): jobs you're booked on, named as the Jobs tabs name them.
  { value: "working", label: "Working" },
];
/** FTU-0630: the filter's name in the reader's language. */
const upcomingFilterWord = (value: UpcomingFilter) =>
  wordInLang(`jt.sched.show.${value}`, UPCOMING_FILTERS.find((f) => f.value === value)?.label ?? "");

/**
 * The tab's two-column layout (VN-41, owner 2026-09-15: "Side by side").
 *
 * The owner saw a ~280px calendar floating in a full-width card with ~650px of
 * blank card either side of it, and the Upcoming jobs list pushed below it. At
 * 1024px and up the calendar takes the LEFT column and the list takes the
 * RIGHT, both starting at the same top edge (`items-start`, so a short list
 * does not stretch the calendar card and vice versa).
 *
 * The calendar column is `clamp(320px, 42%, 480px)` — about 5/12 of the
 * content width, never narrower than a usable month grid and never wider than
 * 480px — and the list gets the rest (`minmax(0,1fr)`, so a long job title
 * truncates instead of widening the track past the viewport). Against the
 * Profile content box: 1440 with the rail open is ~1144px wide, so the
 * calendar lands at 480 and the list at ~640; 1024 with the rail open is
 * ~728px, so 320 / ~384.
 *
 * `min-[1024px]`, NOT `lg:`. This project's `lg` is 900 (tailwind.config.ts —
 * it has to match WEB_DESKTOP_QUERY), and at 900 with the 248px rail open the
 * content box is ~604px: two columns there would squeeze the list to ~260px.
 * Below 1024 the page stacks exactly as before, calendar then list; the gap
 * is `gap-section` (--section-gap, Q191: 12px on a phone, 16px from sm),
 * the same rhythm as every other Profile tab's section stack.
 *
 * While loading, the tab shows the shared ProfileTabBodyReserve (Q169) and
 * the whole layout arrives at once. Pinned by ScheduleTab.layout.test.tsx,
 * which compiles this string through the real Tailwind config.
 */
export { SCHEDULE_LAYOUT_CLASS }; // re-exported for the layout test; lives in ./scheduleLayout so the placeholder draws the same grid (Q2013)

export function ScheduleTab({ postedJobs, assignedJobs, loading, userId, onBack, hideHeader = false, loadError = false, onRetry }: ScheduleTabProps) {
  // The viewer's own tier rate — the fallback used for assigned jobs whose
  // stamped fee isn't yet authoritative. Resolved once here rather than per
  // card. Same ladder the Money tab and Work Record use.
  const { profile: viewerProfile } = useCurrentUser();
  const viewerFeePercent = tierFeePercent(
    viewerProfile?.subscription_tier,
    viewerProfile?.subscription_expires_at ?? null,
  );
  const navigate = useNavigate();
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // V-397 review: under 1024px the list sits ABOVE the month grid, so the change a day tap makes (that day's jobs,
  // or Upcoming jobs again) happens out of view and its new height shifts the grid under the finger. The tap asks
  // for a scroll, and once the list has re-rendered it is brought to the top of the screen. From 1024px the list is
  // the column beside the grid and already in view, so nothing moves.
  const listRef = useRef<HTMLDivElement>(null);
  const scrollToListAfterPick = useRef(false);
  useEffect(() => {
    if (!scrollToListAfterPick.current) return;
    scrollToListAfterPick.current = false;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    listRef.current?.scrollIntoView?.({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
  }, [selectedDate]);
  const pickDay = (next: string | null) => {
    scrollToListAfterPick.current = !(window.matchMedia?.("(min-width: 1024px)").matches ?? false);
    setSelectedDate(next);
  };
  // Upcoming-list filter (item 27) — Posted/Working/All toggle for the
  // "Upcoming jobs" list. "Working" reuses the same meaning as elsewhere on
  // this tab: jobs assigned to the viewer (they applied and got picked),
  // not raw applications.
  const [upcomingFilter, setUpcomingFilter] = useState<UpcomingFilter>("all");

  // JOB-251: the days the member marked off from the day view below (set_day_off). Undefined until read, and the
  // toggle waits for it: before that it could not say which way it goes.
  const { data: daysOff, isError: daysOffFailed } = useDaysOff(userId);
  const { lang } = useLanguage();
  const locale = lang === "es" ? "es-US" : "en-US";

  // True when the user has navigated away from the current month — used
  // to surface a "Today" reset button only when it's actually useful.
  const todayDate = new Date();
  const viewingDifferentMonth =
    currentMonth.getFullYear() !== todayDate.getFullYear() ||
    currentMonth.getMonth() !== todayDate.getMonth();

  const allJobs = [...postedJobs, ...assignedJobs];
  const jobsByDate = new Map<string, Job[]>();
  allJobs.forEach((j) => {
    const key = j.date_needed;
    if (!jobsByDate.has(key)) jobsByDate.set(key, []);
    jobsByDate.get(key)!.push(j);
  });

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  // Local "today" (NOT UTC) so the highlighted cell + "Upcoming" filter
  // match the user's actual day. See todayLocalISO.
  const today = todayLocalISO();
  const days: (number | null)[] = [];
  for (let i = 0; i < firstDay; i++) days.push(null);
  for (let i = 1; i <= daysInMonth; i++) days.push(i);
  const getDateStr = (day: number) => `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const selectedJobs = selectedDate ? (jobsByDate.get(selectedDate) || []) : [];
  const postedIds = new Set(postedJobs.map((j) => j.id));
  const upcomingSource =
    upcomingFilter === "posted" ? postedJobs :
    upcomingFilter === "working" ? assignedJobs :
    allJobs;
  // FTU-0652: finished jobs are on the calendar for past days, never in Upcoming.
  const upcomingAll = upcomingSource.filter((j) => j.date_needed >= today && j.status !== "completed").sort((a, b) => a.date_needed.localeCompare(b.date_needed));
  const upcomingJobs = upcomingAll.slice(0, UPCOMING_CAP);
  // FTU-1397: past the cap, say so and link the full list (Posted for posted jobs, Working otherwise).
  const morePosted = upcomingFilter === "posted" || (upcomingFilter === "all" && upcomingAll.every((j) => postedIds.has(j.id)));
  const upcomingMoreHref = upcomingAll.length > UPCOMING_CAP ? (morePosted ? "/jobs?tab=posted" : "/jobs?tab=working") : null;
  // V-399 (audit 12-16): the filter shows only once there is an upcoming job to filter.
  const hasAnyUpcoming = allJobs.some((j) => j.date_needed >= today && j.status !== "completed");

  return (
    // V-397: room the height of the floating bottom bar (plus a floating pill, when one shows) under the last card, so
    // no button can end under the dock: the same clearance LegalTab reserves. --bottom-nav-h is 0 on web desktop and
    // with no dock (index.css), and --section-fab-clearance is set only while a pill floats, so wide screens add none.
    <ProfileTabBody bottomClearance="calc(var(--bottom-nav-h, 96px) + var(--section-fab-clearance, 0px))">
      {!hideHeader && (
        <ProfileTabHeader
          title={wordInLang("jt.sched.schedule", "Schedule")}
          onBack={onBack}
        />
      )}

      {loadError ? (
        // FTU-1394: a failed read is not an empty calendar; a Helpr with a booked job was told they had none.
        <ProfileSectionError section={wordInLang("jt.sched.yourSchedule", "your schedule")} onRetry={() => onRetry?.()} />
      ) : loading ? (
        // The SAME placeholder the tab's chunk load showed a moment earlier
        // (Q169): one skeleton, not two. The calendar-shaped one that stood
        // here drew 5 week rows of 36px bones against a taller real calendar
        // with its legend, so "Upcoming jobs" dropped 156px when the data
        // landed (CLS 0.14 at 375).
        <ProfileTabBodyReserve tab="schedule" />
      ) : (
        <div data-testid="schedule-layout" className={SCHEDULE_LAYOUT_CLASS}>
          {/* Calendar card — item 27, significantly more compact than before.
              The grid used to be `aspect-square` cells at full card width, so
              on any screen wider than a phone SE each day cell ballooned to
              50-60px for a calendar whose only job is "pick a date, glance at
              dots". Capping the grid at 340px and setting cells to a fixed
              44px (FTU-0653: the app's tap floor; 32px cells were easy to
              mis-tap) keeps every cell tappable while giving the Upcoming-jobs list below far more of the screen.

              That cap is for the STACKED layout only. From 1024px the calendar
              has a column of its own (VN-41), so the cap lifts
              (`min-[1024px]:max-w-none`) and the day cells go square
              (`aspect-square`) to fill it — at 1440 that is ~60px cells in a
              480px column instead of 44px cells in a 340px island. */}
          <div data-testid="schedule-calendar" className="rounded-2xl liquid-glass p-3.5 min-w-0 min-[1024px]:p-5">
            <div className="max-w-[340px] mx-auto min-[1024px]:max-w-none">
            <div className="flex items-center justify-between mb-2 min-[1024px]:mb-3">
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setCurrentMonth(new Date(year, month - 1, 1))} aria-label={wordInLang("jt.sched.previousMonth", "Previous month")}><ChevronLeft className="w-3.5 h-3.5" /></Button>
              <div className="flex flex-col items-center gap-1">
                {/* The month name is editorial (Bodoni Moda italic); the YEAR
                    is a figure, and figures in this app are set in the sans
                    face with tabular-nums (see the headline-scale note in
                    index.css — numeric sites sit outside the Bodoni scale on
                    purpose). Bodoni Moda is a didone: at the ~15px this
                    caption renders at, its italic "6" is a near-twin of "0",
                    and this caption was read off a device as "August 2020".
                    The date maths was never wrong — header and grid both
                    derive from the same `currentMonth`, so they cannot
                    disagree — the digits were simply not legible enough to
                    trust. Splitting the year onto the numeric face removes
                    the ambiguity without changing a single value. */}
                <h2 className="font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}>
                  {currentMonth.toLocaleDateString(locale, { month: "long" })}{" "}
                  <span className="font-sans not-italic font-semibold tabular-nums" style={{ letterSpacing: "0.01em" }}>
                    {currentMonth.getFullYear()}
                  </span>
                </h2>
                {/* "Today" reset surfaces only when the user has flipped
                    away from the current month — saves cognitive load
                    when it isn't useful. */}
                {viewingDifferentMonth && (
                  <button
                    type="button"
                    onClick={() => { setCurrentMonth(new Date()); setSelectedDate(null); }}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-ds-11 font-sans font-semibold tracking-wide active:scale-[0.96] transition-transform"
                    style={{
                      background: "hsl(var(--bark) / 0.10)",
                      color: "hsl(var(--bark))",
                      border: "1px solid hsl(var(--bark) / 0.22)",
                    }}
                  >
                    {wordInLang("sch.today", "Today")}
                  </button>
                )}
              </div>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setCurrentMonth(new Date(year, month + 1, 1))} aria-label={wordInLang("jt.sched.nextMonth", "Next month")}><ChevronRight className="w-3.5 h-3.5" /></Button>
            </div>
            <ResultsAnnouncer text={currentMonth.toLocaleDateString(locale, { month: "long", year: "numeric" })} />
            <div className="grid grid-cols-7 gap-0.5 mb-0.5 min-[1024px]:gap-1 min-[1024px]:mb-1">
              {(lang === "es" ? ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sá"] : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]).map((d) => (
                <div key={d} className="text-center font-sans font-semibold py-0.5 text-ds-11 min-[1024px]:py-1 min-[1024px]:text-ds-12 text-muted-foreground">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5 min-[1024px]:gap-1">
              {days.map((day, i) => {
                if (day === null) return <div key={`e-${i}`} />;
                const dateStr = getDateStr(day);
                const dayJobs = jobsByDate.get(dateStr) ?? [];
                const hasJobs = dayJobs.length > 0;
                const isToday = dateStr === today;
                const isSelected = dateStr === selectedDate;
                // Derive the *reason* a date is blocked: an in-progress
                // job sitting on this date is a hard block (you're
                // already on the clock), self-marked unavailability is
                // a soft block. Either way we render the cell greyed
                // out + carry a `title` tooltip explaining why.
                const inProgressOnDay = dayJobs.some((j) => j.status === "in_progress" || j.status === "accepted");
                const blockedReason: string | null = inProgressOnDay
                  ? (dayJobs.some((j) => j.status === "in_progress")
                    ? wordInLang("sch.blockedJob", "Blocked: job in progress")
                    : wordInLang("sch.bookedDay", "Booked: you have a job this day"))
                  : daysOff?.includes(dateStr)
                    ? wordInLang("sch.dayOff", "Marked not available")
                    : null;
                const isBlocked = blockedReason !== null;
                return (
                  <button
                    aria-pressed={isSelected}
                    key={day}
                    onClick={() => pickDay(isSelected ? null : dateStr)}
                    title={blockedReason ?? undefined}
                    // SPQ-16: the day in words, today, and what is on it ("Tuesday, December 1, 1 job"), blocked or not.
                    aria-label={[
                      new Date(`${dateStr}T12:00:00`).toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" }),
                      isToday ? wordInLang("sch.today", "Today").toLowerCase() : "",
                      hasJobs ? (dayJobs.length === 1 ? wordInLang("sch.dayOneJob", "1 job") : wordInLang("sch.dayNJobs", "{n} jobs", { n: dayJobs.length })) : "",
                      blockedReason && !inProgressOnDay ? blockedReason.toLowerCase() : "",
                    ].filter(Boolean).join(", ")}
                    className={`relative h-11 min-[1024px]:h-auto min-[1024px]:aspect-square flex flex-col items-center justify-center rounded-ds-sm text-ds-11 min-[1024px]:text-ds-14 transition-colors ${
                      isSelected ? "btn-grad-primary text-[hsl(var(--parchment))]" :
                      isToday ? "text-primary font-bold ring-2 ring-primary/70 ring-inset bg-primary/8" :
                      // text-muted-foreground at FULL strength, not /70. The
                      // date numeral is the only thing identifying the cell,
                      // and at 11px /70 measured 2.97:1 light / 4.05:1 dark
                      // against the 4.5:1 it needs. "Blocked" is already
                      // carried by the muted fill, the title tooltip and the
                      // aria-label — dimming the number below AA to say it
                      // again spends legibility on a signal three other things
                      // already give. Full strength measures 5.46 / 6.77.
                      isBlocked ? "text-muted-foreground bg-muted/30 hover:bg-muted/50" :
                      "hover:bg-secondary text-foreground"
                    }`}
                    style={
                      isSelected
                        ? {
                            // Canonical glossy selected-control treatment
                            // (matches the Subscription billing pills):
                            // drop shadow + inset parchment top-highlight so
                            // the picked day reads as elevated, not a flat
                            // fill.
                            boxShadow:
                              "0 1px 2px rgba(0,0,0,0.08), inset 0 1px 0 hsl(var(--parchment) / 0.2)",
                          }
                        : isBlocked && !isToday
                          ? {
                              // Subtle diagonal hatch + grey backdrop —
                              // signals "unavailable" without screaming.
                              backgroundImage:
                                "repeating-linear-gradient(135deg, transparent 0 4px, hsl(var(--olivewood) / 0.06) 4px 5px)",
                            }
                          : undefined
                    }
                  >
                    {day}
                    {/* ONE olive dot for a day with work (spec v2 rebuild, audit
                        2026-10-21: no per-category colours; sections and
                        categories are told apart by icon and name, never by a
                        rainbow of dots). Tapping the day lists its jobs in the list column
                        (above the grid on a phone, which scrolls up to it; beside it from 1024px). */}
                    {hasJobs && (
                      <span
                        aria-hidden
                        className={`absolute bottom-1 min-[1024px]:bottom-2 w-1.5 h-1.5 rounded-full ${isSelected ? "bg-primary-foreground" : "bg-primary"}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
            {/* Legend — quick decoder so users intuit the bark dot
                without trial-and-error. Micro-chips inline, italic
                serif to match the rest of the chrome. Blocked entry is
                only added when at least one cell on the current month
                is actually blocked, so the legend stays minimal on
                clear weeks. */}
            {(() => {
              const monthHasBlocked = days.some((d) => {
                if (d === null) return false;
                const ds = getDateStr(d);
                return !!daysOff?.includes(ds) || (jobsByDate.get(ds) ?? []).some((j) => j.status === "in_progress" || j.status === "accepted");
              });
              return (
                // V-400 (audit 12-16): 13px in the darker ink (it was 11px light gray). The Today sample is a small copy of
                // today's cell with a number in it (a hollow square read as an unchecked checkbox), and the job dot is 8px.
                <div data-schedule-legend="" className="mt-3 pt-3 flex items-center gap-4 flex-wrap font-sans text-ds-13" style={{ borderTop: "0.5px solid hsl(var(--olivewood) / 0.10)", color: "hsl(var(--ink-deep) / 0.85)" }}>
                  <span className="inline-flex items-center gap-1.5">
                    <span data-legend-today="" className="inline-flex h-6 w-6 items-center justify-center rounded-ds-sm ring-2 ring-primary/70 ring-inset bg-primary/8 text-ds-11 font-bold text-primary" aria-hidden>
                      {Number(today.slice(8, 10))}
                    </span>
                    {wordInLang("sch.today", "Today")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span data-legend-job-dot="" className="w-2 h-2 rounded-full bg-primary" aria-hidden />
                    {wordInLang("sch.hasJob", "Has a job")}
                  </span>
                  {monthHasBlocked && (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-3 h-3 rounded bg-muted/30"
                        style={{
                          backgroundImage:
                            "repeating-linear-gradient(135deg, transparent 0 3px, hsl(var(--olivewood) / 0.18) 3px 4px)",
                        }}
                        aria-hidden
                      />
                      {wordInLang("sch.blocked", "Blocked")}
                    </span>
                  )}
                </div>
              );
            })()}
            </div>
          </div>

          {/* The list column. Exactly one of its two states renders — the
              selected day's jobs, or Upcoming jobs — so it is ONE grid cell
              either way and the calendar never loses its left column when a
              day is picked. */}
          {/* V-397: on a phone the list comes first (order-first), so Upcoming jobs and its buttons are on the first
              screen instead of under the month grid and the bottom bar; from 1024px it is the right column again.
              A day tap scrolls back up to it (pickDay). */}
          <div ref={listRef} data-testid="schedule-list" className="min-w-0 order-first min-[1024px]:order-none">
          {selectedDate && (
            <div className="space-y-3">
              <div>
                <h3 className="font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}>
                  {new Date(selectedDate + "T12:00:00").toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" })}
                </h3>
              </div>
              {daysOffFailed && !daysOff && selectedDate >= today && (
                <>
                  <p role="status" className="font-sans text-ds-14 text-muted-foreground">
                    {wordInLang("sch.daysOffLoadFailed", "We couldn't load your days off. Check your connection and open this page again.")}
                  </p>
                  <ReportErrorScreen source="ScheduleTab" title={wordInLang("sch.daysOffLoadFailed", "We couldn't load your days off. Check your connection and open this page again.")} />
                </>
              )}
              {daysOff && selectedDate >= today && (
                <DayOffToggle key={selectedDate} userId={userId} date={selectedDate} isOff={daysOff.includes(selectedDate)} />
              )}
              {selectedJobs.length === 0 ? (
                <div className="rounded-2xl liquid-glass flex flex-col items-center text-center gap-3 px-6 py-8">
                  <div
                    className="w-12 h-12 rounded-full flex items-center justify-center"
                    style={{
                      backgroundColor: "hsl(var(--card) / 0.55)",
                      border: "1px solid hsl(var(--olivewood) / 0.10)",
                      boxShadow:
                        "inset 0 1px 1px 0 rgba(255, 255, 255, 0.65), " +
                        "0 1px 2px hsl(var(--olivewood) / 0.05), " +
                        "0 6px 14px -4px hsl(var(--olivewood) / 0.10)",
                    }}
                  >
                    <CalendarDays className="w-5 h-5" style={{ color: "hsl(var(--bark))" }} />
                  </div>
                  <p className="font-sans max-w-[260px] text-ds-14" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                    {wordInLang("jt.sched.nothingScheduledForThisDay", "Nothing scheduled for this day.")}
                  </p>
                </div>
              ) : (
                selectedJobs.map((job) => (
                  <ScheduleCard key={job.id} job={job} isPosted={postedIds.has(job.id)} viewerFeePercent={viewerFeePercent} />
                ))
              )}
            </div>
          )}

          {!selectedDate && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-bold leading-tight text-headline-card" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}>
                  {wordInLang("jt.sched.upcomingJobs", "Upcoming jobs")}
                </h3>
                {/* Posted/Working/All toggle (item 27) — the list mixes jobs
                    this user posted with jobs they're assigned to, with no
                    way to look at just one side. Segmented pill matches the
                    ScheduleCard's own "Posted"/"Assigned" chip labels. */}
                {hasAnyUpcoming && (
                <Popover>
                  <PopoverTrigger asChild>
                    <PopoverPillTrigger compact aria-label={wordInLang("jt.sched.filterIs", `Filter: ${upcomingFilterWord(upcomingFilter)}`, { show: upcomingFilterWord(upcomingFilter) })}>
                      <ListFilter className="w-3.5 h-3.5 shrink-0" />
                      {upcomingFilterWord(upcomingFilter)}
                    </PopoverPillTrigger>
                  </PopoverTrigger>
                  <PopoverContent
                    aria-label={wordInLang("jt.sched.filterUpcomingJobs", "Filter upcoming jobs")}
                    className="w-[min(92vw,180px)] rounded-2xl border border-border/40 shadow-2xl bg-card p-1.5" align="end"
                  >
                    {UPCOMING_FILTERS.map((opt) => {
                      const active = opt.value === upcomingFilter;
                      return (
                        <button
                          aria-pressed={active}
                          key={opt.value}
                          type="button"
                          onClick={() => setUpcomingFilter(opt.value)}
                          className={`w-full text-left px-2.5 h-9 rounded-md text-ds-13 font-sans font-medium transition-colors ${
                            active ? "btn-grad-primary text-[hsl(var(--parchment))]" : "text-foreground hover:bg-secondary/70"
                          }`}
                        >
                          {upcomingFilterWord(opt.value)}
                        </button>
                      );
                    })}
                  </PopoverContent>
                </Popover>
                )}
              </div>
              {upcomingJobs.length === 0 ? (
                <div className="rounded-2xl liquid-glass flex flex-col items-center text-center gap-3 px-6 py-10">
                  <div
                    className="w-14 h-14 rounded-full flex items-center justify-center"
                    style={{
                      backgroundColor: "hsl(var(--card) / 0.55)",
                      border: "1px solid hsl(var(--olivewood) / 0.10)",
                      boxShadow:
                        "inset 0 1px 1px 0 rgba(255, 255, 255, 0.65), " +
                        "0 1px 2px hsl(var(--olivewood) / 0.05), " +
                        "0 6px 14px -4px hsl(var(--olivewood) / 0.10)",
                    }}
                  >
                    <CalendarDays className="w-6 h-6" style={{ color: "hsl(var(--bark))" }} />
                  </div>
                  <div className="space-y-1">
                    <p className="font-display font-bold text-ds-16" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
                      {wordInLang("jt.sched.calendarsClear", "Calendar's clear.")}
                    </p>
                    <p className="font-sans max-w-[260px] text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                      {wordInLang("sch.emptyBody", "Jobs you post and jobs you're hired for show up here.")}
                    </p>
                  </div>
                  {/* Actionable empty state — Browse for helprs looking
                      to apply, Post for posters. Both routes are dock
                      destinations so users get back into the flow
                      without hunting through the bottom nav. */}
                  {/* V-401 (audit 12-16): the main action first, and on a phone both buttons the full card width (they were
                      two ragged widths with the outline one on top). */}
                  <div data-schedule-empty-actions="" className="flex w-full flex-col items-stretch gap-2 pt-1 sm:w-auto sm:flex-row sm:items-center sm:justify-center">
                    <Button
                      variant="primary"
                      size="sm"
                      className="w-full sm:w-auto"
                      onClick={() => navigate("/post-job")}
                    >
                      <Plus className="w-3.5 h-3.5 mr-1.5" /> {wordInLang("jt.sched.postAJob", "Post a job")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full sm:w-auto"
                      onClick={() => navigate("/jobs")}
                    >
                      <Search className="w-3.5 h-3.5 mr-1.5" /> {wordInLang("jt.sched.browseJobs", "Browse jobs")}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {upcomingJobs.map((job) => (
                    <ScheduleCard key={job.id} job={job} isPosted={postedIds.has(job.id)} viewerFeePercent={viewerFeePercent} />
                  ))}
                  {upcomingMoreHref && (
                    <p className="font-sans text-ds-13 text-center" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-schedule-more="">
                      {wordInLang("sch.showingNext", "Showing the next 10.")}{" "}
                      <Link to={upcomingMoreHref} className="link-standard font-semibold" data-testid="schedule-see-all">{wordInLang("sch.seeAll", "See all")}</Link>
                    </p>
                  )}
                </>
              )}
            </div>
          )}
          </div>
        </div>
      )}
    </ProfileTabBody>
  );
}

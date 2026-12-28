import { useState, type ElementType } from "react";
import { MapPin, Calendar, Clock, Timer, Users } from "lucide-react";
import { getCity } from "@/lib/locationUtils";
import { timeLeftInLang } from "@/lib/timeLeftInLang";
import { wordInLang } from "@/lib/i18n/inLang";
import { rowPhrase } from "@/lib/i18n/language";
import { differenceInHours } from "date-fns";
import { jobDateMs, jobStartTimeLabel } from "@/lib/jobDate";
import { jobStartDateTime } from "@/lib/dateUtils";
import type { EnrichedJob } from "../types";
import { JobLocationPreview } from "./JobLocationPreview";
import { calendarEventUrl } from "@/lib/calendarLink";
import { openCrewSpots } from "@/components/job-card/JobHelprsChip";
import { listingDeadline } from "@/lib/listingDeadline";
import { jobDayLabel } from "@/lib/jobDateWindow";
import "@/lib/i18n/enJobWorking";
import "@/lib/i18n/enJobsHelpr";

interface JobStatTilesProps {
  job: EnrichedJob;
  /** How far, in the words the Browse row prints (src/lib/jobDistance.ts), or null when it is not known. */
  distanceText: string | null;
  /** "17 min drive", from a real route. */
  drivingLabel: string | null;
  /** FTU-0351: who is reading. Not the poster and not the hired Helpr = they see the town, not the street. */
  viewerUserId?: string | null;
  /** FTU-0351: the reader already joined this crew job (their own group_job_helpers row), so they have the street. */
  viewerOnCrew?: boolean;
}

/* Stat strip — sits ABOVE the payout pill so the helpr scans the
   facts (where, when, how long, deadline) before they see the
   payout. Where + Date are both tappable: Where expands an inline
   MapKit pin IN this sheet (owner, 2026-08-31: "it should show where
   it is on the map in the webpage... not leave the webpage and go
   elsewhere" — it used to open an external maps site), Date opens the
   platform's own calendar.

   WHERE / DATE / TIME render as ONE compact row, not three tiles
   (owner decision 2026-08-22). As tiles those three short values —
   "Lake Charles", "Sat, Sep 19", "8:30 AM" — cost ~250pt of an 874pt
   phone screen for about twelve characters each, pushing the payout
   and the CTA off the first read. They are also exactly the triplet
   the feed card already prints on one line, so the tile treatment made
   the detail view LESS scannable than the card it came from.

   Estimated / Closes keep the tile treatment: both are optional, both
   carry an urgency state (Closes pulses under 24h), and neither
   appears on the feed card, so they are new information that earns the
   space. The row stays >=44pt tall so Where/Date remain HIG-legal tap
   targets. */
export const JobStatTiles = ({ job, distanceText, drivingLabel, viewerUserId, viewerOnCrew = false }: JobStatTilesProps) => {
  const [showMap, setShowMap] = useState(false);
  // FTU-0351 (fix queue 12-03 Q4-49): the sheet showed a town and a half-mile circle and said nothing about the
  // street. Anyone who is not the poster and not the hired Helpr is told when the street address comes.
  // A crew member who already joined (not helper_id on a crew job) has it too (review of Q4-49).
  const addressHidden = !!job.location && !viewerOnCrew && (!viewerUserId || (viewerUserId !== job.customer_id && viewerUserId !== job.helper_id));
  // auto-rows-fr + the last-child span keeps the final tile from sitting as a
  // lone full-width slab. With an ODD tile count (5 here: Where, Date, Time,
  // Estimated, Closes) a plain 2-col grid strands the last one; spanning it
  // across both columns is the deliberate, balanced version of what was
  // happening by accident, and auto-rows-fr keeps every row the same height so
  // the block reads as one unit.
  return (
    <div className="flex flex-col gap-2">
      {(() => {
        // The job's day starts at Central midnight for everyone (jobDateMs);
        // the reader's own midnight put the calendar event hours off (Q21).
        const dateMs = jobDateMs(job.date_needed);
        const dateNeeded = dateMs === null ? new Date(NaN) : new Date(dateMs);
        const dateValid = !isNaN(dateNeeded.getTime());
        let calendarUrl: string | null = null;
        if (dateValid) {
          // JOB-164: a job with a start time exports a timed event at that start (Central), not an all-day one.
          const startAt = job.start_time ? jobStartDateTime(job.date_needed, job.start_time) : null;
          const eventStart = startAt ?? dateNeeded;
          const dateEnd = new Date(eventStart.getTime() + (job.estimated_hours ? Number(job.estimated_hours) * 3600 * 1000 : startAt ? 3600 * 1000 : 24 * 3600 * 1000));
          // Platform-aware (owner, 2026-08-30: "what if they're on the app?
          // then app should open the calendar on their phone") — native opens
          // the device's own calendar app via an .ics payload instead of
          // always building a Google Calendar web link. The Where tile below
          // no longer links out at all — it expands an inline MapKit pin.
          calendarUrl = calendarEventUrl(
            job.title,
            eventStart.toISOString(),
            dateEnd.toISOString(),
            job.description.slice(0, 200),
            // An anonymised job (deleted poster, 20260901033011) has no
            // address; the event still exports, with an empty location.
            job.location ?? "",
            !!startAt,
          );
        }
        // A3-94 (audit 11-01): the listing's close can be days after the job starts (all 115 dated open jobs on
        // prod, read-only); a Helpr read "Closes · 4 days left" on work starting in 30 minutes. The tile names
        // whichever comes first: "Starts" (the job's start) or "Closes" (expires_at).
        const first = listingDeadline(job);
        const startsFirst = !!first?.startsFirst;
        const deadline = first?.at ?? null;
        // Closes urgency: <24h to that deadline → render in Sienna with subtle pulse
        const hoursLeft = deadline
          ? differenceInHours(deadline, new Date())
          : null;
        const closesUrgent = hoursLeft != null && hoursLeft >= 0 && hoursLeft < 24;
        // "a time, the word Flexible, or nothing" — one rule, every surface.
        const timeLabel = jobStartTimeLabel(job.start_time, job.is_flexible_schedule);
        const tiles = [
          {
            Icon: MapPin,
            key: "where",
            label: wordInLang("jh.tile.where", "Where"),
            // A job whose poster deleted their account is anonymised, not
            // removed (20260901033011), so it stands with no address. The tile
            // cannot be dropped the way Time/Closes are — the compact row is
            // laid out on 3 or 4 cells and losing one strands a dead column —
            // so it prints the same em dash the Date tile uses for a value it
            // hasn't got, and stops being a control: there is no pin to reveal.
            value: job.location ? getCity(job.location).replace(/,\s*LA\s*$/i, "") : "—",
            // JFI-11: two short lines. On one line the phone tile cut the miles off ("57 min drive · ~...").
            sub: [drivingLabel, distanceText],
            href: null,
            onClick: job.location ? () => setShowMap((v) => !v) : undefined,
            expanded: job.location ? showMap : undefined,
            urgent: false,
          },
          {
            Icon: Calendar,
            key: "date",
            label: wordInLang("jh.tile.date", "Date"),
            value: dateValid ? rowPhrase(jobDayLabel(job)) : "—",
            // JOB-164: the Date tile is a link; say so, so it no longer looks like the plain Time tile beside it.
            sub: [calendarUrl ? wordInLang("jw.addToCalendar", "Add to calendar") : null],
            href: calendarUrl,
            onClick: undefined,
            expanded: undefined,
            urgent: false,
          },
          // Time is its own tile (not a sub-line under Date) so the date
          // stops truncating and the start time reads as a first-class
          // fact. 12-hour clock (e.g. "2:30 PM"), matching the feed card —
          // not the raw "14:30:00" the DB column stores.
          //
          // `jobStartTimeLabel` is the ONE rule (src/lib/jobDate.ts): a clock
          // time, else the word "Flexible" when the poster ticked the flag,
          // else null — and null means the tile is not built at all, matching
          // Closes below. What it must never do is print an empty tile, which
          // is what the compact row's column count used to turn this omission
          // into; see the `gridCols` note there.
          ...(timeLabel
            ? [{
                Icon: Clock,
                key: "time",
                label: wordInLang("jh.tile.time", "Time"),
                value: rowPhrase(timeLabel),
                sub: [],
                href: null,
                onClick: undefined,
                expanded: undefined,
                urgent: false,
              }]
            : []),
          // Helpr count joins the compact row when the job needs more than
          // one (owner: "add the number of helprs if it's more than 1").
          // It's a fact that changes the math a helper is reading right
          // above — the payout is the budget SPLIT this many ways — so it
          // belongs beside where/when, not buried in a status pill.
          ...(job.is_group_job && (job.helpers_needed ?? 0) > 1
            ? [(() => {
                // Q1464: a re-listed crew (Q1409) says its open spots, as the
                // browse chip does, not the crew's size.
                const open = openCrewSpots(job.helpers_needed, job.crew_spots_open);
                return {
                Icon: Users,
                // JOB-519 (audit 1216): "Helprs" / "3 Helprs" didn't say the pay is split. The tile is a crew's now,
                // with a short line under it (the tile truncates, so a long sentence would read "Pay is sp…").
                key: "crew",
                label: wordInLang("jh.tile.crew", "Crew"),
                // A bare number reads fine next to "Abbeville"/"Sat, Aug 29"
                // (both nouns), but a bare "3" answers no visible question —
                // the word makes it self-contained.
                value: open != null ? rowPhrase(`${open} spot${open === 1 ? "" : "s"} open`) : `${job.helpers_needed} Helprs`,
                // JFI-10: the price above is already one Helpr's share, so "Pay is split" read as split again. The poster
                // sees the whole price, so theirs still says it is split.
                sub: [viewerUserId && viewerUserId === job.customer_id
                  ? wordInLang("jh.crew.sub", "Pay is split")
                  : wordInLang("jh.crew.yourShare", `Your share, ${job.helpers_needed} Helprs in all`, { n: job.helpers_needed ?? 0 })],
                href: null,
                onClick: undefined,
                expanded: undefined,
                urgent: false,
              };
            })()]
            : []),
          // Estimated-hours tile removed (owner, 2026-08-30: "delete
          // globally, no longer used or an option anywhere") — the post
          // form has no input for it; the only writers left are the AI job
          // builder's inference and template "typical duration" presets, so
          // showing it as a stated fact on the job overstated a number the
          // poster never actually chose. The column itself is untouched
          // (still read elsewhere — checkout summary, admin, calendar
          // export); only this dialog's tile is gone.
          // Closes tile is omitted entirely when the job has no expiry —
          // an empty "—" deadline read as a bug rather than "no deadline".
          ...(deadline
            ? [{
                Icon: Timer,
                key: "deadline",
                // Audit 11-30 High #4: "Cierra · en 6 días" for a Spanish reader (English as written).
                label: startsFirst ? wordInLang("jh.dl.starts", "Starts") : wordInLang("jh.dl.closes", "Closes"),
                value: timeLeftInLang(deadline),
                sub: [],
                href: null,
                onClick: undefined,
                expanded: undefined,
                urgent: closesUrgent,
              }]
            : []),
        ];
        // Where / Date / Time / Crew are the compact row; the optional
        // Estimated / Closes entries stay as tiles below it.
        const rowItems = tiles.filter((t) => t.key !== "deadline");
        const tileItems = tiles.filter((t) => t.key === "deadline");

        // Four SEPARATE cells, not one bar with dividers (owner, via the
        // job-dialog mockup: "it should be basically identical to this") —
        // each fact gets its own bordered box with the icon stacked above
        // the value, matching the Composite mockup's metacells treatment.
        //
        // THE COLUMN COUNT IS THE ITEM COUNT, always. This used to read
        // `rowItems.length === 4 ? "grid-cols-4" : "grid-cols-3"`, whose
        // comment claimed "columns match the item count (3 or 4)" — it never
        // considered TWO. Where + Date are the only unconditional entries, so
        // a job with no start time and no Helprs count (184 of the 260 rows on
        // prod have a null `start_time`) laid two tiles into three columns and
        // left the third one empty: exactly the "empty block" the owner
        // photographed on 2026-09-19. Deriving the count instead of listing it
        // is what makes a future optional tile safe to add.
        const gridCols =
          // JFI-11: four tiles in one row left about 60px each at 320, so on a phone they are two to a row.
          rowItems.length >= 4 ? "grid-cols-2 sm:grid-cols-4" : rowItems.length === 3 ? "grid-cols-3" : "grid-cols-2";
        const compactRow = (
          <div
            key="compact-meta"
            className={`grid gap-1.5 ${gridCols}`}
          >
            {rowItems.map(({ key, Icon, label, value, sub, href, onClick, expanded }) => {
              const Wrapper: ElementType = href ? "a" : onClick ? "button" : "div";
              // `type` is the button literal union, not a bare string — a
              // widened `string` here fails to satisfy <button>'s prop type.
              const wrapperProps: { href?: string; target?: string; rel?: string; type?: "button" | "reset" | "submit"; onClick?: () => void; "aria-expanded"?: boolean } = href
                ? { href, target: "_blank", rel: "noopener noreferrer" }
                : onClick
                ? { type: "button", onClick, "aria-expanded": expanded }
                : {};
              return (
                <Wrapper
                  key={key}
                  {...wrapperProps}
                  aria-label={href || onClick ? `${label}: ${value}` : undefined}
                  // Spec v2 rebuild (audit 2026-10-21): a flat --subtle tile with an
                  // olive icon, not a frosted box with a rust icon.
                  className={`min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-[14px] bg-muted px-1.5 py-2 text-center ${href || onClick ? "glass-press cursor-pointer" : ""}`}
                >
                  <Icon
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: "hsl(var(--bark))" }}
                    aria-hidden
                  />
                  <span
                    // Design audit 11-17 #11: 12 px read small on the desktop sheet; 14 px from 640px.
                    className="font-sans font-semibold text-ds-12 sm:text-ds-14 leading-tight tracking-tight max-w-full [overflow-wrap:anywhere]"
                    style={{ color: "hsl(var(--ink-deep))" }}
                  >
                    {value}
                  </span>
                  {/* Words wrap and are never cut, at any width, language or text size. */}
                  {sub.filter(Boolean).map((line) => (
                    <span
                      key={line}
                      className="font-sans text-ds-10 sm:text-ds-12 leading-tight max-w-full [overflow-wrap:anywhere]"
                      style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                    >
                      {line}
                    </span>
                  ))}
                </Wrapper>
              );
            })}
          </div>
        );

        // Design audit 11-17 #11: "Closes / 18 days left" was a full-width 46 px tile under the row. It is one meta
        // line now ("Closes · 18 days left"), sienna and pulsing under 24 hours as the tile was.
        const tileGrid = tileItems.length > 0 && (
          <div key="stat-tiles" className="flex flex-col gap-1" data-job-deadline-line="">
            {tileItems.map(({ Icon, label, value, urgent }) => (
              <p
                key={label}
                className={`flex items-center gap-1.5 font-sans text-ds-14 ${urgent ? "urgent-pulse font-semibold" : ""}`}
                style={{ color: urgent ? "hsl(var(--accent))" : "hsl(var(--muted-foreground))" }}
              >
                <Icon className="w-4 h-4 shrink-0" style={{ color: urgent ? "hsl(var(--accent))" : "hsl(var(--bark))" }} aria-hidden />
                <span>{label}</span>
                <span aria-hidden>·</span>
                <span className={urgent ? "" : "text-foreground"}>{value}</span>
              </p>
            ))}
          </div>
        );

        return (
          <>
            {compactRow}
            {/* Replaces the old external-maps link — tapping "Where" reveals
                the pin IN this sheet instead of leaving the page. */}
            {showMap && job.location ? (
              <div className="flex flex-col gap-1">
                <JobLocationPreview address={job.location} />
                {/* FTU-0351: the circle is never the exact spot (JobLocationPreview masks it for everyone). */}
                <p className="font-sans text-ds-12 text-muted-foreground" data-approx-area="">
                  {wordInLang("jw.page.approxArea", "Approximate area")}
                </p>
              </div>
            ) : null}
            {addressHidden ? (
              <p className="font-sans text-ds-12 text-muted-foreground" data-addr-later="">
                {wordInLang("jw.page.addrLater", "You'll get the street address after you accept the job.")}
              </p>
            ) : null}
            {tileGrid}
          </>
        );
      })()}
    </div>
  );
};

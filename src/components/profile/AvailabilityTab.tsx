// Availability — Profile tab.
//
// SPLIT from the merged Schedule+Availability tab (2026-08-19, owner
// request). That tab put "Calendar" and "Hours" behind an in-page segmented
// control, which meant one Profile row opened a screen that then asked you to
// pick again, and the header title changed under a back button that didn't.
// They are two separate concerns — what is already booked vs. when you are
// willing to work — so they are now two separate Profile tabs, each reached
// from its own row and each with its own plain ProfileTabHeader.
//
// The "Available now" toggle came across with this half; it is an
// availability signal, not a calendar entry.
//
// IT NO LONGER MEANS "FOUR HOURS". It used to call `set_available_now` with a
// hardcoded `p_hours: 4` — a number nobody chose, on a screen that also shows
// a Sun–Sat grid of the helper's real hours, with neither system reading the
// other. Tapped at 10:44 PM it announced "Until 2:44 AM" directly underneath a
// grid that said the helper works 9 AM to 5 PM. Two answers to one question,
// eight inches apart, and the made-up one was the one posters saw.
//
// THE GRID IS AUTHORITATIVE, and the toggle now derives from it. That is the
// right way round for three reasons: the grid is the only one of the two the
// helper actually configured; "available now" is a claim about *today*, which
// is exactly what today's row already answers; and deriving it deletes the
// magic constant instead of asking the helper to re-state in hours what they
// already stated as a time. So turning it on now means "I am ready, up to the
// end of today's hours", and the row says which time that is BEFORE it is
// tapped rather than surprising the helper afterwards.
//
// When the grid cannot answer — today is switched off, or today's end time has
// already passed — nothing is invented. The row says so and offers an explicit,
// labelled two-hour signal, which is a choice the helper can see rather than a
// default they cannot.

import { Button } from "@/components/ui/button";
import { useState, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { report } from "@/lib/errorLogger";
import { queryKeys } from "@/lib/queryKeys";
import { HelperAvailability } from "@/components/HelperAvailability";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { WhoItsFor } from "@/components/profile/WhoItsFor";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { hapticSuccess, hapticError } from "@/lib/haptics";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

/** "17:00" → "5:00 PM". The grid stores wall-clock strings, not instants, so
 *  this formats the string itself rather than round-tripping through a Date
 *  and picking up the device's zone on the way. */
const formatHHMM = (hhmm: string) => {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${(mStr || "00").padStart(2, "0")} ${period}`;
};

interface AvailabilityTabProps {
  userId: string;
  onBack: () => void;
}

/** The platform zone. Every wall-clock the two sides of a job read has to be
 *  the same one, so both the derivation and the display pin to it rather than
 *  to whatever the device believes. */
const ZONE = "America/Chicago";

/** Today's date-and-time in the platform zone, as `{ day, minutes }` — the
 *  day-of-week index the grid is keyed on, and minutes since midnight. Read
 *  via `Intl` rather than the Date getters so a helper in another zone (or
 *  with a wrong device clock) still resolves against Louisiana's calendar,
 *  which is the calendar the grid rows mean. */
function nowInZone() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  // `hour12: false` yields "24" for midnight in some ICU versions.
  const hour = Number(get("hour")) % 24;
  return { day, minutes: hour * 60 + Number(get("minute")) };
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":");
  return Number(h) * 60 + Number(m || 0);
};

/** The explicit fallback when the grid has no answer for the rest of today.
 *  Named, not hidden in a call site, because it is the one duration here that
 *  is a product decision rather than a reading of the helper's own hours. */
const FALLBACK_HOURS = 2;

/** The end time `HelperAvailability` seeds its grid with for a helper who has
 *  saved nothing yet. Duplicated deliberately rather than imported, because it
 *  is a CONTRACT between the two halves of this screen: if the grid's default
 *  ever changes, this must change with it or the row starts lying again. */
const DEFAULT_END = "17:00";
/** The start time the grid seeds a never-saved helper with (HelperAvailability's DEFAULT_START). */
const DEFAULT_START = "09:00";

type TodaysHours =
  | { kind: "grid"; hours: number; endLabel: string; startLabel?: string }
  | { kind: "off" }
  | { kind: "past"; endLabel: string }
  // FTU-1739: no weekly hours saved yet (no helper_availability row). The grid shows suggested hours for them.
  | { kind: "unsaved" }
  | { kind: "unknown" };

export function AvailabilityTab({ userId, onBack }: AvailabilityTabProps) {
  // "Available now" toggle state
  const [availableUntil, setAvailableUntil] = useState<Date | null>(null);
  const [toggling, setToggling] = useState(false);
  // Today's row from the SAME `helper_availability` grid rendered below, so
  // the two halves of this screen cannot contradict each other. `"unknown"`
  // until it loads (or if it fails), and an unknown grid falls back rather
  // than blocking the toggle — a helper must always be able to say they are
  // free, even when we could not read their hours.
  const [todaysHours, setTodaysHours] = useState<TodaysHours>({ kind: "unknown" });
  // Bumped when the grid below saves, so today's line re-reads the hours just saved (FTU-1739).
  const queryClient = useQueryClient();
  const [hoursVersion, setHoursVersion] = useState(0);
  const { lang } = useLanguage();
  // Q2008 "Show me in Helprs near you": opt-in (profiles.show_near_you, default off). null until loaded.
  const [showNearYou, setShowNearYou] = useState<boolean | null>(null);
  const [savingNearYou, setSavingNearYou] = useState(false);
  // FTU-1402: the profile read failed, so both switches would sit at a guess. Said under them, with Try again.
  const [statusFailed, setStatusFailed] = useState(false);
  const [statusTry, setStatusTry] = useState(0);

  // Load current availability status from profiles.
  useEffect(() => {
    supabase
      .from("profiles")
      .select("available_until, show_near_you")
      .eq("user_id", userId)
      .single()
      .then(({ data, error }) => {
        // Degrade to "not available now" (the safe default for a status
        // toggle), but never silently — CLAUDE.md: never drop the error.
        if (error) {
          report(error, { severity: "warning", tags: { source: "AvailabilityTab.loadStatus" } });
          setStatusFailed(true);
          return;
        }
        setStatusFailed(false);
        setShowNearYou(data?.show_near_you === true);
        if (data?.available_until) {
          const until = new Date(data.available_until as string);
          setAvailableUntil(until > new Date() ? until : null);
        }
      });
  }, [userId, statusTry]);

  // The weekly grid, read for TODAY only. Same table, same filters as
  // HelperAvailability's own load (`helper_id`, `specific_date IS NULL`) — it
  // is deliberately the same query rather than a second notion of "hours",
  // because the entire point of this change is that there is one.
  useEffect(() => {
    let cancelled = false;
    const { day, minutes } = nowInZone();
    supabase
      .from("helper_availability")
      .select("is_available, start_time, end_time")
      .eq("helper_id", userId)
      .is("specific_date", null)
      .eq("day_of_week", day)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          // Never dropped. Staying "unknown" degrades to the labelled
          // fallback, which is honest; a silent failure would quietly
          // reintroduce a duration nobody chose.
          report(error, { severity: "warning", tags: { source: "AvailabilityTab.loadTodaysHours" } });
          return;
        }
        if (data && data.is_available === false) {
          setTodaysHours({ kind: "off" });
          return;
        }
        // FTU-1739 (fix queue 12-3 Q4-09): a Helpr who never saved has NO row (a save writes all seven days). The
        // row used to read the grid's suggested 9-5 as if it were theirs ("Your hours today start at 9:00 AM") while
        // the Jobs filter said no hours are set. It now says to save them; the grid labels its 9-5 as suggested.
        if (!data) {
          setTodaysHours({ kind: "unsaved" });
          return;
        }
        // NO ROW IS NOT "NOT AVAILABLE" either: reading it as "off" said "You're not scheduled today" above a grid
        // showing Fri 9 AM – 5 PM. The DEFAULT_* fallbacks below cover a saved row with a blank time.
        const endTime = (data?.end_time as string | undefined) || DEFAULT_END;
        const endMinutes = minutesOf(endTime);
        const endLabel = formatHHMM(endTime);
        if (endMinutes <= minutes) {
          setTodaysHours({ kind: "past", endLabel });
          return;
        }
        // Area 04 #7 (11-18): before today's hours start (1:10 AM for 9-5) the row says when they start, so
        // "Ready until 5:00 PM" never reads as if the Helpr were inside their hours already.
        const startTime = (data?.start_time as string | undefined) || DEFAULT_START;
        const startLabel = minutesOf(startTime) > minutes ? formatHHMM(startTime) : undefined;
        setTodaysHours({ kind: "grid", hours: (endMinutes - minutes) / 60, endLabel, startLabel });
      });
    return () => { cancelled = true; };
  }, [userId, hoursVersion]);

  const isAvailable = availableUntil != null && availableUntil > new Date();

  /* What turning the switch ON will actually claim — computed here so the row
     can SAY it before it is tapped. The old row said only "Signal you're ready
     to start a job today" and then produced "Until 2:44 AM"; a switch whose
     consequence is only legible after you flip it is the defect, not just the
     number it picked. */
  const pendingHours =
    todaysHours.kind === "grid" ? todaysHours.hours : FALLBACK_HOURS;
  const offSubtitle = useCallback(() => {
    switch (todaysHours.kind) {
      case "grid":
        return todaysHours.startLabel
          // Fix queue 1203 V-338: before today's hours start, also say what the switch does and when it turns off.
          ? `${wordInLang("jh.a.startsAt", `Your hours today start at ${todaysHours.startLabel}`, { time: todaysHours.startLabel })}. ${wordInLang("jh.a.startsAtTurnOn", `Turn on to say you can take a job today. It turns off on its own at ${todaysHours.endLabel}.`, { time: todaysHours.endLabel })}`
          : wordInLang("jh.a.freeUntil", `Turn on to show you're free until ${todaysHours.endLabel}`, { time: todaysHours.endLabel });
      case "off":
        // design audit 11-17 #29: "Turn on for", not "· signal".
        return wordInLang("jh.a.notToday", `You're not scheduled today. Turn on for ${FALLBACK_HOURS} hours anyway.`, { n: FALLBACK_HOURS });
      case "unsaved":
        return wordInLang("jh.a.unsaved", `Save your hours below to show when you're available. Or turn on for ${FALLBACK_HOURS} hours now.`, { n: FALLBACK_HOURS });
      case "past":
        return wordInLang("jh.a.ended", `Your hours ended at ${todaysHours.endLabel}. Turn on for ${FALLBACK_HOURS} more hours.`, { time: todaysHours.endLabel, n: FALLBACK_HOURS });
      default:
        return wordInLang("jh.a.signal", "Signal you're ready to start a job today");
    }
  }, [todaysHours]);

  const toggleAvailability = async () => {
    setToggling(true);
    hapticSuccess();
    try {
      // The `error.code !== "PGRST202"` escape that used to wrap both calls is
      // gone. CLAUDE.md allows swallowing PGRST202 as a DEPLOY-LAG fallback for
      // a BRAND-NEW RPC; these two shipped in migration 20260612430000 and have
      // been live for months. Today a PGRST202 means the function was dropped
      // or EXECUTE was revoked — and the old code answered that by flipping the
      // switch to "Available now" anyway. The toggle stayed on, the database
      // was untouched, and posters never saw the helper as available.
      if (isAvailable) {
        const { error } = await supabase.rpc("clear_available_now");
        if (error) throw error;
        setAvailableUntil(null);
      } else {
        // DERIVED, not hardcoded. `set_available_now(p_hours numeric)` — the
        // live signature, checked with pg_get_functiondef — takes a NUMERIC,
        // so the fraction of an hour between now and today's end time goes
        // straight through and no migration is needed. The server still
        // computes and returns the expiry; this only stops us telling it a
        // number the helper never chose.
        const { data, error } = await supabase.rpc("set_available_now", { p_hours: pendingHours });
        if (error) throw error;
        // No `else` branch inventing `now + 4h`. That fabricated a server state
        // that did not exist: the card then rendered "Available now · Until
        // 6:42 PM" off a number computed in the browser. A missing return value
        // from a function whose whole job is to return the new expiry is a
        // failure, not a default.
        if (!data) throw new Error("set_available_now returned no expiry");
        setAvailableUntil(new Date(data));
      }
    } catch (err) {
      // Was a bare `catch {}` → toast. A dropped or revoked RPC is exactly the
      // failure this screen cannot see on its own, so it needs a signal.
      report(err, { severity: "error", tags: { source: "AvailabilityTab.toggle" }, context: { userId } });
      hapticError();
      toast.error(wordInLang("jh.a.toggleFailed", "Couldn’t update availability. Try again."));
    } finally {
      setToggling(false);
    }
  };

  const toggleNearYou = async (on: boolean) => {
    setSavingNearYou(true);
    try {
      // .select("user_id") + a row check: a null error with zero rows changed is not a save (CLAUDE.md).
      const { data, error } = await supabase
        .from("profiles")
        .update({ show_near_you: on })
        .eq("user_id", userId)
        .select("user_id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("show_near_you update changed no row");
      setShowNearYou(on);
      hapticSuccess();
    } catch (err) {
      report(err, { severity: "error", tags: { source: "AvailabilityTab.toggleNearYou" }, context: { userId } });
      hapticError();
      toast.error(wordInLang("jh.a.saveFailed", "Couldn’t save that. Try again."));
    } finally {
      setSavingNearYou(false);
    }
  };

  return (
    <ProfileTabBody>
      <ProfileTabHeader
        title={wordInLang("jh.a.title", "Availability")}
        onBack={onBack}
      />
      <WhoItsFor tab="availability" />

      {/* "Available now" — a ready-to-start-today signal for helprs, bounded by
          the SAME weekly grid rendered directly below it. Shows on applicant
          cards so posters can prioritize immediately-available helpers. */}
      {/* Spec v2 rebuild (audit 2026-10-21): the one card, and ONE name for
          the switch in both states. It read "Mark as available" (off) above a
          week of days switched ON, which looked like two answers to one
          question; it is a separate "right now" signal, and its label now
          says so, with the weekly hours under their own heading below. */}
      <div className="rounded-[20px] liquid-glass px-4 py-3.5 flex items-center justify-between gap-4">
        <div>
          <p className="text-ds-15 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
            {wordInLang("jh.a.now", "Available right now")}
          </p>
          <p className="text-ds-12 text-muted-foreground">
            {isAvailable
              // Pinned to the platform zone. Without `timeZone` this renders in
              // the DEVICE's zone, so a helper travelling (or with a wrong
              // device clock) read a different wall-clock expiry than the
              // poster reading the same signal on the applicant card.
              ? wordInLang("jh.a.until", `Until ${availableUntil!.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: ZONE })}`, { time: availableUntil!.toLocaleTimeString(lang === "es" ? "es-US" : "en-US", { hour: "numeric", minute: "2-digit", timeZone: ZONE }) })
              // FTU-0655: say who sees the switch. Its own span, so the off line (FTU-1739's "Save your hours") stays whole.
              : <><span>{offSubtitle()}</span> <span data-testid="availability-who-sees">{wordInLang("jh.a.whoSees", "People whose jobs you apply to see “Available now” on your application.")}</span></>}
          </p>
        </div>
        <Switch
          checked={isAvailable}
          onCheckedChange={toggleAvailability}
          disabled={toggling}
          aria-label={isAvailable ? wordInLang("jh.a.turnOff", "Turn off available now") : wordInLang("jh.a.turnOn", "Turn on available now")}
        />
      </div>

      {/* Q2008: opt-in to the "Helprs near you" row on neighbours' Home. Off by default; only the first
          name, photo and the active-now dot are shown, matched by parish on the server (never a location). */}
      <div data-testid="show-near-you-row" className="rounded-[20px] liquid-glass px-4 py-3.5 flex items-center justify-between gap-4">
        <div>
          <p className="text-ds-15 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
            {wordInLang("jh.a.nearYou", "Show me in Helprs near you")}
          </p>
          <p className="text-ds-12 text-muted-foreground">
            {wordInLang("jh.a.nearYouHint", "Neighbors in your parish see your photo, first name and when you're available now, on Home. Never your address.")}
          </p>
        </div>
        <Switch
          checked={showNearYou === true}
          onCheckedChange={toggleNearYou}
          disabled={showNearYou === null || savingNearYou}
          aria-label={wordInLang("jh.a.nearYou", "Show me in Helprs near you")}
        />
      </div>

      {statusFailed && (
        <div role="alert" data-testid="availability-status-failed" className="flex items-center justify-between gap-3 px-1">
          <p className="text-ds-13 text-foreground">{wordInLang("jh.a.statusFailed", "We couldn't load these two switches.")}</p>
          <Button
            type="button"
            variant="link"
            size="inlineTap"
            className="shrink-0 px-2 text-ds-13 font-semibold underline underline-offset-2"
            onClick={() => { setStatusFailed(false); setStatusTry((n) => n + 1); }}
          >
            {wordInLang("jh.a.tryAgain", "Try again")}
          </Button>
        </div>
      )}

      {/* NO CARD AROUND THE DAY CARDS. Owner, 2026-09-11: keep the groups,
          drop the outer card. This was a `liquid-glass` panel, so every day
          row inside HelperAvailability — itself a `liquid-glass` card — drew
          a white bordered card inside a white bordered card, seven times
          (measured 7 nested pairs at 375 and 1440). The day cards are the
          cards; HelperAvailability supplies its own spacing. */}
      <HelperAvailability userId={userId} onSaved={() => {
        setHoursVersion((v) => v + 1);
        // JFI-16: Browse keeps the hours for 2 minutes; without this "During my hours" still said "Add your weekly hours first".
        void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.context(userId), refetchType: "all" });
      }} />
    </ProfileTabBody>
  );
}

export default AvailabilityTab;

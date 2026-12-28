// What a rental calendar says, and what changed since the last read (PRO-11, PRO-12, audit 12-27). Pure, so it is
// tested on feeds shaped like the real ones: index.ts calls serve() at load and cannot be imported by a test.

import { parseIcalDate } from './dates.ts';

export interface IcalEvent {
  uid: string;
  summary: string;
  dtstart: string;
  dtend: string;
}

/**
 * Simple iCal parser: folded lines (RFC 5545 3.1), CRLF or bare LF line ends (Booking.com sends LF), and the two date
 * forms these sites emit, YYYYMMDD and YYYYMMDDTHHmmssZ.
 */
export function parseIcal(icalText: string): IcalEvent[] {
  const unfolded = icalText.replace(/\r?\n[ \t]/g, '');
  const events: IcalEvent[] = [];
  for (const block of unfolded.split(/BEGIN:VEVENT/).slice(1)) {
    const uid = block.match(/\nUID:([^\r\n]+)/)?.[1]?.trim() ?? '';
    const summary = block.match(/\nSUMMARY[^:\r\n]*:([^\r\n]+)/)?.[1]?.trim() ?? '';
    // DTSTART / DTEND may carry VALUE=DATE or TZID parameters before the colon
    const dtstart = block.match(/\nDTSTART[^:]*:([^\r\n]+)/)?.[1]?.trim() ?? '';
    const dtend = block.match(/\nDTEND[^:]*:([^\r\n]+)/)?.[1]?.trim() ?? '';
    if (uid && dtend) events.push({ uid, summary, dtstart, dtend });
  }
  return events;
}

/** The whole calendar arrived. Half a file must never read as "these guests cancelled". */
export const isWholeCalendar = (icalText: string): boolean => /BEGIN:VCALENDAR/.test(icalText) && /END:VCALENDAR\s*$/.test(icalText);

/** What the host reads (and what marks the first empty read) while we wait for the second one. */
export const EMPTY_CALENDAR_MESSAGE =
  "Your calendar came back empty. We'll look again later before we change anything.";
const EMPTY_WAIT_MS = 60 * 60_000;

/**
 * A whole calendar with nothing in it reads the same whether every guest cancelled or the site hiccuped. While we still
 * hold stays for this calendar, one empty read changes nothing: 'first' = mark it, 'wait' = marked under an hour ago (a
 * "Sync now" right after is not a second look), 'act' = still empty, or nothing at stake.
 */
export function emptyRead(
  events: readonly IcalEvent[], goneCount: number, conn: { last_sync_error: string | null; last_synced_at: string | null }, now: Date,
): 'first' | 'wait' | 'act' {
  if (events.length > 0 || goneCount === 0) return 'act';
  if (conn.last_sync_error !== EMPTY_CALENDAR_MESSAGE) return 'first';
  return now.getTime() - Date.parse(conn.last_synced_at ?? '') >= EMPTY_WAIT_MS ? 'act' : 'wait';
}

/**
 * Is this entry a guest's stay? Airbnb and VRBO name a host's own blocked dates ("Airbnb (Not available)", "Blocked").
 * Booking.com names EVERY entry "CLOSED - Not available", paid stays included, so on that site each one is a stay (the
 * host is told that dates they closed by hand show too, AddCalendarForm).
 */
function isStay(event: Pick<IcalEvent, 'summary'>, platform: string | null | undefined): boolean {
  if (platform === 'booking_com') return true;
  const lc = event.summary.toLowerCase();
  return !(lc.includes('blocked') || lc.includes('unavailable') || lc.includes('not available'));
}

export interface KnownCheckout {
  id: string;
  event_uid: string;
  /** YYYY-MM-DD */
  checkout_date: string;
}

export interface CheckoutChanges {
  /** Not seen before, checking out inside the window. */
  fresh: { uid: string; day: string }[];
  /** The same stay, now ending on another day. */
  moved: { known: KnownCheckout; uid: string; day: string }[];
  /** The same stay and day under a new id: nothing to tell anyone. */
  renamed: { known: KnownCheckout; uid: string }[];
  /** Left the calendar before its checkout day: the guest cancelled. */
  gone: KnownCheckout[];
}

const dayOf = (event: IcalEvent): string => parseIcalDate(event.dtend).toISOString().slice(0, 10);

/**
 * Compare the calendar with what we stored. `known` is every stored checkout from today on. `today` and `last` are
 * YYYY-MM-DD, the look-ahead window. A checkout dated today is never called gone: some sites drop a stay from the
 * calendar on its last day.
 */
export function compareCheckouts(events: readonly IcalEvent[], known: readonly KnownCheckout[], platform: string | null | undefined, today: string, last: string): CheckoutChanges {
  const stays = events.filter((e) => isStay(e, platform)).map((e) => ({ uid: e.uid, day: dayOf(e) })).filter((s) => !Number.isNaN(Date.parse(s.day)));
  const byUid = new Map(stays.map((s) => [s.uid, s]));
  const knownUids = new Set(known.map((k) => k.event_uid));
  const out: CheckoutChanges = { fresh: [], moved: [], renamed: [], gone: [] };
  const missing: KnownCheckout[] = [];
  for (const k of known) {
    const now = byUid.get(k.event_uid);
    if (!now) missing.push(k);
    else if (now.day !== k.checkout_date) out.moved.push({ known: k, uid: now.uid, day: now.day });
  }
  const unseen = new Map<string, { uid: string; day: string }>();
  for (const s of stays) if (!knownUids.has(s.uid)) unseen.set(s.uid, s);
  for (const k of missing) {
    const twin = [...unseen.values()].find((s) => s.day === k.checkout_date);
    if (twin) {
      out.renamed.push({ known: k, uid: twin.uid });
      unseen.delete(twin.uid);
    } else if (k.checkout_date > today) out.gone.push(k);
  }
  for (const s of unseen.values()) if (s.day >= today && s.day <= last) out.fresh.push(s);
  return out;
}

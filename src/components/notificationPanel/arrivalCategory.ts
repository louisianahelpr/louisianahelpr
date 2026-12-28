import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import type { Notification } from "./types";

/**
 * Which notification_preferences column decides whether a row may chime on the website (FTU-0498, fix queue 12-03
 * Q4-61). The same resolution as fan_out_push_on_notification (newest: 20261228053333):
 *   1. a job reminder (job_reminder_kind: job_reminder_types by type + title + message LIKE): always on = allowed,
 *      a switchable one follows its own remind_* column;
 *   2. the member's own "Send a test" checks the device only (JOB-611);
 *   3. otherwise the column notification_type_pref_map gives this title, else this type (notification_pref_column,
 *      20261228053333; no row or a NULL column = only the Push switch applies).
 * Both lookup tables are readable by any signed-in member and change only by migration, so they load once per session.
 */

type ReminderRow = { kind: string; always_on: boolean; pref_column: string | null; match_type: string; match_title: string; match_message_like: string | null };
export type ArrivalLookups = { typeColumns: Map<string, string | null>; reminders: ReminderRow[];
  /** SET-08: the switch a title names over its type's own (title_pref_columns; a key with '%' is a pattern). */
  titleColumns?: Map<string, Record<string, string>> };

let lookups: Promise<ArrivalLookups | null> | null = null;

/** Test seam: load the lookup tables again. */
export function resetArrivalCategory(): void {
  lookups = null;
}

async function fetchLookups(): Promise<ArrivalLookups | null> {
  const [map, rem] = await Promise.all([
    supabase.from("notification_type_pref_map").select("type, pref_column, title_pref_columns"),
    supabase.from("job_reminder_types").select("kind, always_on, pref_column, match_type, match_title, match_message_like"),
  ]);
  const error = map.error ?? rem.error;
  if (error) {
    report(error, { severity: "warning", tags: { area: "notifications", op: "arrivalLookups" } });
    return null;
  }
  return {
    typeColumns: new Map((map.data ?? []).map((r) => [r.type, r.pref_column])),
    titleColumns: new Map((map.data ?? []).flatMap((r) => (r.title_pref_columns ? [[r.type, r.title_pref_columns as Record<string, string>] as const] : []))),
    reminders: rem.data ?? [],
  };
}

export function loadArrivalLookups(): Promise<ArrivalLookups | null> {
  if (!lookups) {
    lookups = fetchLookups().then((l) => {
      // A failed read is tried again on the next arrival, never cached as "no rows".
      if (!l) lookups = null;
      return l;
    });
  }
  return lookups;
}

/** Postgres LIKE (default escape \) as a whole-string match. */
function likeMatches(pattern: string, text: string): boolean {
  let re = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === "\\" && i + 1 < pattern.length) {
      i += 1;
      re += pattern[i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (c === "%") re += "[\\s\\S]*";
    else if (c === "_") re += "[\\s\\S]";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`).test(text);
}

/** job_reminder_kind: rows with a message pattern first, then by kind; the first match wins. */
function reminderFor(n: Notification, reminders: ReminderRow[]): ReminderRow | null {
  const hits = reminders.filter((r) => r.match_type === n.type && r.match_title === n.title
    && (r.match_message_like === null || likeMatches(r.match_message_like, n.message ?? "")));
  hits.sort((a, b) => Number(a.match_message_like === null) - Number(b.match_message_like === null)
    || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
  return hits[0] ?? null;
}

/** public.notification_pref_column, in its order: the whole title, the longest title pattern, then the type's switch. */
function columnFor(n: Notification, l: ArrivalLookups): string | null | undefined {
  const byTitle = l.titleColumns?.get(n.type) ?? {};
  if (Object.prototype.hasOwnProperty.call(byTitle, n.title)) return byTitle[n.title];
  const pattern = Object.keys(byTitle).filter((k) => k.includes("%") && likeMatches(k, n.title))
    .sort((a, b) => b.length - a.length || (a < b ? -1 : 1))[0];
  return pattern ? byTitle[pattern] : l.typeColumns.get(n.type);
}

/** True when the row's own switch (reminder or category) is on in this member's settings, as the push decides it. */
export function categoryAllows(n: Notification, prefs: Record<string, unknown>, l: ArrivalLookups): boolean {
  const reminder = reminderFor(n, l.reminders);
  if (reminder && reminder.always_on === true) return true;
  if (n.type === "info" && n.title === "Test from Helpr") return true;
  if (reminder && reminder.pref_column) return prefs[reminder.pref_column] === true;
  const column = columnFor(n, l);
  // No map row: the push still sends (with a server warning), so the page may chime too.
  if (!column) return true;
  // A column the row does not carry (no preferences row yet) is the column default, which the push self-heals to.
  if (!(column in prefs)) return true;
  return prefs[column] === true;
}

// FTU-0661: what "new openings" means, split out of index.ts so vitest can import it (index.ts calls `serve` at load).
//
// save_weekly_availability deletes and re-inserts the whole week, so every press of "Save availability" gives fresh
// updated_at timestamps, unchanged or not. A timestamp cursor therefore told saved-Helpr posters "{name} has new
// openings" when nothing opened. The cursor is now a FINGERPRINT of the weekly slots, and a nudge goes out only when a
// day turns on or a day's hours widen, naming the days.

export type AvailabilityRow = {
  day_of_week?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  specific_date?: string | null;
  is_available?: boolean | null;
};

const PREFIX = "v2:";
const DAY_PLURAL = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

type Slot = { day: number; start: string; end: string };

const hhmm = (t: string | null | undefined) => (t ?? "").slice(0, 5);

/** The weekly open slots as one stable string ("v2:6@09:00-17:00,0@10:00-14:00", sorted). */
export function availabilityFingerprint(rows: AvailabilityRow[]): string {
  const slots = new Set<string>();
  for (const r of rows) {
    if (r.is_available === false || r.specific_date || r.day_of_week == null) continue;
    slots.add(`${r.day_of_week}@${hhmm(r.start_time)}-${hhmm(r.end_time)}`);
  }
  return PREFIX + [...slots].sort().join(",");
}

function parse(fp: string): Slot[] {
  return fp
    .slice(PREFIX.length)
    .split(",")
    .filter(Boolean)
    .map((s) => {
      const [day, span] = s.split("@");
      const [start, end] = (span ?? "").split("-");
      return { day: Number(day), start: start ?? "", end: end ?? "" };
    });
}

/** A slot is covered when an earlier slot on the same day starts no later and ends no earlier (an empty time = all day). */
function covered(slot: Slot, before: Slot[]): boolean {
  return before.some((b) => b.day === slot.day && (b.start === "" || (slot.start !== "" && b.start <= slot.start)) && (b.end === "" || (slot.end !== "" && b.end >= slot.end)));
}

export type OpeningsChange =
  /** No earlier fingerprint (an old timestamp cursor): store this one, tell no one. */
  | { kind: "baseline" }
  | { kind: "none" }
  | { kind: "opened"; newDays: number[]; widerDays: number[] };

/**
 * What changed between the cursor and now. `previous` undefined (never told) counts every open day as new; a cursor
 * that is not a fingerprint (the old timestamp) is a silent baseline, so the switch-over sends nothing.
 */
export function openingsChange(previous: string | undefined, next: string): OpeningsChange {
  if (previous !== undefined && !previous.startsWith(PREFIX)) return { kind: "baseline" };
  const before = previous === undefined ? [] : parse(previous);
  const now = parse(next);
  const daysBefore = new Set(before.map((s) => s.day));
  const newDays = new Set<number>();
  const widerDays = new Set<number>();
  for (const slot of now) {
    if (!daysBefore.has(slot.day)) newDays.add(slot.day);
    else if (!covered(slot, before)) widerDays.add(slot.day);
  }
  if (newDays.size === 0 && widerDays.size === 0) return { kind: "none" };
  const order = (s: Set<number>) => [...s].sort((a, b) => a - b);
  return { kind: "opened", newDays: order(newDays), widerDays: order(widerDays) };
}

function dayList(days: number[]): string {
  const names = days.map((d) => DAY_PLURAL[d] ?? "").filter(Boolean);
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The nudge's words, naming the days ("Maria now has Saturdays open."). */
export function openingsMessage(name: string, change: Extract<OpeningsChange, { kind: "opened" }>): { title: string; message: string } {
  const lead = change.newDays.length > 0
    ? `${name} now has ${dayList(change.newDays)} open.`
    : `${name} has more hours open on ${dayList(change.widerDays)}.`;
  return { title: `${name} has new openings`, message: `${lead} Tap to send a direct offer.` };
}

// The member's quiet hours, for the website's arrival chime and toast (JOB-607, fix queue 12-03 Q4-61).
// A copy of supabase/functions/send-push-notification/quietHours.ts (the edge function cannot import from src/,
// and src/ cannot import Deno code). Same window, same zone: a chime never sounds when the push would be held.
// src/test/fixQueue1203/q4-61.test.ts checks the two bodies stay the same.
export const QUIET_HOURS_TIME_ZONE = 'America/Chicago'

// Parse a Postgres `time` value (typically `HH:MM:SS` or `HH:MM`) into
// minutes-since-midnight. Returns NaN for unparseable input so the
// caller can fail-open.
function timeToMinutes(t: string): number {
  const parts = t.split(':')
  if (parts.length < 2) return NaN
  const h = Number(parts[0])
  const m = Number(parts[1])
  if (!Number.isFinite(h) || !Number.isFinite(m)) return NaN
  return h * 60 + m
}

// Minutes since local midnight of `now` in `timeZone`.
function localMinutes(now: Date, timeZone: string = QUIET_HOURS_TIME_ZONE): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const hour = Number(parts.find((p) => p.type === 'hour')?.value)
  const minute = Number(parts.find((p) => p.type === 'minute')?.value)
  // Some engines render midnight as "24" even with h23; normalise.
  return (hour % 24) * 60 + minute
}

// Test whether `now` falls inside the [quietStart, quietEnd) window, read as
// wall-clock times in `timeZone`. The window may cross midnight (e.g. 22:00 →
// 07:00), in which case "inside" means now >= start OR now < end.
export function isInQuietHours(
  quietStart: string,
  quietEnd: string,
  now: Date,
  timeZone: string = QUIET_HOURS_TIME_ZONE,
): boolean {
  const startMin = timeToMinutes(quietStart)
  const endMin = timeToMinutes(quietEnd)
  if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) return false
  // Equal start/end → empty window (no quiet hours).
  if (startMin === endMin) return false
  const nowMin = localMinutes(now, timeZone)
  if (startMin < endMin) {
    // Same-day window, e.g. 13:00 → 14:00.
    return nowMin >= startMin && nowMin < endMin
  }
  // Crosses midnight, e.g. 22:00 → 07:00.
  return nowMin >= startMin || nowMin < endMin
}

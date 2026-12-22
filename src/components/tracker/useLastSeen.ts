import { useEffect, useState } from "react";

/**
 * JOB-259: how old the Helpr's point may be before the poster's map stops drawing it as live. The watch writes at least
 * every 2 minutes even when the car is not moving (enRouteLocation's heartbeat), so 5 minutes without one means the
 * phone stopped sharing (app closed, no signal), and the poster is told when the Helpr was last seen instead.
 */
const LIVE_FOR_MS = 5 * 60_000;

/** The "Last seen" words' key and number once the last point is too old to be live; null while it is fresh. */
export function lastSeen(updatedAt: string | null | undefined, now: number): { key: "trk.seen.min" | "trk.seen.hr"; n: string } | null {
  const at = updatedAt ? Date.parse(updatedAt) : NaN;
  if (!Number.isFinite(at) || now - at <= LIVE_FOR_MS) return null;
  const min = Math.floor((now - at) / 60_000);
  return min < 60 ? { key: "trk.seen.min", n: String(min) } : { key: "trk.seen.hr", n: String(Math.floor(min / 60)) };
}

/** lastSeen for a point on the way, with its own clock; null (and no clock) in every other step. */
export function useLastSeen(point: { status?: string | null; latitude?: number | null; updated_at?: string | null } | null | undefined) {
  const on = point?.status === "on_the_way" && point.latitude != null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [on]);
  return on ? lastSeen(point.updated_at, now) : null;
}

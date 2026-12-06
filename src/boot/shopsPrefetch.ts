/**
 * Start a member's Shops Browse from the ENTRY, beside the app's own download (SHO-011; same idea as
 * declutterPrefetch.ts and homePrefetch.ts).
 *
 * /shops' cards waited on a chain that began only once the app had drawn: the switches and the member's own row, then
 * the first page of shops measured from where that row says they are. So a cold /shops asks the first two here at once
 * and, when Shops is on for the member, the first page off their answers.
 *
 * The app's own reads take each answer ONCE: the switches through the You landing's slot (profileBootTake.ts), the
 * member's row and admin role through /jobs' (jobsPrefetchTake.ts "me"), and the shops through
 * src/lib/shops/bootPrefetch.ts. Uses the session the app would use, sent only to the app's own Supabase. No usable
 * session, any failure, or a member whose position needs a ZIP lookup: nothing is handed over and that query reads as
 * it always did.
 *
 * NOTHING outside the entry may import this file (see guestJobsPrefetch.ts). So the page size is a COPY of
 * SHOPS_BROWSE_PAGE. Guard: src/test/fixQueue1203/q2-09.test.tsx.
 */
import { storedSession } from "./storedSession";
import { FIRST_SCREEN_SWITCH_KEYS } from "./declutterPrefetch";
import { JOBS_PREFETCH_KEY, currentUserUrls } from "./jobsPrefetch";
import { PROFILE_PREFETCH_KEY } from "./profilePrefetch";

/** Same string as the take module's KEY (the test pins it). */
export const SHOPS_PREFETCH_KEY = "__lhShopsPrefetch";
/** Copy of SHOPS_BROWSE_PAGE in src/lib/shops/api.ts (the test pins it). */
export const SHOPS_FIRST_PAGE = 60;

type Row = Record<string, unknown>;

/** One read's parsed JSON body, or null on any failure (never a rejection). */
const json = (p: Promise<Response>): Promise<unknown> =>
  p.then((r) => (r.ok ? (r.json() as Promise<unknown>) : null)).catch(() => null);

const rowsOf = (x: unknown): Row[] | null => (Array.isArray(x) ? (x as Row[]) : null);

/**
 * Where Browse will measure from, by useDeclutterOrigin's rule on a cold load (no device fix yet): the row's own
 * position, else nowhere. undefined = the app has to work it out from a ZIP or a parish, so it is not guessed here.
 */
export function positionOf(row: Row): { lat: number; lng: number } | null | undefined {
  const lat = row.latitude == null ? NaN : Number(row.latitude);
  const lng = row.longitude == null ? NaN : Number(row.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  return row.zip_code || row.parish ? undefined : null;
}

/** Called by the entry. No-op unless this is a cold load of /shops opening on its whole Browse list, with a live session. */
export function startShopsPrefetch(pathname: string, search: string): void {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path !== "/shops" || typeof fetch !== "function") return;
  const q = new URLSearchParams(search);
  if ((q.get("tab") ?? "browse") !== "browse" || q.get("q") || q.get("group")) return;
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  const session = storedSession(Date.now() / 1000);
  if (!base || !key || !session) return;
  const headers = { apikey: key, Authorization: `Bearer ${session.token}`, "Content-Type": "application/json", Accept: "application/json" };
  const rpc = (name: string, body: unknown) =>
    json(fetch(`${base.replace(/\/$/, "")}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(body) }));
  const switches = rpc("feature_switches_for_me", { p_keys: FIRST_SCREEN_SWITCH_KEYS });
  const mine = currentUserUrls(base, session.userId);
  const profile = json(fetch(mine.profile, { headers })).then(rowsOf);
  const admin = json(fetch(mine.admin, { headers })).then(rowsOf);
  const me = Promise.all([profile, admin]).then(([p, a]) => (p && a ? { profile: p, admin: a } : null));
  // Asked only when Shops is on for this member: the read is refused otherwise (require_feature).
  const first = Promise.all([switches, profile]).then(async ([s, p]) => {
    if ((s as Row | null)?.shops !== true || p?.length !== 1) return null;
    const at = positionOf(p[0]);
    if (at === undefined) return null;
    const lat = at?.lat ?? null;
    const lng = at?.lng ?? null;
    const rows = rowsOf(await rpc("shops_browse", { p_lat: lat, p_lng: lng, p_limit: SHOPS_FIRST_PAGE }));
    return rows ? { lat, lng, rows } : null;
  });
  const w = window as unknown as Record<string, unknown>;
  const stamp = { at: Date.now(), userId: session.userId };
  const none = Promise.resolve(null);
  w[PROFILE_PREFETCH_KEY] = { ...stamp, keys: FIRST_SCREEN_SWITCH_KEYS.join(","), switches, open: none, page: none };
  w[JOBS_PREFETCH_KEY] = { ...stamp, me };
  w[SHOPS_PREFETCH_KEY] = { ...stamp, first };
}

/**
 * The hand-over from the entry's job page read (src/boot/jobPagePrefetch.ts, SPQ-03). The entry must never import this
 * file, nor this file the boot module (see guestJobsPrefetch.ts for why).
 *
 * Taken ONCE (a refetch must reach the server), only for the job and the member it was read for, and only while fresh.
 * `undefined`: nothing to hand over, and fetchJobPage asks Supabase as it always did.
 */

/** Same string as JOB_PAGE_PREFETCH_KEY in the boot module (the test pins it). */
const KEY = "__lhJobPagePrefetch";
/** An answer older than this is not handed out: the page asks afresh. */
export const JOB_PAGE_PREFETCH_MAX_AGE_MS = 30_000;
/** The longest the page waits on a read still in flight before asking for itself (as the Jobs list, jobsPrefetchTake.ts). */
const JOB_PAGE_PREFETCH_WAIT_MS = 3_000;

type JobRow = Record<string, unknown> | null;
interface Slot { at: number; userId: string; jobId: string; rows: Promise<unknown[]> }

/** The party row and the browse row (null: the row policies returned none), once. */
export async function takeJobPagePrefetch(jobId: string, userId: string | undefined, now: number = Date.now()): Promise<{ own: JobRow; browse: JobRow } | undefined> {
  const w = window as unknown as Record<string, Slot | undefined>;
  const s = w[KEY];
  // Spent by the first read either way: after it, the page has newer than this.
  w[KEY] = undefined;
  if (!s || s.jobId !== jobId || s.userId !== userId || now - s.at > JOB_PAGE_PREFETCH_MAX_AGE_MS) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<unknown[]>((r) => { timer = setTimeout(() => r([]), JOB_PAGE_PREFETCH_WAIT_MS); });
  const [ownRows, browseRows] = await Promise.race([s.rows, late]);
  clearTimeout(timer);
  if (!Array.isArray(ownRows) || !Array.isArray(browseRows) || ownRows.length > 1 || browseRows.length > 1) return undefined;
  const own = (ownRows[0] ?? null) as JobRow;
  const browse = (browseRows[0] ?? null) as JobRow;
  // A member who still owes their 6-digit code gets no `jobs` row at all, and the entry's read ran before they typed it:
  // "nothing here", and "someone else's view of my own job", may both be untrue by now. The page asks for itself.
  if (!own && (!browse || browse.customer_id === userId)) return undefined;
  return { own, browse };
}

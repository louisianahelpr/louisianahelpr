/**
 * SHO-405: THE MESSAGES BADGE TAKES ITS SHOP CHAT COUNT FROM THE BADGE READ. The Messages badge
 * (useShopTalksInBadge, both navs) read the whole shop chat list on every signed-in page just to count the unread
 * ones. The one badge read every page makes (my_badge_reads, src/lib/badgeReads.ts) now carries that count as its
 * 'shop_talks_unread' section (migration 20261221209006). The two live in separate chunks, so they meet here, as the
 * online pill and the badge read do (src/lib/helprTasks/onlineHandoff.ts):
 *
 * - the badge read hands over the count, or null when it could not read it;
 * - the badge's FIRST read of a page load waits for that, at most HANDOFF_CAP_MS, and reads the count on its own when
 *   it was not handed over in time;
 * - one handoff per member per page load: every later reason (a new notice, back to the front) is its own small read,
 *   so an older badge answer never overwrites a newer count.
 *
 * No Supabase import here. Guard: src/test/badgeReadsOneRequest.test.ts.
 */
import { raceVisibleDeadline } from "@/lib/visibleDeadline";

/** How long the badge's first read waits for the badge read before reading on its own. */
const HANDOFF_CAP_MS = 10_000;
/** A count older than this is not taken. */
const ANSWER_MAX_AGE_MS = 60_000;

const answers = new Map<string, { at: number; unread: number | null }>();
const expected = new Set<string>();
const done = new Set<string>();
const waiters = new Map<string, Set<() => void>>();

function wake(uid: string): void {
  const waiting = waiters.get(uid);
  waiters.delete(uid);
  for (const go of waiting ?? []) go();
}

/** NeedsYouMount says a badge read will come for this member; without it the badge never waits. */
export function expectShopUnreadFromBadge(uid: string): void {
  if (uid) expected.add(uid);
}

/** The badge read's answer: the count, or null (it could not read it). */
export function handShopUnreadFromBadge(uid: string, unread: number | null): void {
  if (!uid || done.has(uid)) return;
  answers.set(uid, { at: Date.now(), unread });
  wake(uid);
}

/** The badge's first read: the handed-over count, or null when the badge must read on its own. */
export async function takeShopUnreadFromBadge(uid: string, capMs = HANDOFF_CAP_MS): Promise<number | null> {
  if (!expected.has(uid) || done.has(uid)) return null;
  if (!answers.has(uid)) {
    let go!: () => void;
    const woken = new Promise<void>((resolve) => { go = resolve; });
    const waiting = waiters.get(uid) ?? new Set<() => void>();
    waiting.add(go);
    waiters.set(uid, waiting);
    // Visible time only (readDeadlinesCountVisibleTime), as the online pill's wait counts it.
    await raceVisibleDeadline(woken, capMs, "shop unread handoff cap").catch(() => {
      // Not an error: the badge read did not answer in time, so the badge reads the count itself (null below).
      waiting.delete(go);
    });
  }
  const answer = answers.get(uid);
  done.add(uid);
  answers.delete(uid);
  return answer && Date.now() - answer.at <= ANSWER_MAX_AGE_MS ? answer.unread : null;
}

/** Sign-out (through resetOnlineHandoff) and tests: forget every member's handoff. */
export function resetShopUnreadHandoff(): void {
  answers.clear();
  expected.clear();
  done.clear();
  for (const uid of [...waiters.keys()]) wake(uid);
}

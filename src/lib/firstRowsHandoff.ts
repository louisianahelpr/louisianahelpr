/**
 * One chat list read per page load on /messages (request budgets, 2026-12-29). The Messages badge reads the member's
 * order chats and Homes chats to count the unread ones, and Messages reads the same two lists a moment later to show
 * them (or the page reads first and the badge after): each list came down twice. Whichever asks first offers the rows it
 * is reading, and the other takes them.
 *
 * Taken ONCE, only by the member it was read for, and only while the read is still out or answered within
 * FRESH_MS: a refetch (a chat was opened, a message sent) always reaches the server. A failed read is the taker's failure
 * too, and React Query's retry then reads for itself. No Supabase import here: the badge is on every signed-in page.
 *
 * Guard: src/test/chatBadgeOneReadPerPage.test.tsx.
 */
import type { QueryClient } from "@tanstack/react-query";

export type ChatList = "order" | "home";
type Reader = "badge" | "page";

/** An answer older than this is not handed out. */
const FRESH_MS = 2_000;

const held = new Map<ChatList, { by: Reader; userId: string; rows: Promise<unknown>; answeredAt: number | null }>();

/** Offers the read `by` just started. Returns the same promise. */
export function offerFirstRows<T>(list: ChatList, by: Reader, userId: string, rows: Promise<T>): Promise<T> {
  const entry = { by, userId, rows, answeredAt: null as number | null };
  held.set(list, entry);
  rows.then(() => { entry.answeredAt = Date.now(); }, () => { if (held.get(list) === entry) held.delete(list); });
  return rows;
}

/** The rows the OTHER reader offered, once; null when there are none to take (`by` then reads for itself). */
export function takeFirstRows<T>(list: ChatList, by: Reader, userId: string): Promise<T> | null {
  const entry = held.get(list);
  held.delete(list);
  if (!entry || entry.by === by || !userId || entry.userId !== userId) return null;
  if (entry.answeredAt !== null && Date.now() - entry.answeredAt > FRESH_MS) return null;
  return entry.rows as Promise<T>;
}

/** A chat was read or written: rows from before that are never handed out. */
export function dropFirstRows(list: ChatList): void {
  held.delete(list);
}

/** Signing out: nothing read for this member stays in memory. */
export function forgetFirstRows(): void {
  held.clear();
}

/**
 * Messages' read of a chat list under `key`. Only its FIRST read may take the badge's rows. Every later one has a reason
 * (a chat was read, a message sent), and the badge may have read just before it: a message arrives in an open chat, the
 * bell moves, the badge reads it as unread, the chat is marked read, and the refetch took those older rows, so the chat
 * stayed bold (DEC-462).
 */
export function readRowsForPage<T>(qc: QueryClient, key: readonly unknown[], list: ChatList, userId: string, read: () => Promise<T>): Promise<T> {
  const first = qc.getQueryState(key)?.data === undefined;
  return (first ? takeFirstRows<T>(list, "page", userId) : null) ?? offerFirstRows(list, "page", userId, read());
}

import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { report } from "@/lib/errorLogger";

/**
 * FTU-0475: the inbox read the newest 200 messages, so a thread that last spoke before those was in no list and no
 * search. get_older_conversations returns the newest message of each such thread; "Load older conversations" asks for
 * one more page of them, and every later refetch of the inbox asks for the same pages again.
 */
export const OLDER_PAGE = 50;
/** get_older_conversations' own ceiling. */
const OLDER_MAX = 1000;

type OlderState = { uid: string | null; pages: number; more: boolean; failed: boolean };
const NONE: OlderState = { uid: null, pages: 0, more: false, failed: false };
let state: OlderState = NONE;
const listeners = new Set<() => void>();
const set = (next: OlderState) => { state = next; listeners.forEach((l) => l()); };
const mine = (uid: string): OlderState => (state.uid === uid ? state : { ...NONE, uid });

export function useOlderConversations(uid: string | null | undefined): { more: boolean; failed: boolean } {
  const s = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
  return uid && s.uid === uid ? s : NONE;
}

/** One more page on the next inbox read. A failed page is asked for again, never skipped. */
export function askForOlderConversations(uid: string): void {
  const s = mine(uid);
  set({ ...s, pages: s.failed ? s.pages : s.pages + 1, failed: false });
}

export function resetOlderConversations(): void { set(NONE); }

async function read(uid: string, before: string): Promise<unknown[]> {
  const { pages } = mine(uid);
  const want = Math.min(pages * OLDER_PAGE, OLDER_MAX);
  // One extra row answers "is there more" without a count.
  const { data, error } = await supabase.rpc("get_older_conversations", { p_before: before, p_limit: Math.min(want + 1, OLDER_MAX) });
  // `pages` is read again: a tap may have landed while this was out.
  const now = mine(uid);
  if (error) {
    // Not deployed yet: the inbox stays as it was. Anything else keeps the button, which then says it failed.
    const missing = isMissingRpcNamed(error, "get_older_conversations");
    if (!missing) report(error, { severity: "warning", tags: { source: "loadConversations.older" } });
    set({ ...now, more: !missing && want > 0, failed: !missing && want > 0 });
    return [];
  }
  const rows = (data ?? []) as unknown[];
  set({ ...now, more: rows.length > want, failed: false });
  return rows.slice(0, want);
}

/**
 * The older threads' newest messages the member has asked for so far. Before any tap nothing is waited for: the read
 * only finds out whether the button has anything to load.
 */
export async function readOlderConversations(uid: string, before: string): Promise<unknown[]> {
  if (mine(uid).pages === 0) { void read(uid, before).catch(() => { /* no button is all that is lost */ }); return []; }
  return read(uid, before);
}

/**
 * MNO-18 (messages audit 12-27): the inbox search looked at names, job titles and the newest message only, though the
 * screen said to try a different "keyword": a word someone wrote last week found nothing. Once the member has typed a
 * word, the database is asked which of their own chats hold it (row security returns only their messages). Asked only
 * while searching, so opening the inbox downloads nothing more.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isClearedMessage } from "@/lib/clearedConversations";
import { report } from "@/lib/errorLogger";
import { unwrap } from "@/lib/supabaseResult";
import { teamThreadKey } from "@/lib/teamThread";

/** Shorter than this matches almost every chat. */
const MIN_LETTERS = 3;
const TYPING_PAUSE_MS = 350;
const MAX_ROWS = 200;
/** One shared empty answer, so a list with no search is not worked out again on every render. */
const NONE: ReadonlySet<string> = new Set<string>([]);

/** How a chat is named here and in the list: its job and the other person (a team chat by its own key alone). */
export const textMatchKey = (c: { jobId: string; otherUserId: string | null; teamThread?: unknown }): string =>
  c.teamThread ? c.jobId : `${c.jobId}_${c.otherUserId}`;

/** %, _ and \ are wildcards in a search pattern; typed by a member they are just characters. */
const literal = (words: string): string => words.replace(/[\\%_]/g, (ch) => `\\${ch}`);

async function chatsWithText(userId: string, words: string): Promise<string[]> {
  const rows = unwrap(await supabase
    .from("messages")
    .select("job_id, team_thread_user_id, sender_id, receiver_id, created_at")
    .ilike("content", `%${literal(words)}%`)
    .eq("is_system", false)
    // The same mirror of the read rule every chat read has: never a message the server hid from me.
    .or(`sender_id.eq.${userId},and(receiver_id.eq.${userId},flagged_hidden.eq.false)`)
    .order("created_at", { ascending: false })
    .limit(MAX_ROWS));
  const keys = new Set<string>();
  for (const m of rows ?? []) {
    if (m.job_id === null) {
      if (m.team_thread_user_id) keys.add(teamThreadKey(m.team_thread_user_id));
      continue;
    }
    const other = m.sender_id === userId ? m.receiver_id : m.sender_id;
    // "Delete for me": what came before the clear is gone for this member, from the search too.
    if (!isClearedMessage(userId, m.job_id, other, m.created_at)) keys.add(textMatchKey({ jobId: m.job_id, otherUserId: other }));
  }
  return [...keys];
}

/** The chats (textMatchKey) whose messages hold these words, and whether that is still being looked up. */
export function useMessageTextMatches(userId: string | null, query: string): { matches: ReadonlySet<string>; looking: boolean } {
  const words = query.trim();
  const ask = !!userId && words.length >= MIN_LETTERS;
  // The last answer, with the words it is for: an answer to older words is never shown for newer ones.
  const [answer, setAnswer] = useState<{ words: string; chats: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    if (!ask) return;
    let current = true;
    const id = window.setTimeout(() => {
      chatsWithText(userId!, words)
        .catch((err: unknown) => {
          // Names, titles and newest messages still match; the search only finds less.
          report(err, { severity: "warning", tags: { source: "useMessageTextMatches" } });
          return [];
        })
        .then((chats) => { if (current) setAnswer({ words, chats: new Set(chats) }); });
    }, TYPING_PAUSE_MS);
    return () => { current = false; window.clearTimeout(id); };
  }, [ask, userId, words]);
  const mine = ask && answer?.words === words ? answer : null;
  return { matches: mine?.chats ?? NONE, looking: ask && !mine };
}

/**
 * PUB-12 (audit 12-27): a message typed on the support form was gone after a refresh, or after tapping "Quick answers"
 * and coming back. It is kept in this tab (sessionStorage, never the device's long-term storage: it can hold a private
 * complaint) until it is sent, and given back only to the same person: the account it was typed under, or a guest.
 * A link that opens the form pre-aimed (?topic= / ?subject=) keeps its own topic and subject over the kept ones.
 * Guard: src/test/audit1227/pubSupportDraft.test.tsx.
 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { findSupportTopic } from "@/lib/supportTopics";
import type { Draft } from "./supportDraft";

const KEY = "helpr.supportDraft";
type Kept = { who: string; draft: Draft };

function readKept(who: string): Draft | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Kept | null;
    if (!kept || kept.who !== who) return null;
    const s = (v: unknown) => (typeof v === "string" ? v : "");
    const d = kept.draft;
    return { name: s(d.name), email: s(d.email), topic: findSupportTopic(s(d.topic))?.key ?? "", subject: s(d.subject), message: s(d.message) };
  } catch {
    // Storage is blocked or the value is not ours: the form just starts empty.
    return null;
  }
}

function writeKept(kept: Kept | null) {
  try {
    if (kept) sessionStorage.setItem(KEY, JSON.stringify(kept));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage is blocked (private browsing): the draft lives only on the screen, as before.
  }
}

/** Gives back the kept draft once we know who is writing, then keeps every change; `done` (sent, or answered) forgets it. */
export function useKeptSupportDraft({ draft, setDraft, who, ready, aimed, done }: {
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft>>;
  /** The signed-in account's id, or "" for a guest. */
  who: string;
  ready: boolean;
  /** The topic and subject the link itself asked for. */
  aimed: Pick<Draft, "topic" | "subject">;
  done: boolean;
}) {
  const restoredFor = useRef<string | null>(null);
  const { topic, subject } = aimed;
  useEffect(() => {
    if (!ready || restoredFor.current === who) return;
    restoredFor.current = who;
    const kept = readKept(who);
    if (!kept) return;
    // Anything typed before we knew who it was stays.
    setDraft((now) => ({
      name: now.name || kept.name,
      email: now.email || kept.email,
      topic: topic || now.topic || kept.topic,
      subject: subject || now.subject || kept.subject,
      message: now.message || kept.message,
    }));
  }, [ready, who, topic, subject, setDraft]);
  useEffect(() => {
    if (!ready || restoredFor.current !== who) return;
    const typed = draft.name || draft.email || draft.message || draft.subject !== subject;
    writeKept(!done && typed ? { who, draft } : null);
  }, [ready, who, draft, subject, done]);
}

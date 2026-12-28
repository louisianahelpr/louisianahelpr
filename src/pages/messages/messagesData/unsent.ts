/**
 * MNO-05 + MNO-23 (messages audit 12-27): a message is on its way, sent, or "Not sent" with a way to try again. Never gone.
 *
 * A failed message lived only in the open chat's memory: Back, or a refresh, and it was gone, with nothing in the inbox
 * to say so. A photo or voice note that failed to upload was thrown away. Every message is now written down here, per
 * member in this browser, from the moment Send is tapped until the server has it:
 *   - the chat shows it again when it opens, last in the list, with Try again and Delete;
 *   - the inbox row says "Not sent" (and a chat that has no other message yet still gets its row);
 *   - its photo or voice note waits with it (IndexedDB, so a refresh keeps it).
 * A send that a refresh or a closed tab cut short goes on by itself when Messages opens within RESUME_MS; an older one
 * waits for the member, because "I'm outside" is not true the next day. Sending twice cannot happen: the message keeps
 * its client_id, and the server refuses a second row with it (Q268).
 */
import type { Conversation, Message } from "@/components/messages/types";
import { CHAT_UNSENT_FILE_PREFIX, CHAT_UNSENT_PREFIX, onChatDeviceCleared } from "@/lib/chatDevice";
import { loadModule } from "@/lib/loadModule";
import { isTeamThreadKey } from "@/lib/teamThread";

/** The photo, PDF or voice note of a message that has not been uploaded yet. */
export type UnsentFile = { blob: Blob; name: string; mime: string; duration?: number; voice?: boolean };
type Unsent = { message: Message; convo: Conversation };

/** How long an interrupted send still goes on by itself. */
const RESUME_MS = 2 * 60_000;
/** After a month an unsent message is let go. */
const KEEP_MS = 30 * 86_400_000;
const CHANGED = "helpr:unsent-changed";

// The file store, loaded alone and only when a file is kept or let go (dynamicImportThenDoesNoWork.test.ts).
const fileStore = () => loadModule(() => import("idb-keyval"));
const storageKey = (uid: string) => `${CHAT_UNSENT_PREFIX}${uid}`;
const fileKey = (clientId: string) => `${CHAT_UNSENT_FILE_PREFIX}${clientId}`;

/** What this tab knows, per member: the fallback when the browser will not store anything, and this visit's files. */
type Tab = { list: Unsent[]; inStorage: boolean; files: Map<string, UnsentFile> };
const tabs = new Map<string, Tab>();
const tabOf = (uid: string): Tab => {
  const known = tabs.get(uid);
  if (known) return known;
  const tab: Tab = { list: [], inStorage: true, files: new Map() };
  tabs.set(uid, tab);
  return tab;
};
/** Being sent by this tab right now (message nonces, no words). */
const inFlight = new Set<string>();
// Sign-out (chatDevice.ts): this tab forgets them too.
onChatDeviceCleared(() => { tabs.clear(); inFlight.clear(); });

/** The photo, PDF or voice note of a message that no longer waits. */
function forgetFile(uid: string, message: Message): void {
  if (!message.attachment_mime || !message.clientId) return;
  tabOf(uid).files.delete(message.clientId);
  const key = fileKey(message.clientId);
  void fileStore().then((m) => (m ? m.del(key) : undefined)).catch(() => {
    // No IndexedDB: nothing was stored there.
  });
}

function read(uid: string): Unsent[] {
  const tab = tabOf(uid);
  let list = tab.list;
  if (tab.inStorage) {
    try {
      // The stored list wins: another tab may have added to it or sent from it.
      list = JSON.parse(window.localStorage.getItem(storageKey(uid)) ?? "[]") as Unsent[];
    } catch { // Storage off or unreadable: this tab's own copy holds everything sent in this visit.
      list = tab.list;
    }
  }
  const kept = list.filter((u) => Date.now() - Date.parse(u.message.created_at) < KEEP_MS);
  if (kept.length < list.length) { // let go after a month, its file with it
    for (const u of list) if (!kept.includes(u)) forgetFile(uid, u.message);
    write(uid, kept);
  }
  return kept;
}

function write(uid: string, list: Unsent[]): void {
  const tab = tabOf(uid);
  tab.list = list;
  try {
    if (list.length > 0) window.localStorage.setItem(storageKey(uid), JSON.stringify(list));
    else window.localStorage.removeItem(storageKey(uid));
    tab.inStorage = true;
  } catch { // Private mode or full: kept in memory for this visit.
    tab.inStorage = false;
  }
}

/** `settled` is the server's row when the message was sent, null when it was deleted, absent when it only changed. */
type UnsentChange = { clientId?: string; message?: Message; settled?: Message | null };
const announce = (change: UnsentChange) => window.dispatchEvent(new CustomEvent<UnsentChange>(CHANGED, { detail: change }));

/** Called on every change, in this tab and (without details) in the others. Returns the unsubscribe. */
export function onUnsentChange(fn: (change: UnsentChange) => void): () => void {
  const here = (e: Event) => fn((e as CustomEvent<UnsentChange>).detail);
  const elsewhere = (e: StorageEvent) => { if (e.key?.startsWith("helpr.chatUnsent:")) fn({}); };
  window.addEventListener(CHANGED, here);
  window.addEventListener("storage", elsewhere);
  return () => { window.removeEventListener(CHANGED, here); window.removeEventListener("storage", elsewhere); };
}

/** Write a message down (on Send), or its new state. The file is given once. */
export function keepUnsent(message: Message, convo?: Conversation, file?: UnsentFile): void {
  const uid = message.sender_id;
  const clientId = message.clientId;
  if (!clientId) return;
  const list = read(uid);
  const at = list.findIndex((u) => u.message.clientId === clientId);
  if (at >= 0) list[at] = { ...list[at], message };
  // The signed picture address in the row expires within the hour; everything else can be drawn again as it is.
  else if (convo) list.push({ message, convo: { ...convo, lastMessageAttachmentSignedUrl: null, unread: 0, notSent: undefined } });
  else return; // sent or deleted meanwhile
  if (file) {
    tabOf(uid).files.set(clientId, file);
    void fileStore().then((m) => (m ? m.set(fileKey(clientId), file) : undefined)).catch(() => {
      // No IndexedDB (private mode): the file is kept for this visit.
    });
  }
  write(uid, list);
  announce({ clientId, message });
}

export const startSending = (clientId: string | undefined): void => { if (clientId) inFlight.add(clientId); };
export const stopSending = (clientId: string | undefined): void => { if (clientId) inFlight.delete(clientId); };
export const isSendingHere = (clientId: string | undefined): boolean => !!clientId && inFlight.has(clientId);

/** The server has it (its row), or the member deleted it (null). */
export function dropUnsent(uid: string, clientId: string, settled: Message | null): void {
  const list = read(uid);
  const gone = list.find((u) => u.message.clientId === clientId);
  if (gone) {
    forgetFile(uid, gone.message);
    write(uid, list.filter((u) => u !== gone));
  }
  announce({ clientId, settled });
}

/** Whether this message still waits here: not sent, not deleted, its chat not blocked or removed. */
export const isUnsent = (uid: string, clientId: string | undefined): boolean =>
  !!clientId && read(uid).some((u) => u.message.clientId === clientId);

/** A chat the member blocked or deleted for themselves takes its unsent messages with it, so its row cannot come back. */
export function dropUnsentChats(uid: string, gone: (convo: Conversation) => boolean): void {
  for (const u of read(uid)) if (u.message.clientId && gone(u.convo)) dropUnsent(uid, u.message.clientId, null);
}

/** The people whose only place in this inbox is a message that was never sent: a block may have taken their chat away. */
export const onlyUnsentWith = (uid: string, list: Conversation[]): string[] =>
  read(uid).filter((u) => !isTeamThreadKey(u.convo.jobId) && !list.some((c) => sameChat(c, u.convo)))
    .map((u) => u.convo.otherUserId).filter((id): id is string => !!id);

export async function unsentFile(uid: string, clientId: string): Promise<UnsentFile | null> {
  const here = tabOf(uid).files.get(clientId);
  if (here) return here;
  try {
    const { get } = await import("idb-keyval");
    return (await get<UnsentFile>(fileKey(clientId))) ?? null;
  } catch { // No IndexedDB: the file did not outlive the visit it was picked in.
    return null;
  }
}

/** A send this tab is not doing and that is too old to go on by itself reads "Not sent". */
const shown = (m: Message): Message => {
  if (m.sendStatus !== "sending" || isSendingHere(m.clientId) || Date.now() - Date.parse(m.created_at) < RESUME_MS) return m;
  return { ...m, sendStatus: "failed" };
};

const sameChat = (a: Pick<Conversation, "jobId" | "otherUserId">, b: Pick<Conversation, "jobId" | "otherUserId">) =>
  a.jobId === b.jobId && (isTeamThreadKey(a.jobId) || a.otherUserId === b.otherUserId);

/** This chat's unsent messages, oldest first. */
const unsentIn = (uid: string, convo: Pick<Conversation, "jobId" | "otherUserId">): Message[] =>
  read(uid).filter((u) => sameChat(u.convo, convo)).map((u) => shown(u.message));

/** Sends cut short a moment ago by a refresh or a closed tab, ready to go on. */
export const interruptedSends = (uid: string): Message[] =>
  read(uid).map((u) => u.message).filter((m) => m.sendStatus === "sending" && !isSendingHere(m.clientId) && Date.now() - Date.parse(m.created_at) < RESUME_MS);

/**
 * The inbox with its unsent messages: a row whose chat holds one says so, and a chat whose only message was never sent
 * gets the row it had when Send was tapped. Unchanged rows keep their identity (the list's rows are memoized).
 */
export function withUnsent(uid: string, list: Conversation[]): Conversation[] {
  const waiting = read(uid).filter((u) => shown(u.message).sendStatus !== "sending");
  if (waiting.length === 0) return list;
  const latest = (c: Conversation) => waiting.filter((u) => sameChat(u.convo, c)).map((u) => u.message).pop();
  const marked = list.map((c) => {
    const m = latest(c);
    return m ? { ...c, notSent: { text: m.content, mime: m.attachment_mime } } : c;
  });
  const missing = waiting.filter((u, i) => !list.some((c) => sameChat(c, u.convo)) && waiting.findIndex((w) => sameChat(w.convo, u.convo)) === i);
  if (missing.length === 0) return marked;
  return [...missing.map((u) => {
    const m = latest(u.convo)!;
    return { ...u.convo, lastAt: m.created_at, notSent: { text: m.content, mime: m.attachment_mime } };
  }), ...marked].sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt));
}

/** The server's rows plus this chat's unsent messages. A message the server already has is let go. */
export function withUnsentMessages(uid: string, convo: Pick<Conversation, "jobId" | "otherUserId">, rows: Message[]): Message[] {
  const arrived = new Map(rows.filter((m) => m.client_id).map((m) => [m.client_id as string, m]));
  const waiting = unsentIn(uid, convo);
  for (const m of waiting) if (arrived.has(m.clientId!) && !isSendingHere(m.clientId)) dropUnsent(uid, m.clientId!, arrived.get(m.clientId!)!);
  return [...rows, ...waiting.filter((m) => !arrived.has(m.clientId!))];
}

/** One change applied to the bubbles on screen: sent, deleted, or a new state. Never adds a bubble twice. */
export function applyUnsentChange(prev: Message[], { clientId, message, settled }: UnsentChange): Message[] {
  if (!clientId) return prev;
  const isIt = (m: Message) => m.clientId === clientId && !!m.sendStatus;
  if (!prev.some(isIt)) return prev;
  if (settled === null) return prev.filter((m) => !isIt(m));
  if (settled) {
    // The live copy may have arrived first: then only the waiting bubble goes.
    if (prev.some((m) => m.id === settled.id && !isIt(m))) return prev.filter((m) => !isIt(m));
    return prev.map((m) => (isIt(m) ? { ...settled, clientId } : m));
  }
  return message ? prev.map((m) => (isIt(m) ? message : m)) : prev;
}

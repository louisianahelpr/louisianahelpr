/**
 * CLASS GUARD (docs/OPEN.md Q262, receiver half): a message's receiver can be
 * a deleted account. Owner decision 2026-09-24: what a surviving user sent TO
 * an account that is then deleted is KEPT, so `messages.receiver_id` is
 * nullable with `messages_receiver_id_fkey ... ON DELETE SET NULL`
 * (supabase/migrations/20260924013306_messages_receiver_set_null.sql).
 *
 * The class is "code that assumes the other party of a thread exists":
 *   1. the schema really is SET NULL + nullable (newest migration wins);
 *   2. the client types say so (a non-null type lets every reader skip it);
 *   3. every PostgREST pair filter on receiver_id is inventoried from source:
 *      an interpolated `receiver_id.eq.${...}` is only allowed where the id is
 *      provably a live user (KNOWN_EQ, exact both ways); a conversation's
 *      other party goes through threadPairFilter, which uses `is.null`;
 *   4. no null other party is coalesced to "" outside the exact KNOWN list;
 *   5. the composer and the send path refuse a thread with nobody to receive;
 *   6. a thread addressed to an id from OUTSIDE the inbox (a deep link, or an
 *      open thread whose person deletes mid-conversation) asks the server
 *      whether that account was deleted and becomes the deleted-account
 *      thread (Q333/Q334), never a live composer to a missing id;
 *   7. that thread can be archived and restored like any other (owner,
 *      2026-09-26, Q335: thread_archives.other_user_id NULL, one per job), and
 *      still never pinned or muted.
 *
 * Proof of the DB behaviour: src/test/pglite/messagesReceiverSetNull.pglite.mjs.
 *
 * @mutate src/lib/deletedCounterparty.ts | and(sender_id.eq.${me},receiver_id.is.null),is_system.eq.true | and(sender_id.eq.${me},receiver_id.eq.${other}),is_system.eq.true
 * @mutate src/components/messages/chatView/ChatComposer.tsx | if (activeConvo.otherUserId === null) { | if (false) {
 * @mutate src/pages/messages/messagesData/sendHandlers.ts | if (receiverId === null) { | if (false) {
 * @mutate supabase/migrations/20260924013306_messages_receiver_set_null.sql | REFERENCES auth.users(id) ON DELETE SET NULL; | REFERENCES auth.users(id) ON DELETE CASCADE;
 * @mutate src/pages/messages/useMessagesData.ts | .or(threadPairFilter(uid, convo.otherUserId)) | .or(`and(sender_id.eq.${uid},receiver_id.eq.${convo.otherUserId})`)
 * @mutate src/pages/messages/messagesData/loadConversations.ts | otherUserId: counterpartyDeleted ? null : deepLinkUserId, | otherUserId: deepLinkUserId,
 * @mutate src/pages/messages/messagesData/sendHandlers.ts | (await fetchCounterpartyDeleted(optimistic.job_id, receiverId)) === true | false
 * @mutate supabase/migrations/20260926015040_thread_counterparty_deleted.sql | FROM PUBLIC, anon; | FROM PUBLIC;
 * @mutate supabase/migrations/20260926041106_thread_archives_deleted_party.sql | ALTER TABLE public.thread_archives ALTER COLUMN other_user_id DROP NOT NULL; | SELECT 1;
 * @mutate src/lib/archivedConversations.ts |       ? base.is("other_user_id", null) |       ? base.eq("other_user_id", otherUserId)
 * @mutate src/lib/archivedConversations.ts | return `${jobId}_${otherUserId === null ? DELETED_PARTY_KEY : otherUserId}`; | return `${jobId}_${otherUserId}`;
 * @mutate src/lib/archivedConversations.ts | if (other === DELETED_PARTY_KEY \|\| other === "null") return { jobId, otherUserId: null }; | if (other === DELETED_PARTY_KEY) return { jobId, otherUserId: null };
 * @mutate src/lib/archivedConversations.ts | return UUID_RE.test(other) ? { jobId, otherUserId: other } : null; | return { jobId, otherUserId: other };
 * @mutate src/lib/archivedConversations.ts | if (cannotExist(error)) { | if (false) {
 * @mutate src/pages/messages/useMessagesData.ts |       (c) => !!c.notSent \|\| !isArchived(resolvedUserId, c.jobId, c.otherUserId, c.lastAt), |       (c) => c.otherUserId === null \|\|!isArchived(resolvedUserId, c.jobId, c.otherUserId, c.lastAt),
 * @mutate src/components/messages/ConversationListBody.tsx |                       return selectMode \|\| isRecentlyDeletedView \|\| c.teamThread ? row : ( |                       return selectMode \|\| isRecentlyDeletedView \|\| c.teamThread \|\| c.otherUserId === null ? row : (
 * @mutate src/components/messages/ConversationListBody.tsx | onTogglePin={c.otherUserId === null ? undefined : () => handleTogglePin(c)} | onTogglePin={() => handleTogglePin(c)}
 * @mutate src/pages/messages/Messages.tsx | batchArchiveConfirm?.every((c) => c.otherUserId === null) | false
 * @mutate src/pages/messages/Messages.tsx | : batchArchiveConfirm?.some((c) => c.otherUserId === null) | : false
 */
import { describe, it, expect } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { threadPairFilter } from "@/lib/deletedCounterparty";
import { readdirSync } from "./helpers/trackedFiles";
import { en } from "@/lib/i18n/en";

const ROOT = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "test" || name === "__tests__" || name === "node_modules") continue;
      walk(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(relative(ROOT, p));
    }
  }
  return out;
}
const SOURCES = walk(join(ROOT, "src"));

// Every interpolated `receiver_id.eq.${...}` in app source, by file:expr.
// Each id here is provably a live user; anything else must use threadPairFilter.
// @two-way src/test/messagesReceiverNullable.test.ts:KNOWN_EQ lists a site that no longer exists
const KNOWN_EQ: Record<string, string> = {
  "src/lib/deletedCounterparty.ts:other": "the non-null branch of threadPairFilter itself",
  "src/lib/deletedCounterparty.ts:me": "the signed-in viewer",
  "src/pages/messages/messagesData/loadConversations.ts:uid": "the signed-in viewer's own inbox",
  "src/pages/user/useUserProfileData.ts:userId": "a profile page's subject, a live user",
  "src/pages/user/useUserProfileData.ts:currentUserId": "the signed-in viewer",
  "src/components/messages/useMessageTextMatches.ts:userId": "the signed-in viewer searching their own chats (MNO-18)",
};

// Every `otherUserId ?? ""` / `|| ""`: allowed only where the "" feeds a falsy
// early return, never a comparison.
// @two-way src/test/messagesReceiverNullable.test.ts:KNOWN_COALESCE lists a site that no longer exists
const KNOWN_COALESCE: Record<string, string> = {
  "src/lib/recipientGate.ts": "the effect returns on !otherUserId before any use",
  "src/pages/messages/Messages.tsx": "useChatPresence returns on a falsy otherUserId",
};

describe("messages.receiver_id may be a deleted account (Q262)", () => {
  it("the newest migration defining messages_receiver_id_fkey makes it ON DELETE SET NULL, and receiver_id stays nullable", () => {
    const dir = join(ROOT, "supabase", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    let fkRule: string | null = null;
    let nullable = false;
    let fkFiles = 0;
    for (const f of files) {
      const sql = blankSqlComments(readFileSync(join(dir, f), "utf8"));
      const fk = /messages_receiver_id_fkey\s+FOREIGN KEY\s*\(receiver_id\)\s*REFERENCES\s+auth\.users\s*\(id\)\s*ON DELETE\s+(SET NULL|CASCADE|RESTRICT|NO ACTION)/i.exec(sql);
      if (fk) {
        fkRule = fk[1].toUpperCase();
        fkFiles++;
      }
      if (/ALTER TABLE\s+(public\.)?messages\s+ALTER COLUMN\s+receiver_id\s+DROP NOT NULL/i.test(sql)) nullable = true;
      if (/ALTER TABLE\s+(public\.)?messages\s+ALTER COLUMN\s+receiver_id\s+SET NOT NULL/i.test(sql)) nullable = false;
    }
    expect(fkFiles).toBeGreaterThanOrEqual(1);
    expect(fkRule).toBe("SET NULL");
    expect(nullable).toBe(true);
  });

  it("the client types admit a null receiver and a null other party", () => {
    const gen = read("src/integrations/supabase/types.ts");
    const block = gen.slice(gen.indexOf("      messages: {"), gen.indexOf("Relationships", gen.indexOf("      messages: {")));
    expect(block.match(/receiver_id\??: string \| null/g)?.length).toBe(3);
    const t = read("src/components/messages/types.ts");
    expect(t).toMatch(/receiver_id: string \| null;/);
    expect(t).toMatch(/otherUserId: string \| null;/);
  });

  it("threadPairFilter asks for `receiver_id.is.null` when the other party is gone", () => {
    const f = threadPairFilter("me", null);
    expect(f).toContain("receiver_id.is.null");
    expect(f).not.toMatch(/\.eq\.(null|undefined|)(,|\))/);
    expect(threadPairFilter("me", "you")).toContain("receiver_id.eq.you");
  });

  it("every interpolated receiver_id.eq filter is inventoried (exact both ways)", () => {
    const found = new Set<string>();
    for (const rel of SOURCES) {
      const src = blankComments(read(rel));
      for (const m of src.matchAll(/receiver_id\.eq\.\$\{([^}]+)\}/g)) found.add(`${rel}:${m[1].trim()}`);
    }
    // Floor: the inventory must actually find the sites it exists to police.
    expect(found.size).toBeGreaterThanOrEqual(5);
    const unknown = [...found].filter((k) => !(k in KNOWN_EQ));
    expect(unknown, "a receiver_id.eq pair filter on an id that may be a deleted account: use threadPairFilter").toEqual([]);
    const stale = Object.keys(KNOWN_EQ).filter((k) => !found.has(k));
    expect(stale, "KNOWN_EQ lists a site that no longer exists: remove it").toEqual([]);
  });

  it("the Messages thread loads through threadPairFilter (open, refresh, load older)", () => {
    const src = blankComments(read("src/pages/messages/useMessagesData.ts"));
    // One job-thread filter, in threadRows (2026-10-09: the one place that
    // tells a job thread from a team thread), and the three loads call it.
    expect(src.match(/\.or\(threadPairFilter\(/g)?.length).toBe(1);
    expect(src).toMatch(/function threadRows\([\s\S]*?\.or\(threadPairFilter\(uid, convo\.otherUserId\)\)/);
    expect(src.match(/threadRows\((?:resolvedUserId|userId), (?:convo|activeConvo)\)/g)?.length).toBe(3);
  });

  it("no other party is coalesced to \"\" outside KNOWN_COALESCE (exact both ways)", () => {
    const found = new Set<string>();
    for (const rel of SOURCES) {
      const src = blankComments(read(rel));
      if (/otherUserId\s*(\?\?|\|\|)\s*""/.test(src)) found.add(rel);
    }
    expect(found.size).toBeGreaterThanOrEqual(1);
    expect([...found].filter((k) => !(k in KNOWN_COALESCE))).toEqual([]);
    expect(Object.keys(KNOWN_COALESCE).filter((k) => !found.has(k)), "KNOWN_COALESCE lists a site that no longer exists: remove it").toEqual([]);
  });

  it("a thread with nobody to receive is read-only: the composer shows the notice and the send path refuses", () => {
    const composer = blankComments(read("src/components/messages/chatView/ChatComposer.tsx"));
    expect(composer).toMatch(/if \(activeConvo\.otherUserId === null\) \{[\s\S]{0,1200}deletedAccountNotice\(\)/);
    const send = blankComments(read("src/pages/messages/messagesData/sendHandlers.ts"));
    expect(send).toMatch(/if \(receiverId === null\) \{[\s\S]{0,400}sendStatus: "refused"[\s\S]{0,200}return;/);
    expect(send).toMatch(/if \(activeConvo\.otherUserId === null\) return false;/);
  });
});

describe("a thread addressed to a deleted account becomes the deleted-account thread (Q333/Q334)", () => {
  it("the newest get_thread_counterparty_deleted is defined, reads auth.users, and is revoked from PUBLIC and anon", () => {
    const dir = join(ROOT, "supabase", "migrations");
    const defs = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => blankSqlComments(readFileSync(join(dir, f), "utf8")))
      .filter((sql) => /FUNCTION\s+public\.get_thread_counterparty_deleted\s*\(/i.test(sql));
    expect(defs.length).toBeGreaterThanOrEqual(1);
    const newest = defs[defs.length - 1];
    expect(newest).toMatch(/NOT EXISTS\s*\(\s*SELECT 1 FROM auth\.users/i);
    expect(newest).toMatch(/REVOKE ALL ON FUNCTION public\.get_thread_counterparty_deleted\(uuid, uuid\) FROM PUBLIC, anon;/);
  });

  it("the deep-link fallback routes a missing profile to the deleted-account thread (Q333)", () => {
    const src = blankComments(read("src/pages/messages/messagesData/loadConversations.ts"));
    const body = src.slice(src.indexOf("export async function buildDeepLinkPlaceholder"));
    expect(body).toMatch(/!profileFound && \(await fetchCounterpartyDeleted\(deepLinkJobId, deepLinkUserId\)\) === true/);
    expect(body).toMatch(/otherUserId: counterpartyDeleted \? null : deepLinkUserId,/);
    const hook = blankComments(read("src/pages/messages/useMessagesData.ts"));
    expect(hook).toMatch(/placeholder\.otherUserId === null[\s\S]{0,300}c\.otherUserId === null/);
  });

  it("a refused send asks the server and flips the open thread to otherUserId null (Q334)", () => {
    const send = blankComments(read("src/pages/messages/messagesData/sendHandlers.ts"));
    expect(send).toMatch(/\(await fetchCounterpartyDeleted\(optimistic\.job_id, receiverId\)\) === true[\s\S]{0,600}flipToDeletedAccountThread\(prev, optimistic\.job_id, receiverId\)[\s\S]{0,600}sendStatus: "refused"/);
    // The flip is the one shared function (Q510 reuses it), which does the nulling.
    const flip = blankComments(read("src/lib/deletedCounterparty.ts"));
    expect(flip).toMatch(/export function flipToDeletedAccountThread[\s\S]{0,900}otherUserId: null,/);
  });
});

describe("a deleted-account thread can be archived, never pinned (Q335, owner 2026-09-26)", () => {
  const migrations = () => {
    const dir = join(ROOT, "supabase", "migrations");
    return readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => blankSqlComments(readFileSync(join(dir, f), "utf8")));
  };

  it("thread_archives.other_user_id ends nullable, under a NULLS NOT DISTINCT key, and no later migration re-tightens it", () => {
    let nullable = false;
    let key = false;
    for (const sql of migrations()) {
      if (/ALTER TABLE public\.thread_archives ALTER COLUMN other_user_id DROP NOT NULL/i.test(sql)) nullable = true;
      if (/ALTER TABLE (public\.)?thread_archives ALTER COLUMN other_user_id SET NOT NULL/i.test(sql)) nullable = false;
      if (/UNIQUE NULLS NOT DISTINCT \(user_id, job_id, other_user_id\)/i.test(sql)) key = true;
    }
    expect(nullable).toBe(true);
    expect(key).toBe(true);
  });

  it("the archive store keys the null party with a token no uuid can equal, and restores it with IS NULL", () => {
    const src = blankComments(read("src/lib/archivedConversations.ts"));
    expect(src).toMatch(/otherUserId === null \? DELETED_PARTY_KEY : otherUserId/);
    expect(src).toMatch(/if \(other === DELETED_PARTY_KEY \|\| other === "null"\) return \{ jobId, otherUserId: null \};/);
    expect(src).toMatch(/\? base\.is\("other_user_id", null\)/);
    // Every exported archive entry point takes a null other party.
    const sigs = [...src.matchAll(/export function (archiveConversation|unarchiveConversation|isArchived)\(([^)]*)\)/g)];
    expect(sigs.length).toBe(3);
    for (const [, name, params] of sigs) expect(params, name).toMatch(/otherUserId: string \| null/);
  });

  it("neither hide dialog promises a deleted account will message again (Q335)", () => {
    const page = blankComments(read("src/pages/messages/Messages.tsx"));
    // Every place the page says a thread "comes back" on a new message must
    // sit under a branch that has already ruled out a deleted account.
    // F260q: the words live in the dictionary (enMessages.ts); the page picks the key. The keys that promise a thread
    // comes back on a new message, in English and Spanish, and the keys that must not.
    const PROMISE = /send(?:s)? you a new message|le envía un mensaje nuevo/;
    const promiseKeys = (["msg.hideBody", "msg.batchMixed", "msg.batchBody"] as const);
    for (const k of promiseKeys) expect(en[k], k).toMatch(PROMISE);
    for (const k of ["msg.hideDeletedBody", "msg.batchDeleted"] as const) {
      expect(en[k], k).not.toMatch(PROMISE);
      expect(en[k], k).toMatch(/Archived/);
    }
    const promises = [...page.matchAll(/t\("msg\.(?:hideBody|batchMixed|batchBody)"/g)].map((m) => m.index!);
    expect(promises.length).toBeGreaterThan(1);
    for (const at of promises) {
      const before = page.slice(Math.max(0, at - 700), at);
      expect(before, `a "new message" promise at offset ${at} is not behind an otherUserId === null branch`).toMatch(/otherUserId === null\)?\s*\?/);
    }
    expect(page).toMatch(/batchArchiveConfirm\?\.every\(\(c\) => c\.otherUserId === null\)\s*\?\s*t\("msg\.batchDeleted"\)/);
    // A mixed selection names both outcomes, never only the "new message" one.
    expect(page).toMatch(/:\s*batchArchiveConfirm\?\.some\(\(c\) => c\.otherUserId === null\)\s*\?\s*t\("msg\.batchMixed"\)/);
    expect(en["msg.batchMixed"]).toMatch(/deleted account stays in Archived/);
  });

  it("no archive path skips a deleted-account thread", () => {
    const hook = blankComments(read("src/pages/messages/useMessagesData.ts"));
    expect(hook).toMatch(/\(c\) => !!c\.notSent \|\| !isArchived\(resolvedUserId, c\.jobId, c\.otherUserId, c\.lastAt\)/);
    const page = blankComments(read("src/pages/messages/Messages.tsx"));
    const archiveFn = page.slice(page.indexOf("const archiveConversationLocal"), page.indexOf("const confirmBatchArchive"));
    const batchFn = page.slice(page.indexOf("const confirmBatchArchive"), page.indexOf("useThreadMuteActions({"));
    expect(archiveFn.length).toBeGreaterThan(50);
    expect(batchFn.length).toBeGreaterThan(50);
    expect(archiveFn).not.toMatch(/otherUserId === null/);
    expect(batchFn).not.toMatch(/otherUserId === null/);
    const list = blankComments(read("src/components/messages/ConversationList.tsx") + "\n" + read("src/components/messages/useConversationListState.ts") + "\n" + read("src/components/messages/ConversationListBody.tsx"));
    const toggle = list.slice(list.indexOf("const toggleSelect"), list.indexOf("const handleBatchDelete"));
    expect(toggle.length).toBeGreaterThan(50);
    expect(toggle).not.toMatch(/otherUserId === null/);
    // A team thread (no job to key an archive on) is the only other bare row.
    expect(list).toMatch(/return selectMode \|\| isRecentlyDeletedView \|\| c\.teamThread \? row : \(/);
    expect(list).toMatch(/\.filter\(\(c\) => isConvoArchived\(userId, c\.jobId, c\.otherUserId, c\.lastAt\)/);
  });

  it("behaviour: an archived deleted-account thread reads as archived, and resurfaces never on its own", async () => {
    const { safeStorage } = await import("@/lib/safeStorage");
    const { isArchived } = await import("@/lib/archivedConversations");
    const uid = "q335-viewer";
    // The mirror shape loadArchives writes: conversationKey -> archived_at.
    safeStorage.setItem(
      `helpr_archived_conversations_${uid}`,
      JSON.stringify({ "job-9_deleted-account": "2026-09-26T00:00:00.000Z" }),
    );
    expect(isArchived(uid, "job-9", null, "2026-09-25T00:00:00.000Z")).toBe(true);
    // Not confused with a live person on the same job.
    expect(isArchived(uid, "job-9", "someone-live", "2026-09-25T00:00:00.000Z")).toBe(false);
    // Nor with the deleted-account thread of another job.
    expect(isArchived(uid, "job-8", null, "2026-09-25T00:00:00.000Z")).toBe(false);
  });

  it("the merge-up never re-pushes a key the server cannot take (lh-authz-rls review D1/D2)", async () => {
    const { parseConversationKey } = await import("@/lib/archivedConversations");
    const J = "11111111-1111-4111-8111-111111111111";
    const X = "22222222-2222-4222-8222-222222222222";
    expect(parseConversationKey(`${J}_${X}`)).toEqual({ jobId: J, otherUserId: X });
    expect(parseConversationKey(`${J}_deleted-account`)).toEqual({ jobId: J, otherUserId: null });
    // A pre-Q335 build wrote `${job}_null` for a server NULL row.
    expect(parseConversationKey(`${J}_null`)).toEqual({ jobId: J, otherUserId: null });
    // Anything else can never be a row: dropped, not retried on every load.
    expect(parseConversationKey(`${J}_undefined`)).toBeNull();
    expect(parseConversationKey(`job-1_${X}`)).toBeNull();
    expect(parseConversationKey("garbage")).toBeNull();
    // A batch that fails is retried row by row, and rows whose person or job
    // is gone (23503) or whose id is malformed (22P02) leave the mirror.
    const src = blankComments(read("src/lib/archivedConversations.ts"));
    // isGoneReference (src/lib/goneReference.ts) is exactly 23503.
    expect(src).toMatch(/const cannotExist = \(e: \{ code\?: string \}\) => isGoneReference\(e\) \|\| code\(e\) === "22P02";/);
    expect(src).toMatch(/if \(cannotExist\(error\)\) \{\s*localOnly\.delete\(k\);/);
  });

  it("pin stays off for it: the swipe row gets no pin action", () => {
    const list = blankComments(read("src/components/messages/ConversationList.tsx") + "\n" + read("src/components/messages/useConversationListState.ts") + "\n" + read("src/components/messages/ConversationListBody.tsx"));
    expect(list).toMatch(/onTogglePin=\{c\.otherUserId === null \? undefined : \(\) => handleTogglePin\(c\)\}/);
    // Q1299: the gesture moved into the lazily loaded ConversationSwipeLayer.
    const row = blankComments(read("src/components/messages/ConversationSwipeLayer.tsx"));
    expect(row).toMatch(/offset > SWIPE_THRESHOLD && onTogglePin/);
    expect(row).toMatch(/right: onTogglePin \? 180 : 0/);
  });
});

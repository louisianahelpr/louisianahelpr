/**
 * MNO-18 (messages audit 12-27): searching the inbox for a word from an older message found nothing.
 *
 * @mutate src/components/messages/useConversationListState.ts | \|\| textMatches.has(textMatchKey(c)); | ;
 * @mutate src/components/messages/useMessageTextMatches.ts |     if (!isClearedMessage(userId, m.job_id, other, m.created_at)) keys.add( |     keys.add(
 * @mutate src/components/messages/useMessageTextMatches.ts |   const ask = !!userId && words.length >= MIN_LETTERS; |   const ask = !!userId;
 * @mutate src/components/messages/useMessageTextMatches.ts | words.replace(/[\\%_]/g, (ch) => `\\${ch}`) | words
 */
import { readFileSync } from "node:fs";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const db = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], patterns: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "or", "order", "limit"]) c[m] = () => c;
  c.ilike = (_col: string, pattern: string) => { db.patterns.push(pattern); return c; };
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: db.rows, error: null }).then(ok);
  return { supabase: { from: () => c } };
});
vi.mock("@/lib/clearedConversations", () => ({ isClearedMessage: (_me: string, job: string) => job === "job-cleared" }));

import { textMatchKey, useMessageTextMatches } from "./useMessageTextMatches";

const row = (job: string | null, from: string, to: string, over: Record<string, unknown> = {}) => ({ job_id: job, team_thread_user_id: null, sender_id: from, receiver_id: to, created_at: "2026-12-01T10:00:00Z", ...over });
const search = (words: string) => renderHook(() => useMessageTextMatches("me", words));

beforeEach(() => { db.rows = []; db.patterns = []; });

describe("a word from any message finds its chat (MNO-18)", () => {
  it("names each chat once, whoever wrote it, the support chat too, and never one the member deleted", async () => {
    db.rows = [row("job-1", "hallie", "me"), row("job-1", "me", "hallie"), row("job-2", "me", "bo"), row(null, "staff", "me", { team_thread_user_id: "me" }), row("job-cleared", "cy", "me")];
    const { result } = search("termite");
    await waitFor(() => expect(result.current.matches.size).toBeGreaterThan(0));
    expect([...result.current.matches].sort()).toEqual(["job-1_hallie", "job-2_bo", "team:me"]);
    expect(textMatchKey({ jobId: "team:me", otherUserId: "staff", teamThread: {} })).toBe("team:me");
    expect(result.current.looking).toBe(false);
  });

  it("asks nothing until a real word is typed, and takes % and _ as plain characters", async () => {
    const short = search("ok");
    expect(short.result.current.looking).toBe(false);
    search("50%_off");
    await waitFor(() => expect(db.patterns).toEqual(["%50\\%\\_off%"]));
  });

  it("the inbox's search uses it", () => {
    const src = blankComments(readFileSync("src/components/messages/useConversationListState.ts", "utf8"));
    expect(src).toContain("|| textMatches.has(textMatchKey(c));");
    expect(src).toContain("filteredConversations.length === 0 && !lookingForText;");
  });
});

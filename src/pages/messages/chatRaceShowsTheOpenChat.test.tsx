/**
 * MNO-04 (messages audit 12-27): click a slow chat, then another one before the first has loaded, and the first
 * person's messages showed under the second person's name (and the first chat was marked read, though nobody saw it).
 * An answer that arrives late is dropped when its chat is no longer the open one.
 *
 * @mutate src/pages/messages/useMessagesData.ts |     if (!stillOpen()) return; |     void stillOpen;
 * @mutate src/pages/messages/useMessagesData.ts |     if (!isSameThread(activeConvoRef.current, activeConvo)) return; // another chat is open now (MNO-04) |     // nothing
 * @mutate src/pages/messages/useMessagesRealtime.ts |           if (active && msg.job_id === active.jobId && (msg.receiver_id === active.otherUserId \|\| isTeamThreadKey(msg.job_id))) { |           if (active && msg.job_id === active.jobId) {
 */
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation, Message } from "@/components/messages/types";

const fetchConversationsMock = vi.hoisted(() => vi.fn());
vi.mock("./messagesData/loadConversations", () => ({ fetchConversations: () => fetchConversationsMock(), buildDeepLinkPlaceholder: vi.fn(), buildTeamThreadPlaceholder: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

// Every message read waits until the test answers it. `calls` holds what each request asked for.
type Call = { table: string; job?: string; verb: string; answer: (rows: unknown[]) => void };
const db = vi.hoisted(() => ({ calls: [] as Call[], own: null as null | ((p: unknown) => void) }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const call: Call = { table, verb: "select", answer: () => {} };
    const done = new Promise((resolve) => { call.answer = (rows) => resolve({ data: rows, error: null }); });
    db.calls.push(call);
    const c: Record<string, unknown> = {};
    for (const m of ["select", "or", "order", "limit", "lt", "lte", "gt", "like", "in", "is"]) c[m] = () => c;
    c.eq = (col: string, v: string) => { if (col === "job_id" || col === "id") call.job = v; return c; };
    c.update = () => { call.verb = "update"; return c; };
    c.maybeSingle = () => Promise.resolve({ data: null, error: null });
    c.then = (res: (v: unknown) => unknown) => (table === "messages" ? done : Promise.resolve({ data: [], error: null })).then(res);
    return c;
  };
  const channel = { on: (_e: string, cfg: { event: string }, fn: (p: unknown) => void) => { if (cfg.event === "INSERT") db.own = fn; return channel; } };
  return { supabase: { from, rpc: () => Promise.resolve({ data: [], error: null }), channel: () => channel } };
});
vi.mock("@/lib/realtimeRecovery", () => ({ subscribeWithRecovery: (make: (n: string) => unknown) => { make("x"); return { close: vi.fn() }; } }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));

import { useMessagesData } from "./useMessagesData";
import { useMessagesRealtime } from "./useMessagesRealtime";
import { isUnsent, keepUnsent } from "./messagesData/unsent";

const convo = (jobId: string, otherUserId: string): Conversation => ({
  jobId, otherUserId, otherUserName: otherUserId, jobTitle: jobId, lastMessage: "hi", lastAt: "2026-12-27T10:00:00.000Z", unread: 1,
});
const SLOW = convo("job-slow", "marie");
const FAST = convo("job-fast", "cy");
const row = (job: string, from: string, id = `${job}-m`) => ({ id, job_id: job, sender_id: from, receiver_id: "me", content: `from ${from}`, created_at: "2026-12-27T09:00:00.000Z", read: false, is_system: false });
const reads = (job: string) => db.calls.filter((c) => c.table === "messages" && c.verb === "select" && c.job === job);
const marks = () => db.calls.filter((c) => c.table === "messages" && c.verb === "update");

function page() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const activeConvoRef = { current: null as Conversation | null };
  return renderHook(() => useMessagesData({
    userId: "me", cachedUser: { id: "me" }, deepLinkJobId: null, deepLinkUserId: null, navigate: vi.fn(), scrollToBottom: vi.fn(),
    activeConvoRef, chatContainerRef: { current: null },
  }), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}

beforeEach(() => { db.calls.length = 0; fetchConversationsMock.mockResolvedValue([SLOW, FAST]); });

describe("a slow chat's answer never lands in the chat opened after it (MNO-04)", () => {
  it("shows the second person's messages, and leaves the first chat unread", async () => {
    const { result } = page();
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { void result.current.openConvo(SLOW); });
    act(() => { void result.current.openConvo(FAST); });
    await act(async () => { reads("job-fast")[0].answer([row("job-fast", "cy")]); });
    expect(result.current.messages.map((m) => m.content)).toEqual(["from cy"]);
    const markedSoFar = marks().length;
    await act(async () => { reads("job-slow")[0].answer([row("job-slow", "marie")]); });
    expect(result.current.activeConvo?.otherUserId).toBe("cy");
    expect(result.current.messages.map((m) => m.content)).toEqual(["from cy"]);
    expect(marks()).toHaveLength(markedSoFar);
  });

  it("while the second is still loading, the first's late answer does not end its loading", async () => {
    const { result } = page();
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { void result.current.openConvo(SLOW); });
    act(() => { void result.current.openConvo(FAST); });
    await act(async () => { reads("job-slow")[0].answer([row("job-slow", "marie")]); });
    expect(result.current.messages).toEqual([]);
    expect(result.current.chatLoading).toBe(true);
  });

  it("leaving the page before it loads marks nothing read", async () => {
    const { result, unmount } = page();
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { void result.current.openConvo(SLOW); });
    unmount();
    await act(async () => { reads("job-slow")[0].answer([row("job-slow", "marie")]); });
    expect(marks()).toEqual([]);
  });

  it("a refresh that comes back after the switch is dropped too", async () => {
    const { result } = page();
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { void result.current.openConvo(SLOW); });
    await act(async () => { reads("job-slow")[0].answer([row("job-slow", "marie")]); });
    act(() => { void result.current.refreshActiveThread(); });
    act(() => { void result.current.openConvo(FAST); });
    await act(async () => { reads("job-fast")[0].answer([row("job-fast", "cy")]); });
    await act(async () => { reads("job-slow")[1].answer([row("job-slow", "marie", "newer")]); });
    expect(result.current.messages.map((m) => m.content)).toEqual(["from cy"]);
  });

  it("a message I send from another tab shows only in its own person's chat, on the same job too", () => {
    const setMessages = vi.fn();
    renderHook(() => useMessagesRealtime({
      userId: "me", activeConvoRef: { current: convo("job-1", "marie") }, setMessages, scrollToBottom: vi.fn(),
      patchConversationForMessage: vi.fn(), onJobStatusAnnouncement: vi.fn(), onOwnMessageOrphaned: vi.fn(), onRecovered: vi.fn(),
    }));
    const mine = (to: string) => ({ new: { id: `to-${to}`, job_id: "job-1", sender_id: "me", receiver_id: to, content: "ok", is_system: false } as Partial<Message> });
    db.own?.(mine("bo"));
    expect(setMessages).not.toHaveBeenCalled();
    db.own?.(mine("marie"));
    expect(setMessages).toHaveBeenCalledTimes(1);
  });

  // @mutate src/pages/messages/useMessagesRealtime.ts |           if (msg.client_id && isUnsent(userId, msg.client_id)) dropUnsent(userId, msg.client_id, msg); |           void dropUnsent;
  it("F6: my own message arriving live no longer waits as unsent, with any chat open", () => {
    localStorage.clear();
    renderHook(() => useMessagesRealtime({
      userId: "me", activeConvoRef: { current: null }, setMessages: vi.fn(), scrollToBottom: vi.fn(),
      patchConversationForMessage: vi.fn(), onJobStatusAnnouncement: vi.fn(), onOwnMessageOrphaned: vi.fn(), onRecovered: vi.fn(),
    }));
    keepUnsent({ id: "optimistic-c1", clientId: "c1", job_id: "job-1", sender_id: "me", receiver_id: "marie", content: "ok", created_at: new Date().toISOString(), sendStatus: "sending" } as Message, convo("job-1", "marie"));
    expect(isUnsent("me", "c1")).toBe(true);
    db.own?.({ new: { id: "srv-1", job_id: "job-1", sender_id: "me", receiver_id: "marie", content: "ok", client_id: "c1", is_system: false } });
    expect(isUnsent("me", "c1")).toBe(false);
  });
});

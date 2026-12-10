/*
 * Fix queue 1203, packet Q4-60, JOB-423 review note. sweep_backout_notice_reminders now INSERTs each 2-hour repeat
 * (so push, SMS and email still go out) and deletes the earlier identical bell rows (migration 20261209212000). The
 * bell's live binding hears INSERTs only, so it kept showing the deleted rows, and counting them, until some later
 * refetch. A repeat of a notice the bell already holds now re-reads the server's rows and count.
 */
// @mutate src/components/notificationPanel/notificationFeed.ts |         repeatOfEarlier = prev.some((x) => sameNotice(x, n));\n |
// @mutate src/components/notificationPanel/notificationFeed.ts |   a.id !== b.id && a.type === b.type && a.title === b.title && a.message === b.message && a.link === b.link; |   a.id !== b.id && a.type === b.type;
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const w = vi.hoisted(() => ({ lists: 0, onInsert: null as null | ((p: { new: Record<string, unknown> }) => void) }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "neq", "or", "order"]) q[k] = () => q;
    q.limit = async () => {
      w.lists += 1;
      return { data: [], error: null, count: 1 };
    };
    q.then = undefined;
    return q;
  };
  return { supabase: { from: () => chain() } };
});
vi.mock("@/lib/userRealtimeBus", () => ({
  subscribeUserRealtime: (_u: string, topic: string, cb: (p: { new: Record<string, unknown> }) => void) => {
    if (topic === "notifications:insert") w.onInsert = cb;
    return () => { w.onInsert = null; };
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { useNotificationFeed, __resetNotificationFeedLoad } from "./notificationFeed";

const U = "33333333-3333-3333-3333-333333333333";
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id, user_id: U, type: "warning", title: "Job cancelled", message: 'Sam cancelled "Mow the lawn". Don\'t go.',
  link: "/jobs?job=j1", read: false, created_at: new Date().toISOString(), ...over,
});
async function insert(r: Record<string, unknown>) {
  await act(async () => {
    w.onInsert?.({ new: r });
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => { w.lists = 0; w.onInsert = null; __resetNotificationFeedLoad(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe("JOB-423: a repeat back-out reminder does not leave the deleted rows in the bell", () => {
  it("JOB-423: the second identical notice re-reads the server's rows and count; a different one does not", async () => {
    const hook = renderHook(() => useNotificationFeed(U));
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    // Floor: the page-load read ran and the live binding is up.
    expect(w.lists).toBe(1);
    expect(w.onInsert).toBeTypeOf("function");
    await insert(row("n1"));
    expect(w.lists).toBe(1);
    await insert(row("n2", { title: "New applicant", message: "Ana applied", link: "/posts?job=j2" }));
    expect(w.lists).toBe(1);
    await insert(row("n3"));
    expect(w.lists).toBe(2);
    // The same row delivered twice is not a repeat.
    await insert(row("n3"));
    expect(w.lists).toBe(2);
    hook.unmount();
  });
});

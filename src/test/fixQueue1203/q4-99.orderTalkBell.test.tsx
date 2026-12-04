/**
 * Fix queue 1203, packets Q4-19 + Q4-99, DEC-464 review: once unread Declutter order chats joined the Messages badge,
 * the order chat's own notice ('declutter_sales', "New message about your order", link ...&order_talk=<id>) still
 * counted on the bell, so one seller message showed as 2 on the Inbox icon and the app badge (the JOB-544 double count
 * again). The bell's reads keep order chat notices out with a NULL-safe link filter, and a live one only chimes.
 *
 * The supabase mock applies the filters the feed actually sends (.eq / .neq / .or) to a fixture table, so a read that
 * drops the filter returns the order chat notice and its count.
 *
 * @mutate src/components/notificationPanel/notificationFeed.ts |     .neq("type", BELL_SKIPS_TYPE)\n    .or(BELL_LINK_FILTER)\n    .eq("read", false) |     .neq("type", BELL_SKIPS_TYPE)\n    .eq("read", false)
 * @mutate src/components/notificationPanel/notificationFeed.ts |   n.type === BELL_SKIPS_TYPE || (typeof n.link === "string" && n.link.includes(BELL_SKIPS_LINK)); |   n.type === BELL_SKIPS_TYPE;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { User } from "@supabase/supabase-js";

type Row = { id: string; user_id: string; type: string; title: string; message: string; read: boolean; created_at: string; link: string | null };
const db = vi.hoisted(() => ({ rows: [] as Row[], badge: [] as number[], handlers: new Map<string, (p: { new: unknown }) => void>() }));

/* One PostgREST `or` group of `col.op.value` terms, as the feed sends it. Only the operators the feed uses. */
const orMatches = (row: Row, expr: string) =>
  expr.split(",").some((term) => {
    const [col, ...rest] = term.split(".");
    const v = row[col as keyof Row];
    const op = rest.join(".");
    if (op === "is.null") return v === null;
    const m = /^not\.ilike\.(.*)$/.exec(op);
    if (m) {
      const re = new RegExp(`^${m[1].replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/_/g, ".")}$`, "i");
      return v !== null && !re.test(String(v));
    }
    throw new Error(`unhandled or term ${term}`);
  });

vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    const tests: ((r: Row) => boolean)[] = [];
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.order = () => q;
    q.eq = (c: keyof Row, v: unknown) => { tests.push((r) => r[c] === v); return q; };
    q.neq = (c: keyof Row, v: unknown) => { tests.push((r) => r[c] !== v); return q; };
    q.or = (expr: string) => { tests.push((r) => orMatches(r, expr)); return q; };
    q.limit = async (n: number) => {
      const hit = db.rows.filter((r) => tests.every((t) => t(r)));
      return { data: hit.slice(0, n), error: null, count: hit.length };
    };
    q.then = undefined;
    return q;
  };
  return { supabase: { from: () => chain(), rpc: async () => ({ data: [], error: null }) } };
});
vi.mock("@/lib/userRealtimeBus", () => ({
  subscribeUserRealtime: (_u: string, key: string, h: (p: { new: unknown }) => void) => {
    db.handlers.set(key, h);
    return () => { db.handlers.delete(key); };
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: () => new Promise(() => {}) }));
vi.mock("@/lib/appBadge", () => ({ setAppIconBadge: (n: number) => { db.badge.push(n); return Promise.resolve(); } }));
vi.mock("@/components/mobileNav/mobileNavHelpers", () => ({ readCachedUnread: () => 0, writeCachedUnread: () => {} }));
vi.mock("@/hooks/usePageReadsSettled", async (io) => ({
  ...(await io<typeof import("@/hooks/usePageReadsSettled")>()),
  useChromeReadsMayStart: () => true,
}));

import { __resetNotificationFeedLoad, bellSkips, loadNotificationFeed } from "@/components/notificationPanel/notificationFeed";
import { __resetNotificationStore, getNotificationSnapshot } from "@/components/notificationPanel/notificationStore";
import { stores } from "@/components/mobileNav/navUnreadStore";
import { useNavUnreadCount } from "@/components/mobileNav/useNavUnreadCount";
import { useInboxCounts } from "@/components/inbox/useInboxCounts";

const U = "22222222-2222-2222-2222-222222222222";
const notice = (id: string, type: string, link: string | null, title = "t"): Row => ({
  id, user_id: U, type, title, message: "m", read: false, created_at: new Date().toISOString(), link,
});

beforeEach(() => {
  db.rows = [];
  db.badge = [];
  db.handlers.clear();
  __resetNotificationFeedLoad();
  __resetNotificationStore();
});
afterEach(() => { cleanup(); stores.clear(); });

describe("DEC-464 review: an unread order chat counts once, in Messages, never again on the bell", () => {
  it("DEC-464: one unread order chat with its 'New message about your order' notice makes the Inbox total and the app badge 1, not 2", async () => {
    db.rows = [notice("n1", "declutter_sales", "/declutter?tab=buying&order_talk=o1", "New message about your order")];
    const { result } = renderHook(() => {
      const nav = useNavUnreadCount({ id: U } as User);
      const inbox = useInboxCounts(U);
      return { nav, inbox };
    });
    await waitFor(() => expect(stores.get(U)).toBeTruthy());
    act(() => stores.get(U)!.setOrderTalks?.(1));
    await act(async () => { await loadNotificationFeed(U); });
    await waitFor(() => expect(getNotificationSnapshot().unreadTotal).toBe(0));
    expect(result.current.inbox.messages).toBe(1);
    expect(result.current.inbox.notifications).toBe(0);
    expect(result.current.inbox.total).toBe(1);
    await waitFor(() => expect(db.badge.at(-1)).toBe(1));

    // The 15-minute 'Unread message' reminder carries the same link: still 1.
    db.rows.push(notice("n2", "declutter_sales", "/declutter?tab=buying&order_talk=o1", "Unread message"));
    await act(async () => { await loadNotificationFeed(U); });
    expect(result.current.inbox.total).toBe(1);
  });

  it("DEC-464: the link filter is NULL-safe and leaves other Declutter notices on the bell", async () => {
    db.rows = [
      notice("a", "declutter_sales", "/declutter?tab=selling"),
      notice("b", "job_updates", null),
      notice("c", "declutter_sales", "/declutter?tab=selling&order_talk=o9"),
    ];
    await loadNotificationFeed(U);
    const snap = getNotificationSnapshot();
    expect(snap.notifications.map((n) => n.id).sort()).toEqual(["a", "b"]);
    expect(snap.unreadTotal).toBe(2);
  });

  it("DEC-464: a live order chat notice still chimes but adds nothing to the bell's list or count", async () => {
    const { onNotificationArrival } = await import("@/components/notificationPanel/notificationFeed");
    const heard: string[] = [];
    const off = onNotificationArrival((n) => heard.push(n.id));
    renderHook(() => useNavUnreadCount({ id: U } as User));
    await act(async () => { await loadNotificationFeed(U); });
    const live = db.handlers.get("notifications:insert");
    expect(live).toBeTypeOf("function");
    const before = getNotificationSnapshot().unreadTotal;
    act(() => live!({ new: notice("l1", "declutter_sales", "/declutter?tab=selling&order_talk=o2") }));
    expect(heard).toContain("l1");
    expect(getNotificationSnapshot().notifications.some((n) => n.id === "l1")).toBe(false);
    expect(getNotificationSnapshot().unreadTotal).toBe(before);
    act(() => live!({ new: notice("l2", "declutter_sales", null) }));
    expect(getNotificationSnapshot().notifications.some((n) => n.id === "l2")).toBe(true);
    off();
  });

  it("DEC-464: bellSkips covers chat notices and order chat notices only", () => {
    expect(bellSkips({ type: "message", link: null })).toBe(true);
    expect(bellSkips({ type: "declutter_sales", link: "/declutter?tab=buying&order_talk=x" })).toBe(true);
    expect(bellSkips({ type: "declutter_sales", link: null })).toBe(false);
    expect(bellSkips({ type: "declutter_sales", link: "/declutter?tab=selling" })).toBe(false);
  });
});

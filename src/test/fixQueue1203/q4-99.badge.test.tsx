/**
 * Fix queue 1203, packet Q4-99, DEC-464: the Messages badge left out unread Declutter order chats, so the dock showed
 * no badge while Messages › Unread said 1. The shared store now adds them (setOrderTalks) beside unread threads and
 * shop chats; both navs read them once per page (useOrderTalksInBadge); Messages' own order chat read tells the badge.
 *
 * @mutate src/components/mobileNav/useNavUnreadCount.ts |     store.count = store.messages + shop + orderTalks; |     store.count = store.messages + shop;
 * @mutate src/components/mobileNav/useOrderTalksInBadge.ts |       s.setOrderTalks?.(shown); |       void shown;
 * @mutate src/components/mobileNav/useOrderTalksInBadge.ts |       if (typeof note.link === "string" && note.link.includes("order_talk=")) nudge(userId); |       void note;
 * @mutate src/components/mobileNav/useOrderTalksInBadge.ts |     const onRead = () => nudge(userId); |     const onRead = () => {};
 * @mutate src/lib/declutter/talkRead.ts |   if (!error && kind === "order" && typeof window !== "undefined") window.dispatchEvent( |   if (false) window.dispatchEvent(
 * @mutate src/pages/messages/useMessageSections.tsx |     if (typeof freshOrderUnread === "number") window.dispatchEvent( |     if (false) window.dispatchEvent(
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { blankComments } from "../helpers/blankNonCode";

const rpc = vi.hoisted(() => ({ calls: 0, rows: [{ unread: true }, { unread: false }, { unread: true }] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string) => {
      if (name === "declutter_my_order_talks") rpc.calls++;
      return { data: rpc.rows, error: null };
    },
  },
}));
// The feed's arrival listeners, captured so a test can play a live notice through them (the realtime INSERT path).
const arrivals = vi.hoisted(() => new Set<(n: { id: string; type: string; link: string | null; read: boolean }) => void>());
vi.mock("@/components/notificationPanel/notificationFeed", async (io) => ({
  ...(await io<typeof import("@/components/notificationPanel/notificationFeed")>()),
  onNotificationArrival: (l: (n: { id: string; type: string; link: string | null; read: boolean }) => void) => {
    arrivals.add(l);
    return () => { arrivals.delete(l); };
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/declutter/orderTalk", () => ({ MY_ORDER_TALKS_KEY: ["declutter", "my-order-talks"], fetchMyOrderTalks: async () => [{ unread: true }] }));
vi.mock("@/lib/shops/talkUnread", async (io) => ({
  ...(await io<typeof import("@/lib/shops/talkUnread")>()),
  fetchShopTalkSummary: async () => ({ total: 0, unread: 0 }),
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/components/landing/useSectionsOpen", async (io) => ({
  ...(await io<typeof import("@/components/landing/useSectionsOpen")>()),
  useOpenToEveryoneAnswer: () => new Set<string>(),
}));
vi.mock("@/hooks/usePageReadsSettled", async (io) => ({
  ...(await io<typeof import("@/hooks/usePageReadsSettled")>()),
  useChromeReadsMayStart: () => true,
}));

import { useOrderTalksInBadge, __resetOrderTalksBadgeReads } from "@/components/mobileNav/useOrderTalksInBadge";
import { stores, type UnreadStore } from "@/components/mobileNav/navUnreadStore";
import { useMessageSections } from "@/pages/messages/useMessageSections";
import { markTalkRead } from "@/lib/declutter/talkRead";

const wrap = (entry: string) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter></QueryClientProvider>;
  };
const fakeStore = (onOrder: (n: number) => void): UnreadStore => ({
  count: 0, messages: 0, listeners: new Set(), publish: () => {}, setShop: () => {}, setOrderTalks: onOrder, close: () => {},
});

beforeEach(() => { rpc.calls = 0; rpc.rows = [{ unread: true }, { unread: false }, { unread: true }]; __resetOrderTalksBadgeReads(); });
afterEach(() => { cleanup(); stores.clear(); });

describe("DEC-464: unread Declutter order chats count in the Messages badge", () => {
  it("DEC-464: both navs share one read, and the unread order chats go into the shared badge store", async () => {
    let order = -1;
    stores.set("u-o", fakeStore((n) => { order = n; }));
    renderHook(() => useOrderTalksInBadge({ id: "u-o" } as User));
    renderHook(() => useOrderTalksInBadge({ id: "u-o" } as User));
    await waitFor(() => expect(order).toBe(2));
    expect(rpc.calls).toBe(1);
  });

  it("DEC-464: Messages' own order chat read tells the badge (reading a chat clears it without waiting)", async () => {
    let order = -1;
    stores.set("u-m", fakeStore((n) => { order = n; }));
    rpc.rows = [];
    renderHook(() => useOrderTalksInBadge({ id: "u-m" } as User));
    await waitFor(() => expect(order).toBe(0));
    renderHook(() => useMessageSections([], []), { wrapper: wrap("/messages") });
    await waitFor(() => expect(order).toBe(1));
    rpc.rows = [{ unread: true }, { unread: false }, { unread: true }];
  });

  it("DEC-464 review: a live order chat notice (kept off the bell) makes ONE fresh read for both navs", async () => {
    let order = -1;
    stores.set("u-live", fakeStore((n) => { order = n; }));
    rpc.rows = [];
    renderHook(() => useOrderTalksInBadge({ id: "u-live" } as User));
    renderHook(() => useOrderTalksInBadge({ id: "u-live" } as User));
    await waitFor(() => expect(order).toBe(0));
    expect(rpc.calls).toBe(1);
    expect(arrivals.size).toBe(1);
    rpc.rows = [{ unread: true }];
    // Any other notice does not read again.
    act(() => { for (const l of [...arrivals]) l({ id: "n0", type: "declutter_sales", link: "/declutter?tab=selling", read: false }); });
    await Promise.resolve();
    expect(rpc.calls).toBe(1);
    act(() => { for (const l of [...arrivals]) l({ id: "n1", type: "declutter_sales", link: "/declutter?tab=buying&order_talk=o1", read: false }); });
    await waitFor(() => expect(order).toBe(1));
    expect(rpc.calls).toBe(2);
    rpc.rows = [{ unread: true }, { unread: false }, { unread: true }];
  });

  it("DEC-464 review: marking an order chat read anywhere (e.g. /declutter?order_talk=) reads the badge again", async () => {
    let order = -1;
    stores.set("u-read", fakeStore((n) => { order = n; }));
    renderHook(() => useOrderTalksInBadge({ id: "u-read" } as User));
    await waitFor(() => expect(order).toBe(2));
    expect(rpc.calls).toBe(1);
    rpc.rows = [];
    await act(async () => { await markTalkRead("handover", "h1"); });
    expect(rpc.calls).toBe(1);
    await act(async () => { await markTalkRead("order", "o1"); });
    await waitFor(() => expect(order).toBe(0));
    expect(rpc.calls).toBe(2);
    rpc.rows = [{ unread: true }, { unread: false }, { unread: true }];
  });

  it("DEC-464: the real store adds order chats to threads and shop chats; a new thread count keeps them", async () => {
    vi.doMock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
    vi.doMock("@/lib/userBlocks", () => ({ getBlockedUserIds: () => new Promise(() => {}) }));
    vi.doMock("@/components/notificationPanel/notificationFeed", () => ({ useNotificationFeed: () => {} }));
    vi.doMock("@/lib/appBadge", () => ({ setAppIconBadge: () => Promise.resolve() }));
    vi.doMock("@/components/mobileNav/mobileNavHelpers", () => ({ readCachedUnread: () => 2, writeCachedUnread: () => {} }));
    const { useNavUnreadCount } = await import("@/components/mobileNav/useNavUnreadCount");
    const { result } = renderHook(() => useNavUnreadCount({ id: "u-real" } as User));
    await waitFor(() => expect(stores.get("u-real")).toBeTruthy());
    const s = stores.get("u-real")!;
    act(() => s.setShop(1));
    act(() => s.setOrderTalks?.(3));
    expect(result.current.unreadCount).toBe(6);
    act(() => s.publish(0));
    expect(result.current.unreadCount).toBe(4);
  });

  it("DEC-464: both navs mount the order chat badge read", () => {
    for (const f of ["src/components/MobileNav.tsx", "src/components/DesktopSidebarNav.tsx"]) {
      expect(blankComments(readFileSync(join(process.cwd(), f), "utf8"))).toMatch(/useOrderTalksInBadge\(user\)/);
    }
  });
});

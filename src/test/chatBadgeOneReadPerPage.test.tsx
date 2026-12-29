/**
 * The Messages badge reads each chat list ONCE per page, and Messages takes that same read (request budgets, 2026-12-29).
 *
 * The bell counts for the first time about a second after the page draws (null -> a number). useShopTalksInBadge has
 * treated that as the same reason since 2026-11-15; its two copies, for order chats (DEC-464) and Homes chats (HOM-22),
 * did not, so every signed-in page read both lists twice: loading-states-refresh 52422297028 sent
 * declutter_my_order_talks 325 times over about 162 signed-in pages. On /messages the page then read each list a third time.
 *
 * @mutate src/components/mobileNav/useOrderTalksInBadge.ts | (prev.bell === bell \|\| prev.bell === null \|\| bell === null) | (prev.bell === bell)
 * @mutate src/components/mobileNav/useHomeTalksInBadge.ts | (prev.bell === bell \|\| prev.bell === null \|\| bell === null) | (prev.bell === bell)
 * @mutate src/components/mobileNav/useOrderTalksInBadge.ts | prev.front === front && | true &&
 * @mutate src/components/mobileNav/useHomeTalksInBadge.ts | prev.front === front && | true &&
 * @mutate src/components/mobileNav/useOrderTalksInBadge.ts | dropFirstRows("order"); | void dropFirstRows;
 * @mutate src/lib/firstRowsHandoff.ts |   held.delete(list);\n  if (!entry | if (!entry
 * @mutate src/lib/firstRowsHandoff.ts | entry.userId !== userId | false
 * @mutate src/lib/firstRowsHandoff.ts | Date.now() - entry.answeredAt > FRESH_MS | false
 * @mutate src/pages/messages/useMessageSections.tsx | takeFirstRows<OrderTalkListRow[]>("order", "page", uid) ?? | 
 * @mutate src/pages/messages/useMessageSections.tsx | takeFirstRows<HomeTalkRow[]>("home", "page", uid) ?? | 
 * @mutate src/components/mobileNav/useOrderTalksInBadge.ts | const first = prev \|\| force ? null | const first = false ? null
 * @mutate src/lib/firstRowsHandoff.ts | entry.by === by \|\| |
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments } from "@/test/helpers/blankNonCode";

const calls = vi.hoisted(() => ({ order: 0, home: 0, shop: 0 }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/declutter/orderTalk", async (io) => ({ ...(await io<object>()), fetchMyOrderTalks: async () => { calls.order++; return [{ unread: true }]; } }));
vi.mock("@/lib/rentals/talk", async (io) => ({ ...(await io<object>()), fetchMyHomeTalks: async () => { calls.home++; return [{ unread: true }]; } }));
vi.mock("@/lib/shops/talkUnread", async (io) => ({ ...(await io<object>()), fetchShopTalksUnread: async () => { calls.shop++; return 1; } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/hooks/usePageReadsSettled", async (io) => ({ ...(await io<object>()), useChromeReadsMayStart: () => true }));

import { useOrderTalksInBadge, __resetOrderTalksBadgeReads } from "@/components/mobileNav/useOrderTalksInBadge";
import { useHomeTalksInBadge, __resetHomeTalksBadgeReads } from "@/components/mobileNav/useHomeTalksInBadge";
import { useShopTalksInBadge, __resetShopTalksBadgeReads } from "@/components/mobileNav/useShopTalksInBadge";
import { __resetNotificationStore, setNotificationUser, setUnreadTotal } from "@/components/notificationPanel/notificationStore";
import { ORDER_TALKS_UNREAD_EVENT } from "@/lib/declutter/orderTalkUnread";
import { dropFirstRows, offerFirstRows, takeFirstRows } from "@/lib/firstRowsHandoff";

const USER = { id: "u-chat-badge" } as User;
const HOOKS = {
  useOrderTalksInBadge: { use: useOrderTalksInBadge, n: () => calls.order },
  useHomeTalksInBadge: { use: useHomeTalksInBadge, n: () => calls.home },
  useShopTalksInBadge: { use: useShopTalksInBadge, n: () => calls.shop },
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 15)); });

beforeEach(() => {
  calls.order = calls.home = calls.shop = 0;
  __resetOrderTalksBadgeReads();
  __resetHomeTalksBadgeReads();
  __resetShopTalksBadgeReads();
  __resetNotificationStore();
  setNotificationUser(USER.id);
  dropFirstRows("order");
  dropFirstRows("home");
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the Messages badge reads each chat list once per page", () => {
  it("covers every chat list the badge counts", () => {
    const files = readdirSync("src/components/mobileNav").filter((f) => /^use\w+TalksInBadge\.ts$/.test(f)).map((f) => f.replace(/\.ts$/, ""));
    expect(files.length).toBeGreaterThan(2);
    expect(files.sort()).toEqual(Object.keys(HOOKS).sort());
  });

  it.each(Object.entries(HOOKS))("%s: both navs and the bell's first count share one read; a real change reads again", async (_name, hook) => {
    renderHook(() => hook.use(USER));
    renderHook(() => hook.use(USER));
    await waitFor(() => expect(hook.n()).toBe(1)); // the chat code loads on first use
    await settle();
    expect(hook.n()).toBe(1);
    act(() => setUnreadTotal(3)); // the bell counts for the first time
    await settle();
    expect(hook.n()).toBe(1);
    act(() => setUnreadTotal(4)); // a new notice
    await settle();
    expect(hook.n()).toBe(2);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); }); // back to the front
    await settle();
    expect(hook.n()).toBe(3);
  });
});

describe("Messages takes the badge's read once", () => {
  it("hands the rows to that member once; the next read goes to the server", async () => {
    renderHook(() => useOrderTalksInBadge(USER));
    renderHook(() => useHomeTalksInBadge(USER));
    await waitFor(() => expect(calls.order + calls.home).toBe(2));
    await settle();
    expect(takeFirstRows("home", "page", "someone-else")).toBeNull();
    expect(await takeFirstRows("order", "page", USER.id)).toEqual([{ unread: true }]);
    expect(takeFirstRows("order", "page", USER.id)).toBeNull();
  });

  it("never hands out rows from before a chat was read, or rows answered a while ago", async () => {
    renderHook(() => useOrderTalksInBadge(USER));
    await settle();
    cleanup();
    renderHook(() => useOrderTalksInBadge(USER));
    await settle();
    void offerFirstRows("order", "badge", USER.id, Promise.resolve(["old"]));
    act(() => {
      window.dispatchEvent(new CustomEvent(ORDER_TALKS_UNREAD_EVENT)); // a chat was read
      expect(takeFirstRows("order", "page", USER.id)).toBeNull();
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    await offerFirstRows("home", "badge", USER.id, Promise.resolve([]));
    await Promise.resolve();
    vi.setSystemTime(Date.now() + 2_001);
    expect(takeFirstRows("home", "page", USER.id)).toBeNull();
  });

  it("the badge takes the page's read when the page asked first, but only for its own first read", async () => {
    void offerFirstRows("order", "page", USER.id, Promise.resolve([{ unread: true }]));
    renderHook(() => useOrderTalksInBadge(USER));
    await settle();
    expect(calls.order).toBe(0);
    act(() => setUnreadTotal(3));
    void offerFirstRows("order", "page", USER.id, Promise.resolve([]));
    act(() => setUnreadTotal(4)); // a new notice: rows from before it would miss the new message
    await waitFor(() => expect(calls.order).toBe(1));
  });

  it("a reader never takes back its own rows", () => {
    void offerFirstRows("home", "page", USER.id, Promise.resolve([]));
    expect(takeFirstRows("home", "page", USER.id)).toBeNull();
  });

  it("a failed read is handed to no one after it failed", async () => {
    await offerFirstRows("home", "badge", USER.id, Promise.reject(new Error("dropped"))).catch(() => {});
    await Promise.resolve();
    expect(takeFirstRows("home", "page", USER.id)).toBeNull();
  });

  it("Messages asks for the badge's rows before its own read", () => {
    const src = blankComments(readFileSync("src/pages/messages/useMessageSections.tsx", "utf8"));
    expect(src).toContain('takeFirstRows<OrderTalkListRow[]>("order", "page", uid) ?? offerFirstRows("order", "page", uid, fetchMyOrderTalks())');
    expect(src).toContain('takeFirstRows<HomeTalkRow[]>("home", "page", uid) ?? offerFirstRows("home", "page", uid, loadModule(');
  });
});

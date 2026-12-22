/**
 * The nav's To-do badge makes ONE read for its six sections (Blockers 7/8, 2026-11-03, lead PASS; "Nothing slow for
 * users"; a11y-prod 41598471444 counted each of the six old reads ~480-530 times over 605 tests).
 * public.my_badge_reads(p_keys) answers cart, offers, refund todos, free asks, back-out notices and shop orders in one
 * request (src/lib/badgeReads.ts seeds each into the key its screens read). This drives the real useNeedsYouTodos
 * against a fake client that counts every call:
 *   1. the RPC answers every section: ONE request, no old call, and the to-dos still come from the seeded rows;
 *   2. one section comes back null: ONLY that section makes its old call, and its to-do still shows;
 *   3. the RPC is not deployed (PGRST202): all six old calls, as before;
 *   4. the RPC fails any other way: all six old calls at once (the badge never goes blank).
 * PGlite proof of the RPC: src/test/pglite/myBadgeReads.pglite.mjs.
 *
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts | enabled: !!uid && declutterOn && fallback("cart"), | enabled: !!uid && declutterOn,
 * @mutate src/lib/badgeReads.ts |       answered[s] = false; |       answered[s] = true;
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts | (badge.isError \|\| badge.data === null \|\| | (badge.isError \|\|
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts | (badge.isError \|\| badge.data === null \|\| | (badge.data === null \|\|
 * SHO-405: the same request carries the Messages badge's unread shop chats, so no page off Messages reads the chat list
 * (shops_my_talks), and Messages reads it once. PGlite proof of the section: src/test/pglite/shopsUnreadInBadge.pglite.mjs.
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts | shopsSwitch.on ? [...sections, "shop_talks_unread"] : sections | sections
 * @mutate src/lib/badgeReads.ts |   handShopUnreadFromBadge(uid, shopUnreadOf(data)); | 
 * @mutate src/components/mobileNav/useShopTalksInBadge.ts | takeShopUnreadFromBadge(userId).then((handed) => handed ?? fetchShopTalksUnread()) | fetchShopTalksUnread()
 * @mutate src/lib/shops/talkUnread.ts | (await fetchShopTalkSummary()).unread | (await fetchShopTalkSummary()).total
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts |     retry: false, |     retry: 3,
 */
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, cleanup, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";
import { __resetShopTalksBadgeReads, useShopTalksInBadge } from "@/components/mobileNav/useShopTalksInBadge";
import { stores } from "@/components/mobileNav/navUnreadStore";
import { expectShopUnreadFromBadge, resetShopUnreadHandoff } from "@/lib/shops/unreadHandoff";
import { fetchMyShopTalks, MY_SHOP_TALKS_KEY } from "@/lib/shops/talk";
import { fetchShopTalkSummary, fetchShopTalksUnread } from "@/lib/shops/talkUnread";
import { useNeedsYouTodos } from "@/pages/home/homeDashboard/needsYouTodos";

type BadgeAnswer = { data: unknown; error: unknown };
const rig = vi.hoisted(() => ({
  calls: [] as string[],
  keys: [] as string[][],
  badge: null as null | (() => BadgeAnswer),
}));

const DUE = () => new Date(Date.now() + 20 * 3_600_000).toISOString();
const REFUND = () => ({ request_id: "r1", order_id: "o1", my_side: "seller", status: "open", due_at: DUE(), title: "Oak rocking chair", item_count: 1 });
const FREE = [
  { item_id: "f1", created_at: "2026-11-01T10:00:00Z", declutter_items: { title: "Patio chairs" } },
  { item_id: "f1", created_at: "2026-11-01T11:00:00Z", declutter_items: { title: "Patio chairs" } },
];
const ORDER = { id: "so1", status: "held", accept_by: "2099-01-01T00:00:00Z", total_cents: 1240, shop_order_lines: [{ title: "Pecan pralines" }] };
const ALL_SECTIONS = { cart: [], offers: [], refund_todos: [REFUND()], free_asks: FREE, backout: [], shop_orders: [ORDER], seller_asks: [], schedule_asks: [] };

vi.mock("@/hooks/useActivityData", () => ({
  CORE_STALE: 60_000,
  fetchPostedActivity: async () => ({ postedJobs: [], applicantCounts: {}, pendingApplicantCounts: {}, closedApplicantSummaries: {} }),
  fetchAppliedActivity: async () => ({ appliedApps: [], declinedJobIds: new Set(), helperReviewedJobIds: new Set() }),
}));
const ON = new Set(["declutter", "declutter_refund_requests", "shops"]);
vi.mock("@/hooks/useFeature", () => ({
  useFeature: (k: string) => ON.has(k),
  useFeatureStatus: (k: string) => ({ on: ON.has(k), settled: true, lastAnswer: ON.has(k) }),
}));
vi.mock("@/hooks/usePageReadsSettled", async (io) => ({ ...(await io<typeof import("@/hooks/usePageReadsSettled")>()), useChromeReadsMayStart: () => true }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
vi.mock("@/integrations/supabase/client", () => {
  const table = (name: string) => {
    const rows = name === "declutter_free_requests" ? FREE : name === "shop_orders" ? [ORDER] : [];
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "not", "or", "order", "limit", "in"]) q[m] = () => q;
    q.then = (res: (v: unknown) => unknown) => {
      rig.calls.push(`from:${name}`);
      return Promise.resolve({ data: rows, error: null }).then(res);
    };
    return q;
  };
  return {
    supabase: {
      auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
      rpc: (name: string, args?: { p_keys?: string[] }) => {
        rig.calls.push(`rpc:${name}`);
        if (name === "my_badge_reads") {
          rig.keys.push([...(args?.p_keys ?? [])].sort());
          return Promise.resolve(rig.badge ? rig.badge() : { data: {}, error: null });
        }
        if (name === "declutter_my_refund_todos") return Promise.resolve({ data: [REFUND()], error: null });
        return Promise.resolve({ data: [], error: null });
      },
      from: (name: string) => table(name),
    },
  };
});

// SHO-230 (12-15): the shop's orders are two reads (the open ones, then the newest 100 finished ones).
const OLD_CALLS = ["rpc:declutter_my_cart", "rpc:declutter_my_offers", "rpc:declutter_my_refund_todos", "from:declutter_free_requests", "from:backout_notices", "from:job_schedule_change_requests", "from:shop_orders", "from:shop_orders"];
const WANT_TODOS = ["Answer a refund request", "Pick who gets Patio chairs"];

let lastQc: QueryClient | null = null;
function run(opts: { appRetry?: boolean } = {}) {
  // appRetry: the app's own QueryClient retries (React Query's default, 3 with backoff); the badge read must not.
  const qc = new QueryClient(opts.appRetry ? {} : { defaultOptions: { queries: { retry: false } } });
  lastQc = qc;
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  return renderHook(() => useNeedsYouTodos({ id: "u1" } as SupaUser), { wrapper });
}
const titles = (r: { current: { todos: { title: string }[] } }) => r.current.todos.map((t) => t.title);
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("the To-do badge's one read (my_badge_reads)", () => {
  afterEach(() => {
    cleanup();
    // Stop any read still in flight or retrying, so it never lands in the next case's call list.
    lastQc?.cancelQueries();
    lastQc?.clear();
    lastQc = null;
    rig.calls = [];
    rig.keys = [];
    rig.badge = null;
  });

  it("asks once for every switched-on section and makes no old call; the to-dos come from its rows", async () => {
    rig.badge = () => ({ data: ALL_SECTIONS, error: null });
    const { result } = run();
    await waitFor(() => expect(titles(result)).toEqual(expect.arrayContaining(WANT_TODOS)));
    expect(titles(result).some((t) => /Pecan pralines/.test(t))).toBe(true);
    await settle();
    expect(rig.keys).toEqual([["backout", "cart", "delivery_online", "free_asks", "offers", "refund_todos", "schedule_asks", "seller_asks", "shop_orders", "shop_requests", "shop_steps", "shop_talks_unread"]]); // DEC-465: seller_asks has no old call; SHO-241: nor shop_requests
    expect(rig.calls).toEqual(["rpc:my_badge_reads"]);
    // Inventory floor: the read covers all six sections this guard counts.
    expect(rig.keys[0].length).toBeGreaterThan(5);
  });

  it("DEC-465: the seller's asks come in the same one read and become to-dos (no extra call)", async () => {
    const asks = [{ kind: "question", id: "q1", item_id: "i1", order_id: null, title: "Oak chair", n: 1, due: null }];
    rig.badge = () => ({ data: { ...ALL_SECTIONS, seller_asks: asks }, error: null });
    const { result } = run();
    await waitFor(() => expect(titles(result)).toContain("Answer a question about Oak chair"));
    await settle();
    expect(rig.calls).toEqual(["rpc:my_badge_reads"]);
  });

  it("a section the server could not read (null) falls back to ONLY its own old call, and its to-do still shows", async () => {
    rig.badge = () => ({ data: { ...ALL_SECTIONS, refund_todos: null }, error: null });
    const { result } = run();
    await waitFor(() => expect(titles(result)).toEqual(expect.arrayContaining(WANT_TODOS)));
    await settle();
    expect(rig.calls.sort()).toEqual(["rpc:declutter_my_refund_todos", "rpc:my_badge_reads"]);
  });

  it("not deployed yet (PGRST202): every old call, as before", async () => {
    rig.badge = () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.my_badge_reads(p_keys) in the schema cache", hint: null } });
    const { result } = run();
    await waitFor(() => expect(titles(result)).toEqual(expect.arrayContaining(WANT_TODOS)));
    // Under CI load the fallback reads can still be starting: wait for the full set, not a fixed 50 ms.
    await waitFor(() => expect(rig.calls.filter((c) => c !== "rpc:my_badge_reads").sort()).toEqual([...OLD_CALLS].sort()), { timeout: 5000 });
    await settle();
    expect(rig.calls.filter((c) => c !== "rpc:my_badge_reads").sort()).toEqual([...OLD_CALLS].sort());
  });

  it("any other failure: every old call, so the badge never goes blank", async () => {
    rig.badge = () => ({ data: null, error: { code: "500", message: "upstream timeout" } });
    const { result } = run();
    await waitFor(() => expect(titles(result)).toEqual(expect.arrayContaining(WANT_TODOS)));
    // Under CI load the fallback reads can still be starting: wait for the full set, not a fixed 50 ms.
    await waitFor(() => expect(rig.calls.filter((c) => c !== "rpc:my_badge_reads").sort()).toEqual([...OLD_CALLS].sort()), { timeout: 5000 });
    await settle();
    expect(rig.calls.filter((c) => c !== "rpc:my_badge_reads").sort()).toEqual([...OLD_CALLS].sort());
  });

  it("does not retry a failed read: under the app's default retries the fallback still starts at once", async () => {
    rig.badge = () => ({ data: null, error: { code: "500", message: "upstream timeout" } });
    const { result } = run({ appRetry: true });
    await waitFor(() => expect(titles(result)).toEqual(expect.arrayContaining(WANT_TODOS)), { timeout: 900 });
    expect(rig.calls.filter((c) => c === "rpc:my_badge_reads")).toHaveLength(1);
  });
});

describe("SHO-405: the Messages badge's shop chat count comes with the badge read", () => {
  const TALKS = "rpc:shops_my_talks";
  const talks = () => rig.calls.filter((c) => c === TALKS).length;
  let shop = -1;
  function page() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    lastQc = qc;
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
    const user = { id: "u1" } as SupaUser;
    expectShopUnreadFromBadge("u1"); // NeedsYouMount does this on every signed-in page
    renderHook(() => { useShopTalksInBadge(user); useNeedsYouTodos(user); }, { wrapper });
  }
  beforeEach(() => {
    rig.calls = [];
    rig.keys = [];
    shop = -1;
    __resetShopTalksBadgeReads();
    resetShopUnreadHandoff();
    stores.set("u1", { count: 0, messages: 0, listeners: new Set(), publish: () => {}, setShop: (n) => { shop = n; }, close: () => {} });
  });
  afterEach(() => {
    cleanup();
    lastQc?.cancelQueries();
    lastQc?.clear();
    lastQc = null;
    stores.clear();
    rig.badge = null;
  });

  it("a page makes the one badge read and no chat list read", async () => {
    rig.badge = () => ({ data: { ...ALL_SECTIONS, shop_talks_unread: [{ unread: 2 }] }, error: null });
    page();
    await waitFor(() => expect(shop).toBe(2));
    await settle();
    expect(rig.calls).toEqual(["rpc:my_badge_reads"]);
  });

  it("a server without the section yet: the badge reads the count itself, never the list", async () => {
    rig.badge = () => ({ data: ALL_SECTIONS, error: null });
    page();
    await waitFor(() => expect(shop).toBe(0));
    expect(rig.calls.filter((c) => c === "rpc:shops_my_talks_summary")).toHaveLength(1);
    expect(talks()).toBe(0);
  });

  it("a later count is the one number, never the list; any other failure is thrown, not counted as zero", async () => {
    rig.badge = () => ({ data: { shop_talks_unread: [{ unread: 4 }] }, error: null });
    expect(await fetchShopTalksUnread()).toBe(4);
    expect(rig.keys).toEqual([["shop_talks_unread"]]);
    expect(talks()).toBe(0);
    rig.badge = () => ({ data: null, error: { code: "500", message: "upstream timeout" } });
    await expect(fetchShopTalksUnread()).rejects.toMatchObject({ code: "500" });
  });

  // SHO-400: the counts come from the server over every chat, so they are their own light read, not the newest 50.
  it("Messages: the list is read once and its counts are the server's one number read", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await Promise.all([fetchShopTalkSummary(), qc.fetchQuery({ queryKey: MY_SHOP_TALKS_KEY, queryFn: () => fetchMyShopTalks(), staleTime: 30_000 })]);
    expect(talks()).toBe(1);
    expect(rig.calls.filter((c) => c === "rpc:shops_my_talks_summary")).toHaveLength(1);
    // Inventory floor: Messages' section counts are this read.
    expect(readFileSync("src/pages/messages/useMessageSections.tsx", "utf8")).toContain("fetchShopTalkSummary()");
  });
});

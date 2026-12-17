/**
 * SHO-404: with the Shops switch off, a buyer whose order is accepted (or a shop with one) lost its shop chats: the
 * summary read and the Shops chip needed the switch. Owner decision L91: accepted orders finish, so a member with an
 * open shop order keeps the chip and the chats; one with none sees nothing new.
 *
 * @mutate src/pages/messages/useMessageSections.tsx |   const shopsChats = shopsOn \|\| shopsOpenOrder.data === true; |   const shopsChats = shopsOn;
 * @mutate supabase/migrations/20261217022619_shops_talk_open_order_while_off.sql |       AND (t.buyer_id = p_uid OR s.owner_id = p_uid) |       AND (t.buyer_id = p_uid OR s.owner_id = p_uid OR true)
 */
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SectionKey } from "@/components/sections/sectionsConfig";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/declutter/orderTalk", () => ({ MY_ORDER_TALKS_KEY: ["declutter", "my-order-talks"], fetchMyOrderTalks: async () => [] }));
const summary = vi.hoisted(() => ({ total: 2, unread: 1, calls: 0 }));
vi.mock("@/lib/shops/talkUnread", async (io) => ({
  ...(await io<typeof import("@/lib/shops/talkUnread")>()),
  SHOP_TALKS_SUMMARY_KEY: ["shops", "my-talks", "summary"],
  fetchShopTalkSummary: async () => { summary.calls++; return { total: summary.total, unread: summary.unread }; },
}));
const featureOn: Record<string, boolean> = { declutter: false, shops: false, rentals: false };
const open = vi.hoisted(() => ({ has: true, calls: 0 }));
vi.mock("@/lib/shops/orders", () => ({ fetchHasOpenShopOrder: async () => { open.calls++; return open.has; } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => featureOn[k] ?? false }));
// A TESTER: Shops is switched on for them but not open to everyone, so before this the Shops chip stayed hidden.
vi.mock("@/components/landing/useSectionsOpen", async (io) => ({
  ...(await io<typeof import("@/components/landing/useSectionsOpen")>()),
  useOpenToEveryoneAnswer: () => new Set<string>(),
}));
const prefs = { order: ["jobs", "declutter", "shops", "homes"] as SectionKey[], hidden: [] as SectionKey[] };
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS: S } = await import("@/components/sections/sectionsConfig");
  return { useSectionPrefs: () => ({ prefs, visible: prefs.order.map((k) => S.find((s) => s.key === k)!), setHidden: vi.fn(), move: vi.fn() }) };
});
vi.mock("@/hooks/usePageReadsSettled", async (io) => ({
  ...(await io<typeof import("@/hooks/usePageReadsSettled")>()),
  useChromeReadsMayStart: () => true,
}));

import { useMessageSections } from "@/pages/messages/useMessageSections";
import { stores } from "@/components/mobileNav/navUnreadStore";

const wrap = (entry: string) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter></QueryClientProvider>;
  };

afterEach(() => {
  cleanup();
  stores.clear();
  summary.total = 2;
  summary.unread = 1;
  summary.calls = 0;
  open.has = true;
  open.calls = 0;
});

describe("SHO-404: Shops off, an open order keeps its chats", () => {
  it("a member with an open shop order keeps the Shops chip and its unread count", async () => {
    const { result } = renderHook(() => useMessageSections([], []), { wrapper: wrap("/messages") });
    await waitFor(() => expect(summary.calls).toBeGreaterThan(0));
    await waitFor(() => expect(result.current.inboxLead).not.toBeNull());
    render(<MemoryRouter>{result.current.strip}</MemoryRouter>);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["All", "Unread · 1", "Jobs", "Shops", "Archived"]);
  });

  it("no open order: no shop chat read and no Shops chip", async () => {
    open.has = false;
    const { result } = renderHook(() => useMessageSections([], []), { wrapper: wrap("/messages") });
    await waitFor(() => expect(open.calls).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 20));
    expect(summary.calls).toBe(0);
    render(<MemoryRouter>{result.current.strip}</MemoryRouter>);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).not.toContain("Shops");
  });

  it("the chat RPCs let the talk's buyer or shop owner through while off, only with an open order", async () => {
    const { effectiveDefs } = await import("@/test/helpers/effectiveFunctionDefs");
    const { blankSqlComments } = await import("@/test/helpers/blankNonCode");
    const { resolve } = await import("node:path");
    const defs = effectiveDefs(resolve(import.meta.dirname, "../../supabase/migrations"));
    const flat = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
    for (const fn of ["shops_talk_view", "shops_send_talk_message", "shops_mark_talk_read"]) {
      expect(flat(fn), fn).toContain("IF NOT public.feature_enabled_for('shops') AND NOT public.shop_talk_has_open_order(p_talk_id, v_uid) THEN PERFORM public.require_feature('shops'); END IF;");
    }
    expect(flat("shops_my_talks")).toContain("so.status IN ('held', 'accepted', 'handed_over')) THEN PERFORM public.require_feature('shops'); END IF;");
    const helper = flat("shop_talk_has_open_order");
    expect(helper).toContain("AND (t.buyer_id = p_uid OR s.owner_id = p_uid) AND so.status IN ('held', 'accepted', 'handed_over')");
    expect(helper).toContain("JOIN public.shop_orders so ON so.shop_id = t.shop_id AND so.buyer_id = t.buyer_id");
  });
});

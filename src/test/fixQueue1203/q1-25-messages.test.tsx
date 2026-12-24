/**
 * Fix queue 1203 Q1-25, SHO-385: opening an unread shop chat from Messages -> Unread closed the chat by itself about a
 * second later. The only chat sheet on /messages sat inside the shop chat rows; under Unread the read chat dropped out
 * of the list (and the whole list went once the unread count hit 0), and the sheet went with it. Now the sheet is on
 * the page (useMessageSections.talkSheet), never under Homes (whose chats use the same ?talk=), and the open chat keeps
 * its row under Unread so the list does not jump under it.
 *
 * @mutate src/pages/messages/useMessageSections.tsx |   const talkSheet = shopsOn && section !== "homes" && params.get("talk") |   const talkSheet = false && params.get("talk")
 * @mutate src/pages/messages/useMessageSections.tsx |   const talkSheet = shopsOn && section !== "homes" && params.get("talk") |   const talkSheet = shopsOn && params.get("talk")
 * @mutate src/pages/messages/useMessageSections.tsx |         : (section === "unread" \|\| section === "todo") && params.get("order_talk") |         : false && params.get("order_talk")
 * @mutate src/components/messages/ShopTalkInbox.tsx | talks.data.filter((r) => r.unread \|\| r.talk_id === openId) | talks.data.filter((r) => r.unread)
 * @mutate src/pages/messages/Messages.tsx |       {deleteForMeDialog}{inbox.talkSheet} |       {deleteForMeDialog}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import type { SectionKey } from "@/components/sections/sectionsConfig";
import { blankComments } from "../helpers/blankNonCode";

const TALK = "22222222-2222-4222-8222-222222222222";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} })); // SHO-267: the Shops live refresh opens no channel here
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/declutter/orderTalk", () => ({ MY_ORDER_TALKS_KEY: ["declutter", "my-order-talks"], fetchMyOrderTalks: async () => [] }));
const state = vi.hoisted(() => ({ unread: 1, rowUnread: true }));
vi.mock("@/lib/shops/talkUnread", async (io) => ({
  ...(await io<typeof import("@/lib/shops/talkUnread")>()),
  SHOP_TALKS_SUMMARY_KEY: ["shops", "my-talks", "summary"],
  fetchShopTalkSummary: async () => ({ total: 1, unread: state.unread }),
}));
vi.mock("@/lib/shops/talk", () => ({
  SHOP_TALKS_PAGE: 50,
  MY_SHOP_TALKS_KEY: ["shops", "my-talks"],
  fetchMyShopTalks: async () => [{ talk_id: TALK, side: "buyer", other_label: "Mae's Bakery", last_at: new Date().toISOString(), last_mine: false, unread: state.rowUnread }],
  openShopTalk: vi.fn(), openShopOrderTalk: vi.fn(), openShopRequestTalk: vi.fn(), sendShopTalkMessage: vi.fn(), blockShopTalkOther: vi.fn(),
  fetchShopTalk: async () => ({ talk_id: TALK, shop_id: "s1", side: "buyer", other_label: "Mae's Bakery", open: true, messages: [] }),
  // Opening the chat reads it: the row and the count both go to read (what shops_mark_talk_read does on the server).
  markShopTalkRead: async () => { state.rowUnread = false; state.unread = 0; },
}));
const featureOn: Record<string, boolean> = { declutter: false, shops: true, rentals: true };
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => featureOn[k] ?? false }));
vi.mock("@/components/landing/useSectionsOpen", async (io) => ({
  ...(await io<typeof import("@/components/landing/useSectionsOpen")>()),
  useOpenToEveryoneAnswer: () => new Set<string>(["shops", "rentals"]),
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
import { SHOP_TALKS_SUMMARY_KEY } from "@/lib/shops/talkUnread";

/** The Messages page's shop parts: the chip's Lead (empty state) or the inbox Lead, and the page-level sheet. */
function Inbox() {
  const inbox = useMessageSections([], []);
  const Lead = inbox.sectionEmpty?.Lead ?? inbox.inboxLead;
  return <>{Lead && <Lead empty={<p>No unread messages</p>} />}{inbox.talkSheet}</>;
}

function mount(entry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[entry]}><Inbox /></MemoryRouter></QueryClientProvider>);
  return qc;
}

afterEach(() => { cleanup(); state.unread = 1; state.rowUnread = true; });

describe("SHO-385: the shop chat sheet stays open under Unread", () => {
  it("SHO-385 Unread: open the one unread shop chat, it is marked read and the count goes to 0, and the chat is still open", async () => {
    const qc = mount("/messages?section=unread");
    fireEvent.click(await screen.findByText("Mae's Bakery"));
    expect(await screen.findByText("Only you and the shop can read this. Keep phone numbers, emails and payment out of the chat.", { exact: false })).toBeTruthy();
    // The read mark ran (state flipped); the badge count refetches to 0, as opening the chat does on the page.
    await waitFor(() => expect(state.unread).toBe(0));
    await act(async () => { await qc.invalidateQueries({ queryKey: SHOP_TALKS_SUMMARY_KEY }); await qc.invalidateQueries({ queryKey: ["shops", "my-talks"] }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(document.querySelector("[data-shop-talk]")).not.toBeNull();
  });

  it("SHO-385 Unread: the open chat keeps its row after it is read (the list does not jump under the sheet)", async () => {
    state.unread = 1;
    const qc = mount(`/messages?section=unread&talk=${TALK}`);
    expect(await screen.findByText("Mae's Bakery", { selector: "[data-shop-talk-row] *" })).toBeTruthy();
    await waitFor(() => expect(state.rowUnread).toBe(false));
    await act(async () => { await qc.invalidateQueries({ queryKey: ["shops", "my-talks"] }); });
    expect(document.querySelector(`[data-shop-talk-row="${TALK}"]`)).not.toBeNull();
  });

  it("SHO-385 Homes uses ?talk= for its own chats: no shop chat sheet there", async () => {
    mount(`/messages?section=homes&talk=${TALK}`);
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(document.querySelector("[data-shop-talk]")).toBeNull();
  });

  it("SHO-385 Unread: an open Declutter order chat (?order_talk=) keeps its sheet's mount after it is read", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = (entry: string) => function W({ children }: { children: ReactNode }) {
      return <QueryClientProvider client={qc}><MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter></QueryClientProvider>;
    };
    const open = renderHook(() => useMessageSections([], []), { wrapper: wrapper(`/messages?section=unread&order_talk=${TALK}`) });
    await waitFor(() => expect(open.result.current.orderTalks).not.toBeNull());
    expect(open.result.current.orderTalks?.rows).toEqual([]);
    const closed = renderHook(() => useMessageSections([], []), { wrapper: wrapper("/messages?section=unread") });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(closed.result.current.orderTalks).toBeNull();
  });

  it("SHO-385 the page mounts the sheet, and the rows no longer carry one", () => {
    const page = blankComments(readFileSync(resolve(__dirname, "../../pages/messages/Messages.tsx"), "utf8"));
    expect(page).toContain("{inbox.talkSheet");
    const rows = blankComments(readFileSync(resolve(__dirname, "../../components/messages/ShopTalkInbox.tsx"), "utf8"));
    expect(rows.length).toBeGreaterThan(5000);
    expect(rows).not.toContain("<ShopTalkFromLink");
  });
});

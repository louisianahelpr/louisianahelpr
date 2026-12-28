/**
 * Deep audit Shops 12-03 (lane ml-sho-10), Messages and the shop chats:
 * - SHO-389: with every job thread aged out of All, the "nothing here" state no longer hides the shop chats (the
 *   section's lead is drawn in its place).
 * - SHO-395: Messages' search finds a shop chat by its name; a match is not covered by "No conversations match".
 * - SHO-396: the shop chat list reads again when the bell's count goes up while Messages is open.
 *
 * @mutate src/components/messages/ConversationListBody.tsx |           ) : nothingToList ? (<>\n            <InboxLeadOr lead={emptyLead} query={query}> |           ) : nothingToList ? (<>\n            <InboxLeadOr lead={null} query={query}>
 * @mutate src/components/messages/ConversationListBody.tsx |             <InboxLeadOr lead={emptyLead} query={query}>\n            <div className="flex flex-col items-center text-center py-14 gap-2">\n              <div\n                className="w-12 h-12 rounded-full flex items-center justify-center"\n                style={{\n                  background: "hsl(var(--ivory-sand) | <InboxLeadOr lead={null} query={query}>\n            <div className="flex flex-col items-center text-center py-14 gap-2">\n              <div\n                className="w-12 h-12 rounded-full flex items-center justify-center"\n                style={{\n                  background: "hsl(var(--ivory-sand)
 * @mutate src/components/messages/ShopTalkInbox.tsx |   const rows = q ? unreadRows.filter((r) => r.other_label.toLocaleLowerCase().includes(q)) : unreadRows; |   const rows = unreadRows;
 * @mutate src/components/messages/ShopTalkInbox.tsx |     if (prev !== null && total !== null && total > prev) void | if (false) void
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useSearchParams } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Conversation } from "@/components/messages/types";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// MNO-18: the search also asks the server which chats hold the words; none do here (its own test covers it).
vi.mock("@/components/messages/useMessageTextMatches", async (io) => {
  const answer = { matches: new Set<string>(), looking: false };
  return { ...(await io<typeof import("@/components/messages/useMessageTextMatches")>()), useMessageTextMatches: () => answer };
});
// jsdom has no layout, so the real virtualizer draws no rows; draw them all, flat, so ORDER can be read.
vi.mock("@/components/VirtualList", () => ({
  VirtualList: <T,>({ items, getKey, renderItem }: {
    items: T[]; getKey: (item: T, i: number) => string; renderItem: (item: T, i: number) => import("react").ReactNode;
  }) => <div data-testid="inbox-rows">{items.map((it, i) => <div key={getKey(it, i)}>{renderItem(it, i)}</div>)}</div>,
}));
// No network (Q55a): pins and archives come from here. A test pins a thread by adding its key to `pinned`.
const pinned = new Set<string>();
vi.mock("@/lib/pinnedConversations", async (io) => {
  const actual = await io<typeof import("@/lib/pinnedConversations")>();
  return { ...actual, loadPins: async () => pinned, getPinnedSet: () => pinned };
});
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: import("react").ReactNode }) => <header data-testid="app-top-bar"><h1>{title}</h1>{search}</header>,
}));
// The chat sheet itself is DeclutterOrderTalk's (declutterOrderTalk.test.tsx); here, only that it opens for the row.
vi.mock("@/components/declutter/DeclutterOrderTalk", () => ({
  OrderTalkFromLink: function Stub() {
    const [p] = useSearchParams();
    return p.get("order_talk") ? <div data-testid="order-talk-sheet">{p.get("order_talk")}</div> : null;
  },
}));

const shopRows = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/shops/talk", () => ({
  SHOP_TALKS_PAGE: 50,
  MY_SHOP_TALKS_KEY: ["shops", "my-talks"],
  fetchMyShopTalks: vi.fn(async () => {
    shopRows.calls++;
    return [{ talk_id: "t1", side: "buyer", other_label: "Mae's Bakery", last_at: "2026-12-10T10:00:00Z", last_mine: false, unread: true }];
  }),
}));

import { ConversationList } from "@/components/messages/ConversationList";
import { ShopTalkRows } from "@/components/messages/ShopTalkInbox";
import { __resetNotificationStore, setNotificationUser, setUnreadTotal } from "@/components/notificationPanel/notificationStore";

function ShopLead({ empty, query }: { empty: ReactNode; query?: string }) {
  return <ShopTalkRows empty={empty} query={query} />;
}

/** A job finished long ago: aged out of All. */
const OLD = {
  jobId: "old", otherUserId: "u-old", otherUserName: "Person old", jobTitle: "Job old", jobStatus: "completed",
  lastMessage: "(words)", lastAt: "2025-01-01T10:00:00Z", unread: 0, messagingClosesAt: "2025-01-02T10:00:00Z",
} as unknown as Conversation;

function show(conversations: Conversation[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/messages"]}>
        <ConversationList conversations={conversations} loading={false} loadError={false} retryInbox={vi.fn()} userId="user-1"
          loadConversations={vi.fn(async () => {})} openConvo={vi.fn()} setDeleteConvoConfirm={vi.fn()} onBatchArchive={vi.fn()}
          orderTalks={null} inboxLead={ShopLead} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); __resetNotificationStore(); shopRows.calls = 0; });

describe("SHO-389 / SHO-395: shop chats in the empty and search states", () => {
  it("SHO-389 every job thread aged out of All: the shop chat still shows", async () => {
    show([OLD]);
    expect(await screen.findByText("Mae's Bakery")).toBeTruthy();
  });

  it("SHO-395 searching the shop's name finds its chat, not 'No conversations match'", async () => {
    show([{ ...OLD, jobStatus: "in_progress", lastAt: "2026-12-14T10:00:00Z", messagingClosesAt: null } as unknown as Conversation]);
    await screen.findByText("Mae's Bakery");
    fireEvent.click(screen.getByRole("button", { name: "Search conversations" }));
    const box = document.querySelector("[role=search] input")!;
    fireEvent.change(box, { target: { value: "mae" } });
    expect(await screen.findByText("Mae's Bakery")).toBeTruthy();
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(await screen.findByText("No conversations match")).toBeTruthy();
    expect(screen.queryByText("Mae's Bakery")).toBeNull();
  });
});

describe("SHO-396: the shop chat list follows the bell", () => {
  it("SHO-396 a higher bell count reads the shop chats again; a lower one does not", async () => {
    setNotificationUser("user-1");
    setUnreadTotal(1);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><ShopTalkRows empty={null} /></MemoryRouter></QueryClientProvider>);
    await screen.findByText("Mae's Bakery");
    expect(shopRows.calls).toBe(1);
    await act(async () => { setUnreadTotal(2); });
    await vi.waitFor(() => expect(shopRows.calls).toBe(2));
    await act(async () => { setUnreadTotal(0); });
    await new Promise((r) => setTimeout(r, 50));
    expect(shopRows.calls).toBe(2);
  });
});

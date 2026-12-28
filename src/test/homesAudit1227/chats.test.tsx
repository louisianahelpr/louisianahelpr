/**
 * Homes chats (homes audit 12-27). HOM-22: a Homes message showed only under the Homes chip; it now lists under All and
 * Unread and counts in the Messages badge, for a member with Homes on and nobody else. HOM-23: a landlord and a tenant have
 * a chat. HOM-21: a chat about a home that is no longer listed still opens.
 * Server half (the reminder, who may open it): homesAudit1227.pglite.mjs. The listing chat itself: homesTalkClient.test.tsx.
 *
 * @mutate src/components/mobileNav/useHomeTalksInBadge.ts |   const on = !!userId && homesOn && mayStart; |   const on = !!userId && mayStart;
 * @mutate src/components/mobileNav/useHomeTalksInBadge.ts | .filter((r) => r.unread).length; | .length;
 * @mutate src/components/mobileNav/useNavUnreadCount.ts | store.messages + shop + orders + homes; | store.messages + shop + orders;
 * @mutate src/components/messages/HomeTalkInbox.tsx | (!onlyUnread \|\| r.unread) && | true &&
 * @mutate src/components/rentals/listings/ListingView.tsx |       {talk && <HomeTalkFromLink />} |       {null}
 * @mutate src/pages/messages/useMessageSections.tsx |     enabled: homesOn, |     enabled: true,
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "../helpers/blankNonCode";

const TALK = "22222222-2222-4222-8222-222222222222";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const feature = vi.hoisted(() => ({ rentals: true }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => (k === "rentals" ? feature.rentals : false) }));
vi.mock("@/hooks/usePageReadsSettled", () => ({ useChromeReadsMayStart: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
const talk = vi.hoisted(() => ({ fetchMyHomeTalks: vi.fn(), fetchHomeTalk: vi.fn(), markHomeTalkRead: vi.fn(async () => undefined), openTenancyTalk: vi.fn(async (..._a: unknown[]) => "22222222-2222-4222-8222-222222222222") }));
vi.mock("@/lib/rentals/talk", async (orig) => ({ ...(await orig<typeof import("@/lib/rentals/talk")>()), ...talk }));
vi.mock("@/lib/rentals/listings", () => ({ fetchListing: async () => null, listingPhotoUrl: (p: string) => p, listingRefExpired: () => false }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

import { HomeTalkRows } from "@/components/messages/HomeTalkInbox";
import { __resetHomeTalksBadgeReads, useHomeTalksInBadge } from "@/components/mobileNav/useHomeTalksInBadge";
import { stores } from "@/components/mobileNav/navUnreadStore";
import { HomeChatButton } from "@/components/rentals/HomeChatButton";
import ListingView from "@/components/rentals/listings/ListingView";

const row = (id: string, unread: boolean, o: object = {}) => ({ talk_id: id, listing_id: null, tenancy_id: "t1", listing_kind: "home", listing_headline: "Oak, B", side: "owner", other_label: `Terry ${id}`,
  last_at: "2026-12-27T18:00:00Z", last_mine: !unread, unread, ...o });
const Where = () => <p data-testid="where">{useLocation().search}</p>;
const wrap = (ui: React.ReactElement, at = "/messages") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}>
      <Routes><Route path="/rentals/listings/:id" element={ui} /><Route path="*" element={<>{ui}<Where /></>} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
beforeEach(() => {
  vi.clearAllMocks();
  feature.rentals = true;
  __resetHomeTalksBadgeReads();
  stores.clear();
});

describe("HOM-22: a Homes chat is found and counted like the others", () => {
  it("the unread ones alone under Unread; a row names the home and opens the chat", async () => {
    talk.fetchMyHomeTalks.mockResolvedValue([row("a", true), row("b", false)]);
    wrap(<HomeTalkRows empty={null} onlyUnread />);
    fireEvent.click(await screen.findByText("Terry a"));
    expect(screen.queryByText("Terry b")).toBeNull();
    expect(document.querySelector("[data-home-talk-line]")?.textContent).toBe("Oak, B · Your tenant wrote last");
    expect(screen.getByTestId("where").textContent).toBe("?home_talk=a");
  });
  it("Messages lists them under All and Unread, reads them only with Homes on, and leaves the sheet on the page", () => {
    const src = blankComments(readFileSync("src/pages/messages/useMessageSections.tsx", "utf8")).replace(/\s+/g, " ");
    expect(src.length).toBeGreaterThan(5000);
    expect(src).toContain('section === "all" ? (hasHomeTalks ? (hasShopTalks ? BothTalksLead : HomeTalkLead)');
    expect(src).toContain("homeUnread > 0 ? (shopUnread > 0 ? BothTalksUnreadLead : HomeTalkUnreadLead)");
    expect(src).toContain(".length + shopUnread + homeUnread + orderTalkUnread.length");
    expect(src).toMatch(/queryKey: \["rentals", "my-talks"\],.{0,200}enabled: homesOn,/);
    expect(src).toContain('<HomeTalkFromLink param={params.get("home_talk") ? "home_talk" : "talk"} />');
  });
  const badge = async () => {
    const setHomeTalks = vi.fn();
    stores.set("me", { count: 0, messages: 0, listeners: new Set(), publish: () => {}, setShop: () => {}, setHomeTalks, close: () => {} });
    renderHook(() => useHomeTalksInBadge({ id: "me" } as never));
    await new Promise((r) => setTimeout(r, 60));
    return setHomeTalks.mock.calls.map((c) => c[0]);
  };
  it("the badge counts the unread ones", async () => {
    talk.fetchMyHomeTalks.mockResolvedValue([row("a", true), row("b", false), row("c", true)]);
    expect((await badge()).pop()).toBe(2);
    expect(blankComments(readFileSync("src/components/mobileNav/useNavUnreadCount.ts", "utf8"))).toContain("store.messages + shop + orders + homes;");
  });
  it("a member without Homes: no read at all", async () => {
    feature.rentals = false;
    expect((await badge()).filter((n) => n !== 0)).toEqual([]);
    expect(talk.fetchMyHomeTalks).not.toHaveBeenCalled();
  });
});

describe("HOM-21, HOM-23: the chat is always reachable", () => {
  it("the button on a home opens the one chat about it, over the same page", async () => {
    wrap(<HomeChatButton tenancyId="t1" name="Terry T." />, "/rentals?tab=own");
    fireEvent.click(screen.getByRole("button", { name: "Message Terry T." }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(`?tab=own&home_talk=${TALK}`));
    expect(talk.openTenancyTalk).toHaveBeenCalledWith("t1");
  });
  it("a chat about a home that was rented still opens from its old link", async () => {
    talk.fetchHomeTalk.mockResolvedValue({ talk_id: TALK, listing_id: "l", listing_headline: "Bright 2 bedroom", listing_kind: "rent", side: "member", other_label: "Dana", open: false,
      messages: [{ id: "m", mine: false, body: "Sorry, it is rented.", created_at: "2026-12-27T18:00:00Z" }] });
    wrap(<ListingView />, `/rentals/listings/11111111-1111-4111-8111-111111111111?talk=${TALK}`);
    expect(await screen.findByText("Sorry, it is rented.")).toBeTruthy();
    expect(screen.getByText("Not listed any more")).toBeTruthy();
  });
});

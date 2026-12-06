/**
 * Fix queue 1203, Q1-22, V-255 (reviewer follow-up): `/messages?userId=<person>` with no chat with that person. The
 * inbox keeps a notice with their first name and photo in place of the generic "No messages yet" until the member
 * leaves, instead of a toast that was gone in 4 seconds. Rendered through the real useMessageSections and
 * ConversationList (the same wiring Messages.tsx uses), so a lead that is built but never reaches the list fails here.
 *
 * @mutate src/pages/messages/useMessageSections.tsx |     () => (personUnderAll ? deepLinkPersonLead(personUnderAll, sectionLead) : sectionLead), |     () => sectionLead,
 * @mutate src/components/messages/DeepLinkPersonNotice.tsx |         <DeepLinkPersonNotice person={person} full={empty != null && !Base} /> |         {empty}
 * @mutate src/components/messages/DeepLinkPersonNotice.tsx |   const title = name ? t("msg.person.noneTitle", { name }) : t("msg.person.noneTitleAnon"); |   const title = t("msg.person.noneTitleAnon");
 */
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { Conversation } from "@/components/messages/types";
import type { DeepLinkPerson } from "@/pages/messages/messagesData/personOnlyLink";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() } }));
vi.mock("@/components/VirtualList", () => ({
  VirtualList: <T,>({ items, getKey, renderItem }: {
    items: T[]; getKey: (item: T, i: number) => string; renderItem: (item: T, i: number) => ReactNode;
  }) => <div data-testid="inbox-rows">{items.map((it, i) => <div key={getKey(it, i)}>{renderItem(it, i)}</div>)}</div>,
}));
vi.mock("@/lib/pinnedConversations", async (io) => {
  const actual = await io<typeof import("@/lib/pinnedConversations")>();
  return { ...actual, loadPins: async () => new Set<string>(), getPinnedSet: () => new Set<string>() };
});
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: ReactNode }) => <header><h1>{title}</h1>{search}</header>,
}));
vi.mock("@/components/declutter/DeclutterOrderTalk", () => ({ OrderTalkFromLink: () => null }));
// The inbox's section reads: no sections switched on, no order or shop chats.
vi.mock("@/components/sections/useSectionPrefs", () => ({ useSectionPrefs: () => ({ prefs: { order: [] }, visible: [] }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useOpenToEveryoneAnswer: () => null }));
vi.mock("@/lib/declutter/orderTalk", async (io) => ({
  ...(await io<typeof import("@/lib/declutter/orderTalk")>()),
  fetchMyOrderTalks: async () => [],
}));

import { ConversationList } from "@/components/messages/ConversationList";
import { useMessageSections } from "@/pages/messages/useMessageSections";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";

const DANA: DeepLinkPerson = { userId: "other-1", firstName: "Dana", avatarUrl: null };
const convo = (over: Partial<Conversation>): Conversation => ({
  otherUserId: "x", otherUserName: "Hank H.", jobTitle: "Fix the fence", jobId: "job-x", jobStatus: "in_progress",
  lastMessage: "hi", lastAt: "2026-12-01T10:00:00.000Z", unread: 0, ...over,
}) as Conversation;

function Inbox({ conversations, person }: { conversations: Conversation[]; person: DeepLinkPerson | null }) {
  const inbox = useMessageSections(conversations, conversations, person);
  return (
    <ConversationList conversations={inbox.conversations} allConversations={inbox.allConversations} loading={false} loadError={false}
      retryInbox={vi.fn()} userId="user-1" loadConversations={vi.fn(async () => {})} openConvo={vi.fn()} setDeleteConvoConfirm={vi.fn()}
      onBatchArchive={vi.fn()} sectionEmpty={inbox.sectionEmpty} mainEmptyBody={inbox.mainEmptyBody} orderTalks={inbox.orderTalks}
      inboxLead={inbox.inboxLead} />
  );
}
function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}
function show(conversations: Conversation[], person: DeepLinkPerson | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/messages?userId=other-1"]}>
        <Inbox conversations={conversations} person={person} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("V-255: a link to someone with no chat keeps a notice with their name, never the bare inbox", () => {
  it("V-255: an empty inbox shows Dana's notice in place of 'No messages yet', and it is still there after a toast would have closed", async () => {
    show([], DANA);
    expect(await screen.findByText("No chat with Dana yet")).toBeTruthy();
    expect(screen.getByText("You can message Dana once you two are connected through a job, an item or a shop.")).toBeTruthy();
    expect(screen.queryByText("No messages yet")).toBeNull();
    // Her photo (or her initial on the shared avatar when she has none) sits with the notice.
    expect(document.querySelector('[data-deep-link-person="other-1"]')).not.toBeNull();
    vi.useFakeTimers();
    act(() => { vi.advanceTimersByTime(10_000); });
    vi.useRealTimers();
    expect(screen.getByText("No chat with Dana yet")).toBeTruthy();
    expect(screen.queryByText("No messages yet")).toBeNull();
  });

  it("V-255: See profile goes to that person's profile", async () => {
    show([], DANA);
    fireEvent.click(await screen.findByRole("button", { name: "See profile" }));
    expect(screen.getByTestId("where").textContent).toBe("/user/other-1");
  });

  it("V-255: with other chats, the notice sits above them and the chats still list", async () => {
    show([convo({})], DANA);
    expect(await screen.findByText("No chat with Dana yet")).toBeTruthy();
    expect(screen.getByText("Hank H.", { exact: false })).toBeTruthy();
  });

  it("V-255: no name read, it still says why; and without a person link the inbox is the usual one", async () => {
    show([], { userId: "other-1", firstName: null, avatarUrl: null });
    expect(await screen.findByText("No chat with this person yet")).toBeTruthy();
    cleanup();
    show([], null);
    expect(await screen.findByText("No messages yet")).toBeTruthy();
    expect(screen.queryByText(/No chat with/)).toBeNull();
  });

  it("V-255: the words are in English and Spanish, and never say a chat only starts from a job", () => {
    for (const k of ["msg.person.none", "msg.person.noneAnon", "msg.person.noneTitle", "msg.person.noneTitleAnon", "msg.person.profile"] as const) {
      expect(enMessages[k]).toBeTruthy();
      expect(esMessages[k]).toBeTruthy();
      expect(esMessages[k]).not.toBe(enMessages[k]);
    }
    expect(enMessages["msg.person.none"]).not.toMatch(/applied to a job/);
    expect(enMessages["msg.person.none"]).toMatch(/item/);
    expect(enMessages["msg.person.none"]).toMatch(/shop/);
  });
});

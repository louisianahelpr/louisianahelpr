/**
 * Fix queue 1203, packet Q4-25, third round: FTU-0457's first half.
 *
 * FTU-0457 ("Inbox filters overlap: All vs Any status, and Archived offered twice"). Round two took Archived out of the
 * menu. This round takes the overlap out: the inbox menus showed an "Any status / Active" radio pair right under the
 * All chip, and the 900-1139px desktop row had an "Any status N · Active N" underline strip. Active is now one switch
 * named "Hired & working" in both menus, the strip is gone, and the Archived chip reloads the list when it opens (the
 * old menu entry did, because the list reads only the latest 200 messages).
 *
 * @mutate src/components/messages/InboxMenus.tsx |         {showTabs && <HiredWorkingItem inboxTab={inboxTab} onTab={onTab} />} |         {showTabs && <><HiredWorkingItem inboxTab={inboxTab} onTab={onTab} /><DropdownMenuItem>Any status</DropdownMenuItem></>}
 * @mutate src/lib/i18n/enMessages.ts |   "msg.tab.hiredWorking": "Hired & working", |   "msg.tab.hiredWorking": "Active",
 * @mutate src/components/messages/ConversationList.tsx |         hiredWorking={isWebDesktop && !sectionEmpty ? { inboxTab, onTab: setInboxFilter } : undefined} |         hiredWorking={undefined}
 * @mutate src/pages/messages/useMessageSections.tsx |       if (next === "archived") onOpenArchiveRef.current?.(); |
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/pinnedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).pinnedConversationsOffline(io));
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: ReactNode }) => <header><h1>{title}</h1>{search}</header>,
}));

import { InboxOptionsMenu, MessagesMoreMenu } from "@/components/messages/InboxMenus";
import { ConversationList } from "@/components/messages/ConversationList";
import type { Conversation } from "@/components/messages/types";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { blankComments } from "@/test/helpers/blankNonCode";

afterEach(() => {
  cleanup();
  setWebDesktop(false);
});

function setWebDesktop(on: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: on && /min-width:\s*900px/.test(query),
      media: query, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

function openMenu(name: string) {
  const trigger = screen.getByRole("button", { name });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
}

const items = { canSelect: true, onSelect: () => {}, onPinned: () => {} };

describe("FTU-0457: no 'Any status' beside the All chip", () => {
  it("FTU-0457: the phone's more menu has one Hired & working switch, not an Any status / Active pair", () => {
    const onTab = vi.fn();
    render(<MessagesMoreMenu {...items} isDefaultFilter showTabs inboxTab="all" onTab={onTab} />);
    openMenu("Inbox views and options");
    expect(screen.queryByText("Any status")).toBeNull();
    expect(screen.queryByText("Active")).toBeNull();
    expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
    const sw = screen.getByRole("menuitemcheckbox", { name: "Hired & working" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(onTab).toHaveBeenCalledWith("active");
  });

  it("FTU-0457: with the switch on, it reads checked and a press goes back to the chip's own list", () => {
    const onTab = vi.fn();
    render(<MessagesMoreMenu {...items} isDefaultFilter={false} showTabs inboxTab="active" onTab={onTab} />);
    openMenu("Inbox views and options");
    const sw = screen.getByRole("menuitemcheckbox", { name: "Hired & working" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    expect(onTab).toHaveBeenCalledWith("all");
  });

  it("FTU-0457: the desktop hamburger carries the same switch, with a dot on the icon while it is on", () => {
    const onTab = vi.fn();
    const { container } = render(
      <InboxOptionsMenu {...items} triggerClassName="" iconClassName="" hiredWorking={{ inboxTab: "active", onTab }} />,
    );
    expect(container.querySelector("[data-inbox-filter-dot]")).not.toBeNull();
    openMenu("Conversation list options");
    expect(screen.queryByText("Any status")).toBeNull();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Hired & working" }));
    expect(onTab).toHaveBeenCalledWith("all");
  });

  it("FTU-0457: the 900-1139px desktop row has no Any status · Active strip, and the switch is in its menu", () => {
    setWebDesktop(true);
    const threads = [
      { otherUserId: "u2", otherUserName: "Perry P.", jobTitle: "Fix a faucet", jobId: "job-1", jobStatus: "in_progress",
        viewerIsPoster: true, lastMessage: "On my way", lastAt: new Date().toISOString(), unread: 0 },
    ] as unknown as Conversation[];
    render(
      <MemoryRouter>
        <ConversationList
          conversations={threads} loading={false} loadError={false} retryInbox={vi.fn()} userId="user-1"
          loadConversations={vi.fn(async () => {})} openConvo={vi.fn()} setDeleteConvoConfirm={vi.fn()} onBatchArchive={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Messages" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Filter conversations" })).toBeNull();
    expect(screen.queryByText("Any status")).toBeNull();
    openMenu("Conversation list options");
    expect(screen.getByRole("menuitemcheckbox", { name: "Hired & working" })).toBeTruthy();
  });

  it("FTU-0457: the switch, its empty state and the hidden-unread bar say Hired & working in both languages", () => {
    expect(enMessages["msg.tab.hiredWorking"]).toBe("Hired & working");
    expect(esMessages["msg.tab.hiredWorking"]).toBe("Contratado y trabajando");
    for (const k of ["msg.noneActive", "msg.hiddenUnread1", "msg.hiddenUnreadN"] as const) {
      expect(enMessages[k]).not.toMatch(/Any status|Active/);
      expect(esMessages[k]).not.toMatch(/Cualquier estado|Activas/);
    }
    expect(enMessages["msg.hiddenUnreadN"]).toBe("{n} unread conversations are hidden by Hired & working. Show all");
  });
});

describe("FTU-0457: the Archived chip reloads the list", () => {
  it("FTU-0457: picking Archived calls the reload; other chips do not", async () => {
    const { useMessageSections } = await import("@/pages/messages/useMessageSections");
    const onOpenArchive = vi.fn();
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const qc = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
    );
    const { result } = renderHook(() => useMessageSections([], [], onOpenArchive), { wrapper });
    act(() => result.current.setSection("unread"));
    expect(onOpenArchive).not.toHaveBeenCalled();
    act(() => result.current.setSection("archived"));
    expect(onOpenArchive).toHaveBeenCalledTimes(1);
    expect(result.current.archivedView).toBe(true);
  });

  it("FTU-0457: Messages passes a reload of the conversation list to the sections hook", () => {
    const messages = blankComments(readFileSync(resolve(__dirname, "../../..", "src/pages/messages/Messages.tsx"), "utf8"));
    expect(messages).toContain("useMessageSections(conversations, allConversations, () => { if (userId) void loadConversations(userId); })");
  });
});

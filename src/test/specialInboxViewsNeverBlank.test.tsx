/**
 * Pinned and Recently deleted always say something, even for an account with
 * no conversations at all. Seen on prod 2026-10-12 at 375 (poster-e2e, whose
 * inbox is empty; menu > Recently deleted): the panel under "Showing recently
 * deleted" was blank white, with no sentence and no rows. The default-inbox
 * empty state is (rightly) skipped in those views, and the views' own empty
 * state was gated on `conversations.length > 0`, so with zero conversations
 * neither drew.
 *
 * Class: every special inbox view (each entry of the options menu, and the
 * Archived chip) renders its own empty sentence when nothing is in it, whatever
 * the default inbox holds.
 *
 * FTU-0457 (fix queue 1203 Q4-25): the menu's "Archived" item was a second way
 * into the archive beside the Archived chip (owner-approved 2026-11-20), so the
 * menu offers Pinned only and Archived is checked through the chip's view
 * (archivedView, what the chip sets). The chip row is not hidden by an empty
 * inbox (ConversationList draws sectionTabs whatever it holds).
 *
 * @mutate src/components/messages/useConversationListState.ts |     !searchQuery.trim() && filteredConversations.length === 0 && (conversations.length > 0 \|\| isSpecialFilterView); |     !searchQuery.trim() && conversations.length > 0 && filteredConversations.length === 0;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

import { ConversationList } from "@/components/messages/ConversationList";
import { INBOX_TAB_LABEL, INBOX_TAB_ORDER } from "@/lib/inboxDefault";
// The phone header is the shared AppTopBar since Q2231; its bell and avatar
// need the app's providers, and this file tests the list, not the bar.
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: import("react").ReactNode }) => <header data-testid="app-top-bar"><h1>{title}</h1>{search}</header>,
}));


afterEach(cleanup);

function renderEmptyInbox(archivedView = false) {
  return render(
    <MemoryRouter>
      <ConversationList
        archivedView={archivedView}
        conversations={[]}
        loading={false}
        loadError={false}
        retryInbox={vi.fn()}
        userId="user-1"
        loadConversations={vi.fn(async () => {})}
        openConvo={vi.fn()}
        setDeleteConvoConfirm={vi.fn()}
        onBatchArchive={vi.fn()}
      />
    </MemoryRouter>,
  );
}

/** Radix's DropdownMenu opens on pointerdown (jsdom needs the button + pointer type). */
function openOptions() {
  // Phone since Q2231: the search row's one "more" menu; desktop: the hamburger.
  const trigger =
    screen.queryByRole("button", { name: "Conversation list options" }) ??
    screen.getByRole("button", { name: "Inbox views and options" });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
}

const VIEWS: Array<[string, RegExp]> = [
  ["Pinned", /No pinned conversations\./],
];
// The Archived chip's view ("Recently deleted" until 2026-11-20; a menu item too until FTU-0457).
const ARCHIVED_SENTENCE = /Nothing archived\. Archive a conversation from its/;

describe("special inbox views are never a blank panel", () => {
  it("the options menu offers exactly the views checked here (floor + two-way)", () => {
    renderEmptyInbox();
    openOptions();
    // The phone's more menu also carries the Active / All filter (Q2231);
    // those are the inbox's tabs, not special views, so they are set aside.
    const tabs = INBOX_TAB_ORDER.map((k) => INBOX_TAB_LABEL[k]);
    const offered = screen.getAllByRole("menuitem").map((m) => (m.textContent ?? "").trim()).filter((t) => !tabs.includes(t));
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.sort()).toEqual(VIEWS.map(([v]) => v).sort());
    // FTU-0457: no second way into the archive in the menu.
    expect(offered).not.toContain("Archived");
  });

  it("the Archived chip's view with zero conversations shows its own empty sentence", () => {
    renderEmptyInbox(true);
    expect(screen.getByText(ARCHIVED_SENTENCE)).toBeInTheDocument();
    expect(screen.getByText("Nothing here right now")).toBeInTheDocument();
    expect(screen.queryByText("No messages yet")).toBeNull();
  });

  it.each(VIEWS)("%s with zero conversations shows its own empty sentence", async (view, sentence) => {
    renderEmptyInbox();
    // Before switching, the default inbox's empty state is up.
    expect(screen.getByText("No messages yet")).toBeInTheDocument();
    openOptions();
    const item = screen.getAllByRole("menuitem").find((m) => (m.textContent ?? "").trim() === view);
    expect(item, view).toBeDefined();
    fireEvent.click(item!);
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(screen.getByText("Nothing here right now")).toBeInTheDocument();
    expect(screen.queryByText("No messages yet")).toBeNull();
  });
});

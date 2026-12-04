/**
 * Pinned and Recently deleted always say something, even for an account with
 * no conversations at all. Seen on prod 2026-10-12 at 375 (poster-e2e, whose
 * inbox is empty; menu > Recently deleted): the panel under "Showing recently
 * deleted" was blank white, with no sentence and no rows. The default-inbox
 * empty state is (rightly) skipped in those views, and the views' own empty
 * state was gated on `conversations.length > 0`, so with zero conversations
 * neither drew.
 *
 * Class: every special inbox view (each entry of the options menu) renders its
 * own empty sentence when nothing is in it, whatever the default inbox holds.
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

/* FTU-0457 (audit 12-03): Archived is the inbox's last chip only, so the menu's one view is Pinned. Archived is
   checked below the way the chip opens it (Messages.tsx hands the list archivedView). */
const VIEWS: Array<[string, RegExp]> = [
  ["Pinned", /No pinned conversations\./],
];

describe("special inbox views are never a blank panel", () => {
  it("the options menu offers exactly the views checked here (floor + two-way), and no Archived", () => {
    renderEmptyInbox();
    openOptions();
    // The more menu's Hired & working switch is a menuitemcheckbox, a filter rather than a view, so it is not listed.
    const offered = screen.getAllByRole("menuitem").map((m) => (m.textContent ?? "").trim());
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.sort()).toEqual(VIEWS.map(([v]) => v).sort());
    expect(offered).not.toContain("Archived");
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

  it("Archived (the chip) with zero conversations shows its own empty sentence", async () => {
    renderEmptyInbox(true);
    expect(await screen.findByText(/Nothing archived\. Archive a conversation from its/)).toBeInTheDocument();
    expect(screen.getByText("Nothing here right now")).toBeInTheDocument();
    expect(screen.queryByText("No messages yet")).toBeNull();
  });
});

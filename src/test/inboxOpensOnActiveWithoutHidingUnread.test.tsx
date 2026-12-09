/**
 * THE INBOX OPENS ON ALL — AND ACTIVE, WHEN CHOSEN, MAY NOT HIDE UNREAD.
 *
 * (File name kept: OPEN.md cites it by name. Its subject changed on
 * 2026-10-20.)
 *
 * 2026-10-20, Option A: the owner adopted HELPR-DESIGN-SPEC v2 as the design
 * standard, and its Messages rule (§9.7, board 13) is "one inbox, All
 * default". The lead decided under it that the inbox lands on ALL, which
 * supersedes the 2026-09-19 open-on-Active rule. The landing tab is still a
 * CONSTANT (the 2026-08-30 complaint was a landing tab that moved with read
 * state), and All hides nothing, so the "N unread are hidden by the Active filter" bar never
 * shows on arrival.
 *
 * THE CLASS is unchanged: **a view that conceals something the user has not
 * read** must name what it hides. Active is `LIVE_JOB_STATUSES`, which
 * excludes `open`, so a reader who CHOOSES Active still gets the bar.
 *
 * FTU-0457 (12-03 first-time user audit): the strip and the "Any status" / "Active" radio pair are gone. Active is
 * one check item in the inbox menu named "Hired & working"; unchecked is All. The bar and the empty state say that
 * name. The class this file guards is unchanged.
 *
 * Asserted:
 *   1. the seeded view is All, read from ONE module;
 *   2. arriving hides nothing: no bar, even with unread on open postings;
 *   3. once Active is chosen, an unread thread outside it produces a bar that
 *      names the count and moves the reader back to All;
 *   4. nothing is claimed when nothing is hidden (no permanent nag);
 *   4b. the bar's X hides it until a NEW unread lands outside Active (owner,
 *      2026-09-26: "an x in that top bar ... so they can x it out");
 *   5. the Active empty state reads as "nothing running", points at All, and
 *      its button actually WIDENS the view.
 *
 * The loading-frame "held space" bar (MQ28) only renders while loading on
 * Active; since the inbox now loads on All it no longer renders on arrival,
 * and this file asserts that rather than mutating the held branch.
 *
 * @mutate src/lib/inboxDefault.ts | return "all"; | return "active";
 * @mutate src/components/messages/ConversationList.tsx | hiredWorking: sectionEmpty \|\| !jobFilter ? null : { on: inboxTab === "active", | hiredWorking: sectionEmpty \|\| !jobFilter ? null : { on: inboxTab === "all",
 * @mutate src/components/messages/ConversationListBody.tsx | hiddenUnreadCount > dismissedHiddenUnread && ( | false && (
 * @mutate src/components/messages/ConversationListBody.tsx | hiddenUnreadCount > dismissedHiddenUnread && ( | hiddenUnreadCount > 0 && (
 * @mutate src/components/messages/HiddenUnreadBar.tsx | if (loading \|\| !userId \|\| count >= dismissedHiddenUnread) return; | return;
 * @mutate src/components/messages/ConversationListBody.tsx | setInboxFilter(UNFILTERED_INBOX_TAB); }}>\n                  {t("msg.showFinished" | setInboxFilter("active"); }}>\n                  {t("msg.showFinished"
 * @mutate src/components/messages/InboxMenus.tsx | aria-checked={hiredWorking.on} | aria-checked={false}
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// jsdom has no layout, so the real virtualizer renders zero rows. Render them
// all, flat, so row ORDER against the banner can be asserted (MQ28).
vi.mock("@/components/VirtualList", () => ({
  VirtualList: <T,>({ items, getKey, renderItem }: {
    items: T[];
    getKey: (item: T, i: number) => string;
    renderItem: (item: T, i: number) => import("react").ReactNode;
  }) => (
    <div>{items.map((it, i) => <div key={getKey(it, i)}>{renderItem(it, i)}</div>)}</div>
  ),
}));
// No network (Q55a): ConversationList's mount-time pin/archive loads read
// thread_pins / thread_archives from Supabase. See the helper.
vi.mock("@/lib/pinnedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).pinnedConversationsOffline(io));
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));

import { ConversationList } from "@/components/messages/ConversationList";
import type { Conversation } from "@/components/messages/types";
import { defaultInboxTab, UNFILTERED_INBOX_TAB, coerceInboxView } from "@/lib/inboxDefault";
// The phone header is the shared AppTopBar since Q2231; its bell and avatar
// need the app's providers, and this file tests the list, not the bar.
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: import("react").ReactNode }) => <header data-testid="app-top-bar"><h1>{title}</h1>{search}</header>,
}));


// Phone, so the tabs sit behind the disclosure — the surface where the
// hidden-unread banner matters most, because the tab counts are not on screen.
function setWebDesktop(on: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true, configurable: true,
    value: (query: string) => ({
      matches: on && /min-width:\s*900px/.test(query),
      media: query, onchange: null,
      addListener: () => {}, removeListener: () => {},
      addEventListener: () => {}, removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

function convo(over: Partial<Conversation> & { jobId: string }): Conversation {
  return {
    otherUserId: `u-${over.jobId}`,
    otherUserName: `Person ${over.jobId}`,
    jobTitle: `Job ${over.jobId}`,
    lastMessage: "hi",
    lastAt: new Date().toISOString(),
    unread: 0,
    ...over,
  } as Conversation;
}

/** One live thread (in Active) and one unread thread on an OPEN posting. */
const MIXED: Conversation[] = [
  convo({ jobId: "live-1", jobStatus: "in_progress", unread: 0 }),
  convo({ jobId: "open-1", jobStatus: "open", unread: 2 }),
  convo({ jobId: "open-2", jobStatus: "open", unread: 1 }),
];

/** Every thread is live and read — nothing for the banner to report. */
const ALL_LIVE: Conversation[] = [
  convo({ jobId: "live-1", jobStatus: "in_progress", unread: 0 }),
  convo({ jobId: "live-2", jobStatus: "accepted", unread: 1 }),
];

/** A user whose jobs have all finished: Active is empty, All is not. */
const ALL_FINISHED: Conversation[] = [
  convo({ jobId: "done-1", jobStatus: "completed", unread: 0 }),
  convo({ jobId: "done-2", jobStatus: "cancelled", unread: 0 }),
];

function renderInbox(conversations: Conversation[], loading = false, userId: string | null = "user-1") {
  return render(
    <MemoryRouter>
      <ConversationList
        conversations={conversations}
        loading={loading}
        loadError={false}
        retryInbox={vi.fn()}
        userId={userId}
        loadConversations={vi.fn(async () => {})}
        openConvo={vi.fn()}
        setDeleteConvoConfirm={vi.fn()}
        onBatchArchive={vi.fn()}
      />
    </MemoryRouter>,
  );
}

/** The inbox's menu: the phone's "more" menu, or the desktop website's hamburger. */
function openInboxMenu(): HTMLElement {
  const trigger =
    screen.queryByRole("button", { name: "Inbox views and options" }) ??
    screen.getByRole("button", { name: "Conversation list options" });
  // Radix's DropdownMenu opens on a keyboard Enter in jsdom (no pointer events).
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
  return trigger;
}

/** FTU-0457: the one filter is a check item. Checked = "Hired & working"; unchecked = the All view. */
function hiredWorkingItem(): HTMLElement {
  const items = screen.getAllByRole("menuitemcheckbox");
  expect(items).toHaveLength(1);
  expect((items[0].textContent ?? "").trim()).toBe("Hired & working");
  return items[0];
}

function selectedTabLabel(): "All" | "Hired & working" {
  const trigger = openInboxMenu();
  const on = hiredWorkingItem().getAttribute("aria-checked") === "true";
  // No radio pair, no "Any status" anywhere in the menu.
  expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
  fireEvent.keyDown(document.activeElement ?? trigger, { key: "Escape" });
  return on ? "Hired & working" : "All";
}

function rowNames(): string[] {
  return screen.queryAllByTestId("row-name").map((n) => n.textContent ?? "");
}

/** Pick a view the way a reader does: check or uncheck Hired & working in the menu. */
function chooseTab(label: "All" | "Hired & working") {
  openInboxMenu();
  const item = hiredWorkingItem();
  const on = item.getAttribute("aria-checked") === "true";
  if (on === (label === "Hired & working")) {
    fireEvent.keyDown(document.activeElement ?? item, { key: "Escape" });
    return;
  }
  fireEvent.click(item);
}

afterEach(() => { cleanup(); setWebDesktop(false); localStorage.clear(); });

describe("Messages opens on All, and Active (when chosen) says what it is hiding", () => {
  it("the inventory is real: these fixtures contain live, unread-open and finished threads", () => {
    // Guards against the whole file passing on an empty list.
    expect(MIXED.length).toBeGreaterThan(2);
    expect(MIXED.some((c) => c.jobStatus === "in_progress")).toBe(true);
    expect(MIXED.some((c) => c.jobStatus === "open" && c.unread > 0)).toBe(true);
    expect(ALL_FINISHED.every((c) => c.jobStatus === "completed" || c.jobStatus === "cancelled")).toBe(true);
    expect(ALL_FINISHED.length).toBeGreaterThan(0);
  });

  it("the rule itself: the default tab is All, and it does not depend on unread count", () => {
    // Stable by construction: the 2026-08-30 complaint was a landing tab that
    // moved with read state. Asked with 0 and with 7 unread, same answer.
    expect(defaultInboxTab(0)).toBe("all");
    expect(defaultInboxTab(7)).toBe("all");
    expect(UNFILTERED_INBOX_TAB).toBe("all");
  });

  it("the retired Unread view and unknown values coerce to All rather than an unknown tab", () => {
    expect(coerceInboxView("unread")).toBe("all");
    expect(coerceInboxView("nonsense")).toBe("all");
    expect(coerceInboxView(null)).toBe("all");
    // Real views still pass through untouched.
    expect(coerceInboxView("active")).toBe("active");
    expect(coerceInboxView("pinned")).toBe("pinned");
    expect(coerceInboxView("recentlyDeleted")).toBe("recentlyDeleted");
  });

  it("seeds All on first load (desktop website hamburger), and Hired & working is the narrow slice", () => {
    setWebDesktop(true);
    renderInbox(MIXED);
    expect(selectedTabLabel()).toBe("All");
    // No strip at any width any more (FTU-0457).
    expect(screen.queryByRole("group", { name: "Filter conversations" })).toBeNull();
    // jsdom has no layout, so the ROWS prove the two slices differ: 3 threads, 1 live.
    expect(rowNames()).toHaveLength(3);
    chooseTab("Hired & working");
    expect(selectedTabLabel()).toBe("Hired & working");
    expect(rowNames()).toEqual(["Person live-1"]);
  });

  it("seeds All on a phone too (the unchecked item in the more menu)", () => {
    setWebDesktop(false);
    renderInbox(MIXED);
    expect(selectedTabLabel()).toBe("All");
  });

  it("arriving hides nothing: no bar, even with unread threads on open postings", () => {
    setWebDesktop(false);
    renderInbox(MIXED);
    expect(screen.queryByText(/are hidden by Hired & working/i)).toBeNull();
    // ...and every unread row is in the list the reader landed on.
    const names = screen.getAllByTestId("row-name").map((n) => n.textContent);
    expect(names).toEqual(expect.arrayContaining(["Person open-1", "Person open-2", "Person live-1"]));
  });

  it("the loading frame holds no bar any more: the inbox loads on All (MQ28 held space is Active-only)", () => {
    setWebDesktop(false);
    localStorage.clear();
    renderInbox(MIXED);
    chooseTab("Hired & working");
    // A settled Active view still records the count for this account...
    expect(localStorage.getItem("helpr_inbox_hidden_unread")).toBe("user-1:2");
    cleanup();
    // ...but the next visit loads on All, which hides nothing.
    const { container } = renderInbox([], true);
    expect(container.textContent).not.toMatch(/are hidden by Hired & working/);
    localStorage.clear();
  });

  it("once Active is chosen, it names the unread it is hiding, and the bar moves the reader to All", () => {
    setWebDesktop(false); // phone: the tab counts are behind the menu
    renderInbox(MIXED);
    chooseTab("Hired & working");
    expect(selectedTabLabel()).toBe("Hired & working");

    // TWO unread THREADS are outside the live slice (open-1 and open-2):
    // threads, not messages (open-1 alone carries 2 unread messages).
    const banner = screen.getByRole("button", {
      name: /2 unread conversations are hidden by Hired & working/i,
    });
    // ON TOP of the rows (owner, 2026-09-26, MQ28).
    const liveRow = screen.getAllByTestId("row-name")[0];
    expect(
      liveRow.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();

    fireEvent.click(banner);
    expect(selectedTabLabel()).toBe("All");
    expect(screen.queryByText(/are hidden by Hired & working/i)).toBeNull();
  });

  it("the X hides the bar until a new unread lands outside Active", () => {
    setWebDesktop(false);
    localStorage.clear();
    renderInbox(MIXED);
    chooseTab("Hired & working");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/are hidden by Hired & working/i)).toBeNull();
    cleanup();
    // Dismissed stays dismissed on the next visit to Active.
    renderInbox(MIXED);
    chooseTab("Hired & working");
    expect(screen.queryByText(/are hidden by Hired & working/i)).toBeNull();
    cleanup();
    // A third hidden unread is news: the bar is back, with the new count.
    const MORE = [...MIXED, convo({ jobId: "open-3", jobStatus: "open", unread: 1 })];
    renderInbox(MORE);
    chooseTab("Hired & working");
    expect(screen.getByRole("button", { name: /3 unread conversations are hidden by Hired & working/i })).toBeTruthy();
    cleanup();
    // Dismiss at 3, read one (2 hidden), then one more arrives (3 again):
    // the mark fell with the count, so the new one re-shows the bar.
    renderInbox(MORE);
    chooseTab("Hired & working");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    cleanup();
    renderInbox(MIXED);
    chooseTab("Hired & working");
    expect(screen.queryByText(/are hidden by Hired & working/i)).toBeNull();
    cleanup();
    renderInbox(MORE);
    chooseTab("Hired & working");
    expect(screen.getByRole("button", { name: /3 unread conversations are hidden by Hired & working/i })).toBeTruthy();
  });

  it("stays quiet when Active is hiding nothing unread", () => {
    setWebDesktop(false);
    renderInbox(ALL_LIVE);
    chooseTab("Hired & working");
    // ALL_LIVE has an unread thread, but it is IN Active: nothing concealed.
    expect(screen.queryByText(/are hidden by Hired & working/i)).toBeNull();
  });

  it("a user whose jobs are all finished, on Active, sees 'nothing running' and Show all widens", () => {
    setWebDesktop(false);
    renderInbox(ALL_FINISHED);
    // Arrival is All, so the finished threads are on screen at once.
    expect(screen.queryByText("Nothing here right now")).toBeNull();
    chooseTab("Hired & working");

    expect(screen.getByText("Nothing here right now")).toBeTruthy();
    expect(
      screen.getByText(/Nobody is hired and working in these conversations right now\. Finished ones are under All\./),
    ).toBeTruthy();

    // The button must WIDEN the view.
    const showAll = screen.getByRole("button", { name: /Show finished \(2\)/ });
    fireEvent.click(showAll);
    expect(screen.queryByText("Nothing here right now")).toBeNull();
    expect(selectedTabLabel()).toBe("All");
  });
});

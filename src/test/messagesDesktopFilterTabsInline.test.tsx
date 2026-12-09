/**
 * OWNER, 2026-09-19 (desktop screenshot of /messages): "in the top bar it
 * should say all un read and active. that should not be a drop down. this is
 * for desktop. on phone it will still need to drop down but the top will say
 * messages".
 *
 * OWNER, LATER THE SAME DAY — TWO CHANGES, and this file now asserts BOTH:
 *   1. The Unread tab is gone (confirmed twice). Two tabs, Active then All.
 *   2. THE DISCLOSURE IS GONE, at every width. The phone no longer hides the
 *      filter behind a chevron; the strip is always on screen. The phone
 *      TITLE CARD stays — a separate thing the owner asked for explicitly,
 *      held in place by the <h1> assertions below.
 *
 * THE CLASS, not the instance: ONE control must have ONE STATE. The original
 * bug was that the inline strip was gated on `embedded`, a prop no production
 * caller passes, so the desktop branch never rendered. The fix keyed both
 * halves on `useIsWebDesktop()` — correct, but it left the phone's filter
 * behind a chevron the reader had to find. Now neither surface hides it.
 *
 * WHERE IT SITS IS STILL SPLIT, AND THAT SPLIT IS MEASURED, NOT CHOSEN.
 * Inline in the header row is only possible where the row has the width.
 * On the production build (`vite preview`, prod backend, poster-e2e, 31
 * threads), with the chevron already removed so the cluster is two buttons:
 *
 *                   row     actions  gaps  strip   left for "Messages"  needs
 *     320 (card 238px)  92      20    106            20            88   ✗ "M."
 *     375 (card 293px)  92      20    106            75            88   ✗ "Messa…"
 *     1440 (panel 1102) 92      20    106           884            78   ✓
 *
 * So the phone strip keeps its own line under the toolbar — the same split
 * PostsHeader and JobsHeader make under `inlineFilters`. What this file forbids is the
 * DISCLOSURE, at either width, and it asserts the exact same tab set and
 * order at both.
 *
 * WHAT CHANGED IN THIS FILE, precisely:
 *   - The old "the tabs stay behind the disclosure … opens COLLAPSED" case is
 *     inverted, not deleted: phone must now render the tabs on first paint
 *     with no click, and must have NO disclosure button in either of its two
 *     accessible names.
 *   - The desktop "tabs sit INSIDE the header row" case is unchanged, and it
 *     gains its phone complement: on phone the strip exists but is NOT in the
 *     header row, which is what keeps the title from truncating.
 *   - EXPECTED_TABS is unchanged and still EXACT — the full set, in order. An
 *     accidental third tab, a rename or a reorder still fails here. It is NOT
 *     weakened to "tabs exist somewhere".
 *   - `disclosure()` is kept (not removed) so the absence is asserted by the
 *     same query that used to assert the presence.
 *
 * OWNER, 2026-09-22 — THE DISCLOSURE IS BACK ON PHONE, and this file was
 * rewritten rather than deleted. What it forbade ("no chevron at any width")
 * is no longer the rule; what it was PROTECTING is, and that survives
 * verbatim: the tabs must be on screen on FIRST PAINT, with no click, at
 * every width. The chevron is an opt-in fold that starts open, exactly as
 * PostsHeader's and JobsHeader's do. Desktop has no chevron at all.
 * See src/test/filterDisclosureParity.test.ts for the cross-screen guard.
 *
 * @mutate src/components/messages/ConversationList.tsx |   const headerEl = phoneTopBar && !selectMode ? ( |   const headerEl = false ? (
 * @mutate src/components/messages/InboxMenus.tsx | {wordInLang("msg.tab.hiredWorking", INBOX_TAB_LABEL.active)} | {"Any status"}
 * @mutate src/lib/inboxDefault.ts | active: "Hired & working", | active: "Active",
 *
 * FTU-0457 (12-03 first-time user audit, 12-09) — THE STRIP IS GONE AT EVERY WIDTH. The desktop website's inline
 * "Any status N · Active N" sat right under the section chips, whose first chip is "All": two words for one thing.
 * What this file now asserts, at both widths: no strip, no chevron, and the inbox menu (the phone's "more" menu, the
 * desktop website's hamburger) carries the one filter as ONE check item, "Hired & working", with no "Any status"
 * anywhere. Still on first paint, still no disclosure to discover.
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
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
// The phone header is the shared AppTopBar since Q2231; its bell and avatar
// need the app's providers, and this file tests the list, not the bar.
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: import("react").ReactNode }) => <header data-testid="app-top-bar"><h1>{title}</h1>{search}</header>,
}));


// The exact gate useIsWebDesktop reads (min-width: 900px, non-native).
function setWebDesktop(on: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: on && /min-width:\s*900px/.test(query),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

const THREADS: Conversation[] = [
  {
    otherUserId: "u2",
    otherUserName: "Perry P.",
    jobTitle: "Fix a leaking kitchen faucet",
    jobId: "job-1",
    viewerIsPoster: true,
    lastMessage: "On my way",
    lastAt: new Date().toISOString(),
    unread: 1,
  },
  {
    otherUserId: "u3",
    otherUserName: "Dana R.",
    jobTitle: "Mow the front lawn",
    jobId: "job-2",
    viewerIsPoster: false,
    lastMessage: "Thanks!",
    lastAt: new Date(Date.now() - 60_000).toISOString(),
    unread: 0,
  },
];

function renderInbox() {
  return render(
    <MemoryRouter>
      <ConversationList
        conversations={THREADS}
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

/**
 * The three filter tabs, read through UnderlineTabs' own accessible
 * container (`role="group"` + `aria-label="Filter conversations"`) rather
 * than by class or by any button that happens to say "All".
 */
function tabGroup() {
  return screen.queryByRole("group", { name: "Filter conversations" });
}

/** The phone disclosure, in EITHER state (its label flips when open). */
function disclosure() {
  return (
    screen.queryByRole("button", { name: "Filter conversations" }) ??
    screen.queryByRole("button", { name: "Hide conversation filters" })
  );
}

afterEach(() => {
  cleanup();
  setWebDesktop(false);
});

/** The inbox menu at each width: the phone's "more" menu, the desktop website's hamburger. */
const MENU_NAME = { phone: "Inbox views and options", desktop: "Conversation list options" } as const;

function openMenu(webDesktop: boolean) {
  const trigger = screen.getByRole("button", { name: webDesktop ? MENU_NAME.desktop : MENU_NAME.phone });
  // Radix's DropdownMenu opens on a keyboard Enter in jsdom (no pointer events).
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
}

const WIDTHS: Array<[label: string, webDesktop: boolean]> = [
  ["desktop website (>=900px)", true],
  ["phone / native", false],
];

describe("Messages inbox filter: one check item in the menu, never a strip (FTU-0457)", () => {
  it("the inventory is real: this fixture produces a non-empty inbox", () => {
    // An empty fixture would hide the filter at both widths and pass every "no strip" half vacuously.
    setWebDesktop(false);
    renderInbox();
    expect(THREADS.length).toBeGreaterThan(1);
    expect(screen.getByRole("heading", { level: 1, name: "Messages" })).toBeTruthy();
  });

  for (const [label, webDesktop] of WIDTHS) {
    it(`${label}: no strip and no chevron; the menu holds Hired & working as one check item`, () => {
      setWebDesktop(webDesktop);
      const { container } = renderInbox();
      expect(tabGroup(), "no Active / All strip at any width").toBeNull();
      expect(container.querySelectorAll('[role="group"][aria-label="Filter conversations"]')).toHaveLength(0);
      expect(disclosure(), "nothing to unfold").toBeNull();
      expect(container.textContent).not.toMatch(/Any status/);

      openMenu(webDesktop);
      const items = screen.getAllByRole("menuitemcheckbox");
      expect(items.map((i) => (i.textContent ?? "").trim())).toEqual(["Hired & working"]);
      expect(items[0].getAttribute("aria-checked"), "the inbox lands on All, so it starts unchecked").toBe("false");
      expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
      expect(document.body.textContent).not.toMatch(/Any status/);
    });
  }

  /**
   * The half of the owner's ask that did NOT change: the phone keeps its
   * visible "Messages" title card, and the desktop website keeps that name
   * sr-only (the app bar and side rail already say where you are).
   */
  it("the phone keeps its VISIBLE screen name; the desktop website keeps it sr-only", () => {
    setWebDesktop(false);
    renderInbox();
    expect(
      screen.getByRole("heading", { level: 1, name: "Messages" }).className.includes("sr-only"),
      "phone has no app bar, so the title card is the only thing naming the screen",
    ).toBe(false);

    cleanup();
    setWebDesktop(true);
    renderInbox();
    expect(
      screen.getByRole("heading", { level: 1, name: "Messages" }).className.includes("sr-only"),
      "the desktop website's app bar and side rail already name the screen",
    ).toBe(true);
  });
});

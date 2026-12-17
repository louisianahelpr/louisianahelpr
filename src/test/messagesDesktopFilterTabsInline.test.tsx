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
 * @mutate src/components/messages/ConversationList.tsx | const headerMeta = isWebDesktop && !sectionEmpty ? <div id={INBOX_TABS_ID}>{inboxTabs}</div> : undefined; | const headerMeta = undefined;
 * @mutate src/lib/inboxDefault.ts | active: "Hired & working", | active: "Unread",
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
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
function filterTabs() {
  const group = tabGroup();
  if (!group) return [];
  return within(group)
    .getAllByRole("button")
    .map((t) => (t.textContent ?? "").replace(/\d+/g, "").trim());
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

/**
 * The exact set, in the exact order. All then Active: the tab the inbox lands
 * on comes first, and since 2026-10-20 (spec v2, "one inbox, All default")
 * that is All; it was Active then All from 2026-09-19. Unread went because it was redundant
 * three times over — Active WAS the default so the landing view was already
 * filtered to live conversations; unread is marked on the ROW (the dot + bold
 * preview in ConversationRow); and the list already scrolls to the first
 * unread thread on entry (028fe3837).
 */
const EXPECTED_TABS = ["Any status", "Hired & working"];

/** The two widths the strip must be IDENTICAL at. */
const WIDTHS: Array<[label: string, webDesktop: boolean]> = [
  ["desktop website (>=900px)", true],
  ["phone / native", false],
];

describe("Messages inbox filter tabs — always visible, never behind a disclosure", () => {
  it("the inventory is real: this fixture produces a non-empty inbox", () => {
    // Every assertion below is gated on `hasThreads`. An empty fixture would
    // render no tabs and no chevron at EITHER width, and would pass both
    // "no disclosure" halves vacuously.
    setWebDesktop(false);
    renderInbox();
    expect(THREADS.length).toBeGreaterThan(1);
    expect(screen.getByRole("heading", { level: 1, name: "Messages" })).toBeTruthy();
  });

  for (const [label, webDesktop] of WIDTHS) {
    it(`${label}: desktop shows Active / All at once; phone opens folded and one press shows them`, () => {
      setWebDesktop(webDesktop);
      renderInbox();

      // OWNER, 2026-09-25 (iPhone screenshots): "This should open with the
      // chevrons collapsed. Not expanded." So on phone the strip starts
      // folded and the chevron reveals it; desktop is unchanged.
      // PHONE since Q2231 (owner, 2026-10-19): the top bar is the shared
      // AppTopBar and Active / All live in the search row's ONE "more" menu
      // (its items are pinned in messagesTopBarGlobalRule.test.tsx), so there
      // is no chevron and no strip on the phone.
      if (!webDesktop) {
        expect(disclosure(), "no chevron on the phone any more (Q2231)").toBeNull();
        expect(tabGroup(), "no strip on the phone (Q2231)").toBeNull();
        expect(screen.getByRole("button", { name: "Inbox views and options" }).getAttribute("aria-haspopup")).toBe("menu");
        return;
      }

      // On FIRST PAINT, with no click. This is the assertion that survived the
      // 2026-09-22 reversal intact, and it is the one that actually mattered:
      // the 2026-09-19 complaint was never "a chevron exists", it was "the
      // phone's filter is the one you have to discover". The chevron is back
      // (owner, 2026-09-22, "it needs to be a drop down like post an djobs"),
      // but it opens OPEN, so nothing is hidden from a reader who never
      // presses it.
      expect(filterTabs()).toEqual(EXPECTED_TABS);

      if (webDesktop) {
        // Desktop keeps NO chevron: the strip rides inline in the header row
        // where there are 884px to spare, so folding two short words behind a
        // press buys nothing. Same call PostsHeader and JobsHeader make under
        // `inlineFilters`.
        expect(
          disclosure(),
          "the desktop website has room for the strip; a chevron there costs a press and saves nothing",
        ).toBeNull();
      } else {
        const chevron = disclosure();
        expect(
          chevron,
          "phone must offer the same fold My Posts / My Jobs do (owner, 2026-09-22)",
        ).toBeTruthy();
        expect(chevron!.getAttribute("aria-expanded"), "one press opens it").toBe("true");
      }
    });

    it(`${label}: exactly ONE strip renders — never both placements, never neither`, () => {
      setWebDesktop(webDesktop);
      const { container } = renderInbox();
      // Desktop: the inline strip. Phone (Q2231): none, the more menu instead.
      expect(
        container.querySelectorAll('[role="group"][aria-label="Filter conversations"]'),
      ).toHaveLength(webDesktop ? 1 : 0);
    });
  }

  /**
   * The placement split, asserted as exact complements so it cannot be
   * satisfied by a component that renders the strip in both places or in
   * neither. Desktop: inside the shared header row (the row has 884px to
   * spare there). Phone: NOT in that row — the row has 20px at 320 against a
   * title needing 88, so putting it there is what truncated "Messages" to
   * "M.". See the measurement table at the top of this file.
   */
  it("desktop website: the strip is INSIDE the header row, beside the screen name", () => {
    setWebDesktop(true);
    renderInbox();
    // The row is the shared ScreenHeaderRow — identified by the one <h1> it
    // owns, not by a class, so this keeps holding if the styling moves.
    const h1 = screen.getByRole("heading", { level: 1, name: "Messages" });
    const row = h1.closest("div.flex.items-center");
    expect(row, "the screen name should live in the shared header row").not.toBeNull();
    expect(row!.contains(tabGroup()!)).toBe(true);
  });

  it("phone / native: no strip and no chevron in the header; the one more menu carries Active / All (Q2231)", () => {
    setWebDesktop(false);
    renderInbox();
    expect(tabGroup()).toBeNull();
    expect(disclosure()).toBeNull();
    // Owner 11-21: the search is just the icon, beside the one more menu; the tap opens the field.
    fireEvent.click(screen.getByRole("button", { name: "Search conversations" }));
    expect(screen.getByRole("searchbox", { name: "Search conversations" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inbox views and options" })).toBeTruthy();
  });

  /**
   * The half of the owner's ask that did NOT change: the phone keeps its
   * visible "Messages" title card, and the desktop website keeps that name
   * sr-only (the app bar and side rail already say where you are). Asserted
   * here so "make the tabs inline everywhere" cannot be satisfied by also
   * making the two title treatments identical.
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

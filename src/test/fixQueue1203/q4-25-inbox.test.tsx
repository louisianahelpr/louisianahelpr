/**
 * Fix queue 1203, packet Q4-25, second review (12-09): the inbox and the strike toasts, rendered.
 *
 * FTU-0457 (the rest): the inbox's section chips start with "All", and right under them the filter menu offered
 * "Any status" / "Active" (and the 900-1139px desktop website drew "Any status N · Active N" as underline tabs). Two
 * words for one thing, and "Active" said nothing to a stranger. Now: no strip at any width, and the menu holds one
 * check item, "Hired & working"; unchecked is the All view. The hidden-unread bar and the empty state say that name.
 * FTU-0475: the "Older conversations aren't shown here yet." note sits UNDER the rows (and under the no-matches line
 * while searching), never at the top of the list.
 * V-278: the strike toasts say the same words as the notice the server writes, with no em dash and no "off-platform",
 * in English and Spanish.
 *
 * @mutate src/components/messages/InboxMenus.tsx |             {wordInLang("msg.tab.hiredWorking", INBOX_TAB_LABEL.active)} |             {"Any status"}
 * @mutate src/lib/inboxDefault.ts |   active: "Hired & working", |   active: "Active",
 * @mutate src/components/messages/HiddenUnreadBar.tsx | {count === 1 ? t("msg.hiddenUnreadHw1") : t("msg.hiddenUnreadHwN", { n: count })} | {count === 1 ? t("msg.hiddenUnread1") : t("msg.hiddenUnreadN", { n: count })}
 * @mutate src/components/messages/ConversationListBody.tsx |                       ? t("msg.noneHiredWorking") |                       ? t("msg.noneActive")
 * @mutate src/components/messages/ConversationListBody.tsx |           {!loading && inboxTab === "all" && !searchQuery.trim() && agedOutCount > 0 && ( |           <InboxWindowNote />{!loading && inboxTab === "all" && !searchQuery.trim() && agedOutCount > 0 && (
 * @mutate src/components/messages/ConversationListBody.tsx |               <InboxWindowNote />\n            </div>\n          ) : ( |             </div>\n          ) : (
 * @mutate src/components/messages/ConversationListBody.tsx |               <InboxWindowNote />\n            </div>\n          )} |             </div>\n          )}
 * @mutate src/components/messages/InboxWindowNote.tsx |   if (!inboxWindowFull()) return null; |   if (inboxWindowFull()) return null;
 * FTU-0457 (third review): on Buy & sell (Declutter), Shops and Homes nobody is hired, so the menu has no "Hired &
 * working" item there, and entering such a section turns the filter off.
 * @mutate src/components/messages/ConversationList.tsx |     hiredWorking: sectionEmpty \|\| !jobFilter ? null : { |     hiredWorking: sectionEmpty ? null : {
 * @mutate src/components/messages/ConversationList.tsx |   useEffect(() => { if (!jobFilter && inboxTab === "active") setInboxFilter(UNFILTERED_INBOX_TAB); }, [jobFilter, inboxTab, setInboxFilter]); |
 * @mutate src/pages/messages/useMessageSections.tsx |     jobFilter: section !== "declutter" && section !== "shops" && section !== "homes", |     jobFilter: true,
 * @mutate src/pages/messages/logViolation.ts |       getLang() === "es" ? t("msg.vio.first") : FIRST_WARNING, |       "Sharing contact info or taking business off-platform isn't allowed. This is your first warning — a second one is a final warning.",
 * @mutate src/pages/messages/logViolation.ts |       getLang() === "es" ? t("msg.vio.final") : FINAL_WARNING, |       FINAL_WARNING,
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// jsdom has no layout, so the real virtualizer renders zero rows. Render them all, flat, so row ORDER against the
// notes can be asserted.
vi.mock("@/components/VirtualList", () => ({
  VirtualList: <T,>({ items, getKey, renderItem }: {
    items: T[];
    getKey: (item: T, i: number) => string;
    renderItem: (item: T, i: number) => import("react").ReactNode;
  }) => (
    <div>{items.map((it, i) => <div key={getKey(it, i)}>{renderItem(it, i)}</div>)}</div>
  ),
}));
vi.mock("@/lib/pinnedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).pinnedConversationsOffline(io));
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: import("react").ReactNode }) => <header data-testid="app-top-bar"><h1>{title}</h1>{search}</header>,
}));
const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));

import { ConversationList } from "@/components/messages/ConversationList";
import type { Conversation } from "@/components/messages/types";
import { markInboxWindow } from "@/pages/messages/messagesData/inboxWindow";
import { logViolation } from "@/pages/messages/logViolation";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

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

const MIXED: Conversation[] = [
  convo({ jobId: "live-1", jobStatus: "in_progress", unread: 0 }),
  convo({ jobId: "open-1", jobStatus: "open", unread: 2 }),
  convo({ jobId: "open-2", jobStatus: "open", unread: 1 }),
];

/** The section chips the real inbox draws above the list, first chip "All". */
const CHIPS = <div role="group" aria-label="Sections"><button type="button">All</button><button type="button">Unread</button></div>;

function renderInbox(conversations: Conversation[], jobFilter?: boolean) {
  return render(
    <MemoryRouter>
      <ConversationList
        jobFilter={jobFilter}
        conversations={conversations}
        loading={false}
        loadError={false}
        retryInbox={vi.fn()}
        userId="user-1"
        loadConversations={vi.fn(async () => {})}
        openConvo={vi.fn()}
        setDeleteConvoConfirm={vi.fn()}
        onBatchArchive={vi.fn()}
        sectionTabs={CHIPS}
      />
    </MemoryRouter>,
  );
}

function openMenu() {
  const trigger =
    screen.queryByRole("button", { name: "Inbox views and options" }) ??
    screen.getByRole("button", { name: "Conversation list options" });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
}

afterEach(() => {
  cleanup();
  setWebDesktop(false);
  markInboxWindow(false);
  localStorage.clear();
  rpc.mockReset();
  toastError.mockReset();
});

describe("FTU-0457: no 'Any status' beside the All chip", () => {
  for (const [label, webDesktop] of [["phone (more menu)", false], ["desktop website 900-1139 (hamburger)", true]] as const) {
    it(`FTU-0457 ${label}: the row and the menu show All once, and the one filter is "Hired & working"`, () => {
      setWebDesktop(webDesktop);
      const { container } = renderInbox(MIXED);
      // Not vacuous: the All chip is on the screen and the rows are drawn.
      expect(screen.getByRole("button", { name: "All" })).toBeTruthy();
      expect(screen.getAllByTestId("row-name")).toHaveLength(3);
      // The row: no underline strip, no "Any status N · Active N".
      expect(screen.queryByRole("group", { name: "Filter conversations" })).toBeNull();
      expect(container.textContent).not.toMatch(/Any status|Active\s*\d/);

      openMenu();
      expect(document.body.textContent).not.toMatch(/Any status/);
      expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
      const item = screen.getByRole("menuitemcheckbox", { name: "Hired & working" });
      expect(item.getAttribute("aria-checked")).toBe("false");
      fireEvent.click(item);
      // Checked, the list keeps the one live thread, and the hidden-unread bar names the filter by its new name.
      expect(screen.getAllByTestId("row-name").map((n) => n.textContent)).toEqual(["Person live-1"]);
      expect(screen.getByRole("button", { name: /2 unread conversations are hidden by Hired & working\. Show all/ })).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/Active filter|Any status/);
    });
  }

  it("FTU-0457 the empty state names the filter and points at All, in both languages", () => {
    setWebDesktop(false);
    renderInbox([convo({ jobId: "done-1", jobStatus: "completed" })]);
    openMenu();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Hired & working" }));
    expect(screen.getByText(enMessages["msg.noneHiredWorking"])).toBeTruthy();
    expect(enMessages["msg.noneHiredWorking"]).not.toMatch(/Any status|—/);
    expect(esMessages["msg.noneHiredWorking"]).not.toMatch(/Cualquier estado|—/);
    expect(esMessages["msg.tab.hiredWorking"]).toBe("Contratados y trabajando");
    expect(enMessages["msg.tab.hiredWorking"]).toBe("Hired & working");
  });
});

describe("FTU-0457: no Hired & working on Buy & sell", () => {
  it("FTU-0457 the Buy & sell section's menu has no Hired & working item, on phone and desktop", () => {
    for (const webDesktop of [false, true]) {
      setWebDesktop(webDesktop);
      renderInbox(MIXED, false);
      expect(screen.getAllByTestId("row-name")).toHaveLength(3);
      openMenu();
      // Not vacuous: the menu is open (Select conversations is in it).
      expect(screen.getByRole("menuitem", { name: /Select conversations/ })).toBeTruthy();
      expect(screen.queryByRole("menuitemcheckbox", { name: "Hired & working" })).toBeNull();
      expect(document.body.textContent).not.toMatch(/Hired & working|Nobody is hired/);
      cleanup();
    }
  });

  it("FTU-0457 entering Buy & sell with the filter on turns it off, so every order chat shows", () => {
    setWebDesktop(false);
    const view = renderInbox(MIXED);
    openMenu();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Hired & working" }));
    expect(screen.getAllByTestId("row-name")).toHaveLength(1);
    view.rerender(
      <MemoryRouter>
        <ConversationList
          jobFilter={false}
          conversations={MIXED}
          loading={false}
          loadError={false}
          retryInbox={vi.fn()}
          userId="user-1"
          loadConversations={vi.fn(async () => {})}
          openConvo={vi.fn()}
          setDeleteConvoConfirm={vi.fn()}
          onBatchArchive={vi.fn()}
          sectionTabs={CHIPS}
        />
      </MemoryRouter>,
    );
    expect(screen.getAllByTestId("row-name")).toHaveLength(3);
    expect(document.body.textContent).not.toMatch(/Nobody is hired|hidden by Hired & working/);
  });

  it("FTU-0457 the page turns the job filter off on Declutter, Shops and Homes only", () => {
    const src = readFileSync(resolve(__dirname, "../../pages/messages/useMessageSections.tsx"), "utf8");
    expect(src).toMatch(/jobFilter: section !== "declutter" && section !== "shops" && section !== "homes",/);
    expect(readFileSync(resolve(__dirname, "../../pages/messages/Messages.tsx"), "utf8")).toMatch(/jobFilter=\{inbox\.jobFilter\}/);
  });
});

describe("FTU-0475: the older-conversations note sits under the list", () => {
  it("FTU-0475 under the last row when the window is full", () => {
    markInboxWindow(true);
    setWebDesktop(false);
    renderInbox(MIXED);
    const note = screen.getByText("Older conversations aren't shown here yet.");
    const rows = screen.getAllByTestId("row-name");
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("FTU-0475 under the no-matches line while searching, and not drawn when the window is not full", () => {
    markInboxWindow(true);
    setWebDesktop(false);
    const { container } = renderInbox(MIXED);
    fireEvent.click(screen.getByRole("button", { name: /search/i }));
    const input = container.querySelector('input[type="search"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: "zzz-nothing" } });
    const none = screen.getByText("No conversations match");
    const note = screen.getByText("Older conversations aren't shown here yet.");
    expect(none.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    markInboxWindow(false);
    renderInbox(MIXED);
    expect(screen.queryByText("Older conversations aren't shown here yet.")).toBeNull();
  });
});

describe("V-278: the strike toasts say what the notice says", () => {
  const NOTICE_FIRST = "Your message looked like a phone number, email or a plan to pay outside Louisiana Helpr. This is your first warning. A second one is your final warning.";

  it("V-278 first and final warnings: the notice's words, no em dash, no off-platform; Spanish from the dictionary", async () => {
    rpc.mockResolvedValueOnce({ data: { action: "warning" }, error: null });
    await logViolation("user-1", null, "phone", "call me 555 555 5555");
    expect(toastError.mock.calls[0][0]).toBe(NOTICE_FIRST);
    rpc.mockResolvedValueOnce({ data: { action: "final_warning" }, error: null });
    await logViolation("user-1", null, "phone", "call me 555 555 5555");
    rpc.mockResolvedValueOnce({ data: { action: "pending_ban_review" }, error: null });
    await logViolation("user-1", null, "phone", "call me 555 555 5555");
    const english = toastError.mock.calls.map((c) => String(c[0]));
    expect(english).toHaveLength(3);
    expect(english[1]).toBe(enMessages["msg.vio.final"]);
    expect(english[2]).toBe(enMessages["msg.vio.restricted"]);
    expect(enMessages["msg.vio.first"]).toBe(NOTICE_FIRST);
    for (const s of english) expect(s).not.toMatch(/—|off-platform/i);

    setLang("es");
    await ensureLangLoaded();
    try {
      toastError.mockReset();
      rpc.mockResolvedValueOnce({ data: { action: "warning" }, error: null });
      await logViolation("user-1", null, "phone", "x");
      rpc.mockResolvedValueOnce({ data: { action: "final_warning" }, error: null });
      await logViolation("user-1", null, "phone", "x");
      expect(toastError.mock.calls.map((c) => c[0])).toEqual([esMessages["msg.vio.first"], esMessages["msg.vio.final"]]);
      expect(esMessages["msg.vio.first"]).toMatch(/^Su mensaje parecía/);
      for (const k of ["msg.vio.first", "msg.vio.final", "msg.vio.restricted"] as const) expect(esMessages[k]).not.toMatch(/—/);
    } finally {
      setLang("en");
    }
  });
});

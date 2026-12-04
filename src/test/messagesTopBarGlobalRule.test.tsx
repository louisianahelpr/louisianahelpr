/**
 * Q2231 (owner, 2026-10-19): the Messages top bar follows the global rule on
 * the phone, title · notifications · profile at the far right, by wearing the
 * SAME AppTopBar every section does (no "+"). Search, the options menu and the
 * Active/All filter live in ONE slim search row under the section tabs, with
 * a single "more" menu, never as icons in the top bar. Since the compact top (owner 11-14) that slim search row IS
 * the phone top bar's one row, the bell and the photo inline on its right (src/test/compactTopRow.test.tsx). Inside the Inbox (owner 11-15) the bar is
 * titled "Inbox" with no search, and the slim search row sits under the Inbox tabs (src/test/inboxOneIconTwoTabs.test.tsx).
 *
 * @mutate src/components/messages/ConversationList.tsx | <div className="shrink-0"><AppTopBar title={listTitle} desktopGap={false} search={isWebDesktop \|\| inInbox ? undefined : phoneSearchRow} /></div> | <div className="shrink-0"><AppTopBar title={listTitle} desktopGap={false} search={isWebDesktop \|\| inInbox ? undefined : phoneSearchRow} add={{ label: "New message", path: "/messages" }} /></div>
 * @mutate src/components/messages/ConversationList.tsx |   const headerEl = phoneTopBar && !selectMode ? ( |   const headerEl = false ? (
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const list = blankComments(readFileSync(resolve(__dirname, "../components/messages/ConversationList.tsx"), "utf8"));
// The menus themselves live in InboxMenus.tsx (out of ConversationList for its size baseline).
const searchRow = blankComments(readFileSync(resolve(__dirname, "../components/messages/MessagesSearchRow.tsx"), "utf8"));
const menus = blankComments(readFileSync(resolve(__dirname, "../components/messages/InboxMenus.tsx"), "utf8"));

describe("Messages top bar = the global top bar (Q2231)", () => {
  it("on the phone the header is the shared AppTopBar titled Messages, with no +", () => {
    // Board 38 (owner, 2026-10-20): the desktop two-pane list (embedded) wears the same header.
    expect(list).toMatch(/const phoneTopBar = embedded \|\| !isWebDesktop;/);
    expect(list).toMatch(/const headerEl = phoneTopBar && !selectMode \? \(/);
    const bars = list.match(/<AppTopBar[^>]*\/>/g) ?? [];
    // desktopGap={false}: the list pane pads itself (one header row, 2026-10-21).
    expect(bars).toEqual(['<AppTopBar title={listTitle} desktopGap={false} search={isWebDesktop || inInbox ? undefined : phoneSearchRow} />']);
  });
  it("search, the Hired & working switch and the options live in the slim search row's one more menu", () => {
    const row = list.slice(list.indexOf("const phoneSearchRow"), list.indexOf("const headerEl ="));
    expect(row).toContain("<MessagesSearchRow value={searchQuery} onChange={setSearchQuery} moreMenu={moreMenu} inBar={!isWebDesktop && !inInbox} />");
    // The row itself lives in MessagesSearchRow.tsx (out of ConversationList for its size baseline, Q806).
    expect(searchRow).toContain('aria-label={t("chat.search")}');
    expect(searchRow).toContain("{moreMenu}");
    const menu = list.slice(list.indexOf("const moreMenu"), list.indexOf("const phoneSearchRow"));
    expect(menu).toContain("<MessagesMoreMenu");
    const more = menus.slice(menus.indexOf("export function MessagesMoreMenu"));
    // FTU-0457: one Hired & working switch, not the old "Any status / Active" pair under the All chip.
    expect(more).toContain("<HiredWorkingItem inboxTab={inboxTab} onTab={onTab} />");
    expect(more).not.toContain("INBOX_TAB_ORDER.map");
    expect(more).toContain("<InboxViewItems {...items} />");
    const views = menus.slice(menus.indexOf("function InboxViewItems"), menus.indexOf("export function InboxOptionsMenu"));
    for (const item of ["Select conversations", "Pinned"]) expect(views).toContain(item);
    // FTU-0457: Archived is the inbox's last chip, never a second time in this menu.
    expect(views).not.toContain("msg.viewDeleted");
  });
});

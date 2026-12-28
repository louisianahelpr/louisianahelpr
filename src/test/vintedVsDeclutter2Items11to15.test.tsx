/*
 * GUARD: Vinted vs Declutter part 2 (12-11), items 11 to 15 (owner 12-12 "Build all 17").
 *   #11 Messages has a "To do" chip for order chats whose next step is yours (a reply owed, or a paid sale to hand over).
 *   #12 The bundle picker says "Add 1 more to get N% off" on top and keeps a running total at the bottom.
 *   #13 A Declutter notice about one item shows the item's photo, and repeats about one item fold ("2 more like this").
 *   #14 Price and Condition pills sit beside Sort over the results, with one line on how we sort.
 *   #15 The bottom menu steps aside while a Declutter pay card shows.
 * Item 8 (the protection line by default) is guarded in src/components/declutter/declutterItemPage.test.tsx (F229).
 */
// @mutate src/lib/declutter/orderTalkUnread.ts | return rows.filter((r) => r.open && (!r.last_mine \|\| (r.side === "seller" && r.stage === "paid"))); | return rows.filter((r) => r.open && !r.last_mine);
// @mutate src/components/messages/messageSections.ts |   if (raw === "todo") return "todo"; |   if (raw === "todo") return "all";
// @mutate src/pages/messages/useMessageSections.tsx |       : section === "todo" && orderTalkTodo.length > 0 |       : false && orderTalkTodo.length > 0
// @mutate src/lib/declutter/bundleRequest.ts |   if (need > 0) return t("dof.ba.addMore", { n: need, percent }); |   if (need > 1) return t("dof.ba.addMore", { n: need, percent });
// @mutate src/components/declutter/DeclutterBundleRequests.tsx | data-bundle-running-total="" | data-bundle-total-gone=""
// @mutate src/components/notificationPanel/notificationPanelHelpers.tsx |     if (repeatLead) { |     if (false) {
// @mutate src/components/notificationPanel/NotificationLeading.tsx |   if (photo) { |   if (false) {
// @mutate src/components/NotificationPanelView.tsx | photo={itemPhotos.get(declutterNoticeItemId(n) ?? "")} | photo={null}
// @mutate src/components/declutter/DeclutterResultsBar.tsx | onClick={() => onFilters("condition")} | onClick={() => onFilters()}
// @mutate src/components/declutter/DeclutterResultsBar.tsx |   if (searching && (sort === "closest" \|\| sort === "newest")) keys.push("decl.how.words"); |   if (searching) keys.push("decl.how.words");
// @mutate src/components/declutter/DeclutterPayForSeller.tsx |   useDockYield(true); |   useDockYield(false);
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { orderTalksToDo } from "@/lib/declutter/orderTalkUnread";
import { coerceInboxFilter, threadsForFilter } from "@/components/messages/messageSections";
import { bundleProgressWords } from "@/lib/declutter/bundleRequest";
import { declutterNoticeItemId, foldByJob } from "@/components/notificationPanel/notificationPanelHelpers";
import { NotificationLeading } from "@/components/notificationPanel/NotificationLeading";
import { JobFoldToggle } from "@/components/notificationPanel/JobFoldToggle";
import { DeclutterResultsBar, sortHowKeys } from "@/components/declutter/DeclutterResultsBar";
import type { Notification } from "@/components/notificationPanel/types";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";
import { enNotifications } from "@/lib/i18n/enNotifications";
import { esNotifications } from "@/lib/i18n/esNotifications";
import { enDeclBrowseHow } from "@/lib/i18n/enDeclBrowseHow";
import { esDeclBrowseHow } from "@/lib/i18n/esDeclBrowseHow";

const REPO = join(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(join(REPO, p), "utf8"));

const row = (over: Partial<Parameters<typeof orderTalksToDo>[0][number]> = {}) => ({ open: true, last_mine: true, side: "buyer" as const, stage: "paid", ...over });

describe("#11 Messages: a To do chip for order chats whose next step is yours", () => {
  it("a reply owed or a paid sale to hand over is to do; your own last word, a buyer's paid order and a closed chat are not", () => {
    expect(orderTalksToDo([row({ last_mine: false })])).toHaveLength(1);
    expect(orderTalksToDo([row({ side: "seller", stage: "paid" })])).toHaveLength(1);
    expect(orderTalksToDo([row()])).toHaveLength(0);
    expect(orderTalksToDo([row({ side: "seller", stage: "handed_over" })])).toHaveLength(0);
    expect(orderTalksToDo([row({ open: false, last_mine: false })])).toHaveLength(0);
    expect(orderTalksToDo([row({ open: false, side: "seller", stage: "paid" })])).toHaveLength(0);
  });

  it("?section=todo is its own chip, lists no job threads, and lists only the to-do order chats", () => {
    expect(coerceInboxFilter("todo", [])).toBe("todo");
    expect(threadsForFilter([{ unread: 1 } as never], "todo")).toEqual([]);
    const hook = code("src/pages/messages/useMessageSections.tsx");
    expect(hook).toMatch(/hasOrderTalks \|\| section === "todo" \? \[\{ value: "todo" as const/);
    expect(hook).toMatch(/section === "todo" && orderTalkTodo\.length > 0\s*\n\s*\? \{ rows: orderTalkTodo,/);
    expect(hook).toMatch(/section !== "todo" && section !== "archived"/);
  });

  it("English and Spanish words", () => {
    for (const k of ["msg.filterTodo", "msg.filterTodoN", "msg.todoNone", "msg.todoNoneBody"] as const) {
      expect(enMessages[k]).toBeTruthy();
      expect(esMessages[k as keyof typeof esMessages]).toBeTruthy();
    }
    expect(enMessages["msg.filterTodoN"]).toBe("To do · {n}");
  });
});

describe("#12 bundle picker: progress on top, running total at the bottom", () => {
  it("says how many more reach the seller's deal, then names the deal; nothing without a deal", () => {
    expect(bundleProgressWords(1, 10)).toBe("Add 1 more to get 10% off");
    expect(bundleProgressWords(0, 15)).toBe("Add 2 more to get 15% off");
    expect(bundleProgressWords(2, 10)).toBe("This seller's deal: 10% off 2 or more");
    expect(bundleProgressWords(1, null)).toBeNull();
    expect(bundleProgressWords(1, 0)).toBeNull();
  });

  it("the picker draws the progress line above the list and the running total under it", () => {
    const src = code("src/components/declutter/DeclutterBundleRequests.tsx");
    const progress = src.indexOf("data-bundle-progress=\"\"");
    const list = src.indexOf("{choices.map((c) => (");
    const total = src.indexOf("data-bundle-running-total=\"\"");
    expect(progress).toBeGreaterThan(0);
    expect(list).toBeGreaterThan(progress);
    expect(total).toBeGreaterThan(list);
    expect(src).toMatch(/bundleCheckoutTotalCents\(pickedItems\.map\(\(p\) => p\.current_price_cents\)\)\)\}<\/span>\s*\n\s*<\/p>/);
    for (const k of ["dof.ba.addMore", "dof.ba.dealOn", "dof.ba.total", "dof.ba.totalBeforeDeal"] as const) {
      expect(enDeclOffers[k]).toBeTruthy();
      expect(esDeclOffers[k as keyof typeof esDeclOffers]).toBeTruthy();
    }
  });
});

const ITEM = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-2222-3333-4444-555555555555";
const notice = (id: string, over: Partial<Notification> = {}): Notification => ({
  id, user_id: "u", title: "New question", message: "Someone asked", type: "declutter_questions", read: false,
  link: `/declutter/item/${ITEM}`, job_id: null, actor_id: null, created_at: "2026-12-11T10:00:00Z", ...over,
});

describe("#13 Declutter notices: the item photo, and repeats folded", () => {
  it("reads the item from the notice's link", () => {
    expect(declutterNoticeItemId({ link: `/declutter/item/${ITEM}` })).toBe(ITEM);
    expect(declutterNoticeItemId({ link: `/declutter?tab=selling&still=${ITEM}` })).toBe(ITEM);
    expect(declutterNoticeItemId({ link: `/declutter?tab=selling&manage=${ITEM}&drop=1` })).toBe(ITEM);
    expect(declutterNoticeItemId({ link: `/declutter?tab=selling&order=${ITEM}` })).toBeNull();
    expect(declutterNoticeItemId({ link: `/jobs/${ITEM}` })).toBeNull();
    expect(declutterNoticeItemId({ link: null })).toBeNull();
  });

  it("three of the same notice about one item fold into one row; another item or another kind stays its own", () => {
    const rows = foldByJob([
      notice("a"), notice("b", { read: true }), notice("c"),
      notice("d", { link: `/declutter/item/${OTHER}` }),
      notice("e", { title: "The seller answered" }),
    ]);
    expect(rows.map((r) => r.n.id)).toEqual(["a", "d", "e"]);
    expect(rows[0].more.map((m) => m.id)).toEqual(["b", "c"]);
    expect(rows[0].similar).toBe(true);
  });

  it("the fold says how many more like this, and the row shows the item's photo in place of the icon", () => {
    render(<JobFoldToggle more={[notice("b", { read: true }), notice("c")]} open={false} onToggle={vi.fn()} similar />);
    expect(screen.getByRole("button", { name: "2 more like this (1 unread)" })).toBeTruthy();
    const { container } = render(<NotificationLeading n={notice("a")} face={undefined} photo="https://x.test/p.jpg" />);
    expect(container.querySelector("img[data-notif-photo]")?.getAttribute("src")).toBe("https://x.test/p.jpg");
    const panel = code("src/components/NotificationPanelView.tsx");
    expect(panel).toMatch(/const itemPhotos = useNotificationItemPhotos\(notifications\);/);
    expect(panel).toMatch(/photo=\{itemPhotos\.get\(declutterNoticeItemId\(n\) \?\? ""\)\}/);
    expect(panel).toMatch(/similar=\{similar\}/);
    expect(enNotifications["notif.fold.similar"]).toBe("{n} more like this");
    expect(esNotifications["notif.fold.similar" as keyof typeof esNotifications]).toBeTruthy();
  });
});

describe("#14 results bar: Price and Condition beside Sort, and how we sort", () => {
  it("Price and Condition open their part of the filter sheet; the line says the order, the word rank and held last", () => {
    const onFilters = vi.fn();
    render(<DeclutterResultsBar filterCount={0} onFilters={onFilters} sorts={["closest", "newest"]} sort="closest" onSort={vi.fn()} searching />);
    fireEvent.click(screen.getByRole("button", { name: "Price" }));
    fireEvent.click(screen.getByRole("button", { name: "Condition" }));
    expect(onFilters.mock.calls).toEqual([["price"], ["condition"]]);
    // DBR-12: the line is inside the Sort menu now, under the choices.
    expect(document.querySelector("[data-results-how]")).toBeNull();
    expect(sortHowKeys("closest", true).map((k) => enDeclBrowseHow[k as keyof typeof enDeclBrowseHow]).join(" ")).toBe(
      "How we sort: closest to you first. Items with your words in the title come first. Items on hold for someone else go last.",
    );
    // Price sorts do not rank by words (applyBrowseFilters), so the line never claims it.
    expect(sortHowKeys("price_low", true)).toEqual(["decl.how.price_low", "decl.how.held"]);
    expect(sortHowKeys("newest", false)).toEqual(["decl.how.newest", "decl.how.held"]);
    for (const k of ["decl.how.closest", "decl.how.newest", "decl.how.price_low", "decl.how.price_high", "decl.how.words", "decl.how.held"] as const) {
      expect(enDeclBrowseHow[k]).toBeTruthy();
      expect(esDeclBrowseHow[k]).toBeTruthy();
    }
    expect(code("src/components/dashboard/FilterSheet.tsx")).toMatch(/data-filter-section=\{sectionKey\}/);
  });
});

describe("#15 a quiet checkout: the bottom menu steps aside while a pay card shows", () => {
  it("PayForSeller holds the dock aside for as long as it is mounted", () => {
    const src = code("src/components/declutter/DeclutterPayForSeller.tsx");
    const start = src.indexOf("function PayForSeller(");
    expect(start).toBeGreaterThan(0);
    const body = src.slice(start, src.indexOf("\n}\n", start));
    expect(body).toMatch(/\n {2}useDockYield\(true\);/);
  });
});

/**
 * Fix queue 12-03, packet Q5-153 (Messages and notifications, Low polish findings from the first-time-user audit).
 *
 * @mutate src/components/ChatPresence.tsx |   if (!isOnline) return null; |   if (isOnline) return null;
 * @mutate src/components/NotificationPanelView.tsx |                                   aria-hidden="true"\n                                  className="w-2 h-2 rounded-full flex-shrink-0" |                                   role="status"\n                                  className="w-2 h-2 rounded-full flex-shrink-0"
 * @mutate src/components/notificationPreferences/constants.tsx | icon: <Megaphone className="w-3.5 h-3.5" />, group: "News", noPushSwitch: true }, | icon: <Megaphone className="w-3.5 h-3.5" />, group: "Account", noPushSwitch: true },
 * @mutate src/components/inbox/InboxButton.tsx |   const badge = here ? 0 : total; |   if (here) return null;\n  const badge = total;
 * @mutate src/components/messages/HiddenUnreadBar.tsx | t("msg.hiddenUnreadN", { n: count }) | `${count} unread conversations aren't in Active`
 * @mutate src/components/messages/useConversationListState.ts | toast(t("msg.selectCap", { n: MAX_SELECT })); | toast(`You can select up to ${MAX_SELECT} conversations.`);
 * @mutate src/components/messages/chatView/DealCard.tsx | onClick={() => setShowProgress(false)} | onClick={() => setShowProgress(true)}
 * @mutate src/components/notificationPanel/NotificationLeading.tsx |       className="shrink-0 w-10 h-10 flex | className="shrink-0 w-5 h-5 mt-0.5 flex
 * @mutate src/lib/i18n/enNotifPrefs.ts |   "np.tr.inbox": "your Inbox", |   "np.tr.inbox": "the bell icon",
 * @mutate src/pages/messages/messagesData/loadConversations.ts | threadTitles.get(v.jobId) \|\| "Untitled job", | threadTitles.get(v.jobId) \|\| "a job",
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { blankComments } from "../helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { OnlineIndicator } from "@/components/ChatPresence";
import { HiddenUnreadBar } from "@/components/messages/HiddenUnreadBar";
import { rows } from "@/components/notificationPreferences/constants";
import { timeAgo } from "@/components/notificationPanel/notificationPanelHelpers";
import { emailSkipCopy } from "@/components/notificationPreferences/testNotificationCopy";

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));

afterEach(cleanup);

describe("Q5-153", () => {
  it("is not vacuous", () => {
    expect(read("src/components/NotificationPanelView.tsx").length).toBeGreaterThan(20000);
    expect(rows.length).toBeGreaterThan(10);
  });

  it("FTU-0482: a green dot named Online now while online, nothing while away", () => {
    render(<OnlineIndicator isOnline />);
    const dot = screen.getByRole("img", { name: "Online now" });
    expect(dot.getAttribute("style")).toContain("--success");
    cleanup();
    const { container } = render(<OnlineIndicator isOnline={false} />);
    expect(container.innerHTML).toBe("");
    expect(es["msg.onlineNow"]).toBe("En línea ahora");
  });

  it("FTU-0508: the unread dot is no live region; the row title says Unread for screen readers", () => {
    const panel = read("src/components/NotificationPanelView.tsx");
    const dotAt = panel.indexOf('data-notif-unread-dot=""');
    expect(dotAt).toBeGreaterThan(-1);
    const dot = panel.slice(dotAt, panel.indexOf("/>", dotAt));
    expect(dot).toContain('aria-hidden="true"');
    expect(dot).not.toContain('role="status"');
    expect(panel).toContain('{!n.read && <span className="sr-only">{t("notif.unreadDot")}, </span>}');
    // V-282 (Q3-46): the title renders through sayTitle(n); the sr-only span must still come first.
    expect(panel.indexOf("{sayTitle(n)}")).toBeGreaterThan(-1);
    expect(panel.indexOf('<span className="sr-only">{t("notif.unreadDot")}')).toBeLessThan(panel.indexOf("{sayTitle(n)}"));
  });

  it("FTU-0507: marketing rows sit under News; poster rows sit inside the Jobs group", () => {
    const group = (k: string) => rows.find((r) => r.key === k)?.group;
    expect(group("promotions")).toBe("News");
    expect(group("giveaway_reminders")).toBe("News");
    expect(group("reviews")).toBe("Account");
    expect(en["np.g.News"]).toBe("News");
    expect(es["np.g.News"]).toBe("Novedades");
    // V-358 review (Q3-16): the main rows moved to MainRowGroups.tsx, which NotificationPreferences draws.
    expect(read("src/components/NotificationPreferences.tsx")).toContain("<MainRowGroups ");
    const prefs = read("src/components/notificationPreferences/MainRowGroups.tsx");
    const offers = prefs.indexOf('if (item.key === "new_offers") return (');
    const progress = prefs.indexOf('if (item.key === "work_status") return (');
    const end = prefs.indexOf("return item.key !== \"messages\"", progress);
    expect(offers).toBeGreaterThan(-1);
    expect(progress).toBeGreaterThan(offers);
    expect(prefs.slice(offers, progress)).toContain("<QuoteRemindersRow");
    expect(prefs.slice(progress, end)).toContain("<SavedHelprNudgeCard");
    expect(prefs.match(/<QuoteRemindersRow\b/g)).toHaveLength(1);
    expect(prefs.match(/<SavedHelprNudgeCard\b/g)).toHaveLength(1);
  });

  it("FTU-0192: on /messages the Inbox icon stays, lit, as the you-are-here mark, with no badge", () => {
    const btn = read("src/components/inbox/InboxButton.tsx");
    expect(btn).not.toMatch(/if \(here\) return null/);
    expect(btn).toContain("const badge = here ? 0 : total;");
    expect(btn).toContain('aria-current={here ? "page" : undefined}');
    expect(btn).toContain('here ? "text-[hsl(var(--bark))]"');
    expect(btn).toContain("{badge > 0 && (");
  });

  it("FTU-0477: the hidden-unread bar names the Active filter, no dash, in both languages", () => {
    render(<HiddenUnreadBar count={1} />);
    expect(screen.getByText("1 unread conversation is hidden by the Hired & working filter. Show all")).toBeTruthy();
    cleanup();
    render(<HiddenUnreadBar count={3} />);
    expect(screen.getByText("3 unread conversations are hidden by the Hired & working filter. Show all")).toBeTruthy();
    expect(es["msg.hiddenUnreadN"]).toContain("{n}");
    expect(es["msg.hiddenUnread1"]).toMatch(/filtro Contratadas y en curso/);
    expect(read("src/components/messages/HiddenUnreadBar.tsx")).not.toMatch(/isn't in active|—/);
  });

  it("FTU-0480: select mode says the 3-conversation cap up front, and the cap toast is a t() key", () => {
    expect(en["msg.tapToSelect"]).toBe("Tap up to 3 conversations");
    expect(es["msg.tapToSelect"]).toBe("Toque hasta 3 conversaciones");
    expect(en["msg.selectCap"]).toBe("You can select up to {n} conversations.");
    const state = read("src/components/messages/useConversationListState.ts");
    expect(state).toContain('toast(t("msg.selectCap", { n: MAX_SELECT }));');
    expect(state).not.toContain("You can select up to");
  });

  it("FTU-0481: the search hint promises only what it searches (names and jobs)", () => {
    expect(en["chat.searchHint"]).toBe("Search names and jobs");
    expect(es["chat.searchHint"]).toBe("Buscar nombres y trabajos");
  });

  it("FTU-0485: the deal card's progress folds back, with Hide progress and aria-expanded", () => {
    const card = read("src/components/messages/chatView/DealCard.tsx");
    const at = card.indexOf('data-deal-collapse=""');
    expect(at).toBeGreaterThan(-1);
    const btn = card.slice(at, card.indexOf("</Button>", at));
    expect(btn).toContain("aria-expanded");
    expect(btn).toContain("onClick={() => setShowProgress(false)}");
    expect(btn).toContain('{t("cp.hideProgress")}');
    expect(btn).toContain("<ChevronUp");
    expect(card).toContain("const folded = canFold && !showProgress;");
    expect(en["cp.hideProgress"]).toBe("Hide progress");
    expect(es["cp.hideProgress"]).toBe("Ocultar el progreso");
  });

  it("FTU-0505: type icons sit in the same 40px box as faces; 12px day header; a short date from a week on", () => {
    const leading = read("src/components/notificationPanel/NotificationLeading.tsx");
    expect(leading).toContain('className="shrink-0 w-10 h-10 flex items-center justify-center [&>svg]:h-[18px] [&>svg]:w-[18px]"');
    expect(leading).not.toContain("w-5 h-5");
    const panel = read("src/components/NotificationPanelView.tsx");
    const day = panel.slice(panel.lastIndexOf('className="', panel.indexOf('data-notif-day=""')), panel.indexOf('data-notif-day=""'));
    expect(day).toContain("text-ds-12");
    expect(day).not.toContain("text-ds-10");
    expect(timeAgo(new Date(Date.now() - 3 * 86_400_000).toISOString())).toBe("3d ago");
    const old = new Date(Date.now() - 20 * 86_400_000);
    const want = old.toLocaleDateString("en-US", old.getFullYear() === new Date().getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" });
    expect(timeAgo(old.toISOString())).toBe(want);
    expect(timeAgo(old.toISOString())).not.toMatch(/ago/);
  });

  it("FTU-0503: test send and settings copy say your Inbox, name the real switch, and drop the jargon", () => {
    const send = read("src/components/notificationPreferences/useSendTestPush.ts");
    // FTU-0502 (Q3-16): the words moved into enNotifPrefs.ts / esNotifPrefs.ts.
    expect(send).toContain('landed.push(t("np.tr.inbox"));');
    expect(send).toContain('confirmConsequential(t("np.tr.sentPlain"));');
    expect(en["np.tr.inbox"]).toBe("your Inbox");
    expect(en["np.tr.sentPlain"]).toBe("Test sent. Check your Inbox and your email.");
    expect(send).not.toMatch(/bell icon/);
    expect(emailSkipCopy({ status: "skipped", reason: "email_disabled", pref_column: "email_enabled" } as Parameters<typeof emailSkipCopy>[0]))
      .toBe("the Email switch on the All notifications row is off");
    expect(en["np.test.none"]).toBe("Push isn't on yet, so the test comes by email and to your Inbox.");
    expect(es["np.test.none"]).toMatch(/Buzón/);
    expect(en["np.d.admin_activity"]).toContain("Always in your Inbox");
    expect(es["np.d.admin_activity"]).toContain("su Buzón");
    for (const f of ["src/components/notificationPreferences/ShopsNotificationGroup.tsx", "src/components/notificationPreferences/AdminActivityNotificationGroup.tsx", "src/components/notificationPreferences/constants.tsx"]) {
      expect(read(f), f).not.toMatch(/bell icon|in the bell/);
    }
  });

  it("FTU-0484: 'Untitled job' fallback, one spelling of the team name, a plain 12px archive note", () => {
    const load = read("src/pages/messages/messagesData/loadConversations.ts");
    expect(load.match(/\|\| "Untitled job",/g)).toHaveLength(2);
    expect(load).not.toContain('"a job"');
    const row = read("src/components/messages/ConversationRow.tsx");
    expect(row).toContain("Louisiana Helpr Team\n");
    expect(row).not.toContain("Louisiana Helpr team");
    expect(en["msg.hiddenNote"]).toBe("Archived conversations stay here until you restore them or a new message brings them back.");
    expect(es["msg.hiddenNote"]).not.toMatch(/antiguas/);
    const header = read("src/components/messages/ConversationListHeader.tsx");
    const note = header.slice(header.lastIndexOf("<p", header.indexOf('{t("msg.hiddenNote")}')), header.indexOf('{t("msg.hiddenNote")}'));
    expect(note).toContain("text-ds-12");
  });
});

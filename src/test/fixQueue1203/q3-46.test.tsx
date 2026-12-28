/**
 * Fix queue 1203, packet Q3-46: Messages and notifications.
 *
 * FTU-0452: the blocked-number dialog no longer promises that Helpr texts each person's contact details (fixed on the
 * train by JOB-536; confirmed here). V-256: Messages with nothing to list says how many notifications wait and opens
 * them. V-259: the status chips are coloured by meaning. V-281: rows that need action get a button. V-282: the English
 * list shows notices in everyday words. FTU-0456: a tapped "Message" draws the opening chat, never the empty inbox.
 * V-254 was already fixed on the train (JOB-546) and is not re-tested here.
 *
 * Each test imports what it checks inside the test, so one missing piece fails only its own finding.
 *
 * @mutate src/components/messages/messageStatusChip.ts |   disputed: DISPUTE_CHIP, |   disputed: MESSAGE_STATUS_CHIP,
 * @mutate src/components/messages/ConversationRow.tsx | const palette = messageStatusChipFor(s); | const palette = MESSAGE_STATUS_CHIP;
 * @mutate src/components/notificationPanel/quickActions.ts | if (/choose your pickup time/i.test(n.message)) { | if (false) {
 * @mutate src/components/notificationPanel/notificationPanelHelpers.tsx |   [/\bYour Helpr is paid\b/g, "The person who did your job gets paid"], |
 * @mutate src/components/NotificationPanelView.tsx | noticeInSpanish(text, isMessage) : plainNoticeWords(text)) | noticeInSpanish(text, isMessage) : text)
 * @mutate src/components/messages/NotificationsWaitingNote.tsx |   if (notifications <= 0) return null; |   return null;
 * @mutate src/components/messages/ConversationListBody.tsx |               <NotificationsWaitingNote userId={userId} /> |               
 * @mutate src/pages/messages/Messages.tsx | ) : !chatEl ? ( | ) : !activeConvo ? (
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(root, p), "utf8");

const counts = vi.hoisted(() => ({ notifications: 0 }));
vi.mock("@/components/inbox/useInboxCounts", () => ({
  useInboxCounts: () => ({ messages: 0, notifications: counts.notifications, total: counts.notifications }),
}));

describe("Q3-46 messages and notifications", () => {
  it("FTU-0452: the contact-details dialog promises no text message and no later unlock", async () => {
    const { violationTitle } = await import("@/components/richMessageInput/ViolationDialog");
    expect(violationTitle(["phone_number"])).not.toMatch(/private for now/i);
    const en = (await import("@/lib/i18n/enMessages")).enMessages as Record<string, string>;
    const lines = Object.entries(en).filter(([k]) => k.startsWith("msg.vd.") && k !== "msg.vd.titlePrivate").map(([, v]) => v);
    expect(lines.length).toBeGreaterThan(10);
    for (const v of lines) expect(v).not.toMatch(/texts the other person|contact details automatically/i);
    expect(src("src/components/richMessageInput/ViolationDialog.tsx")).not.toMatch(/texts the other person/i);
  });

  it("V-259: status chips are coloured by meaning (done green, going amber, dispute red, over grey)", async () => {
    const { messageStatusChipFor, MESSAGE_STATUS_CHIP } = await import("@/components/messages/messageStatusChip");
    // Review fix: the meaning sits in the background tint; done/going words stay on the neutral ink so the olive
    // unread mark stays 60+ RGB from the chip text (unreadRowIsLegible.test.tsx guards that distance).
    expect(messageStatusChipFor("completed").bg).toContain("--success-ink");
    expect(messageStatusChipFor("paid").bg).toContain("--success-ink");
    for (const s of ["open", "in_progress", "revision_requested"]) expect(messageStatusChipFor(s).bg).toContain("--amber-tint");
    for (const s of ["completed", "open", "in_progress"]) expect(messageStatusChipFor(s).text).toBe(MESSAGE_STATUS_CHIP.text);
    expect(messageStatusChipFor("disputed").text).toContain("--alert-ink");
    expect(messageStatusChipFor("disputed").bg).toContain("--alert-ink");
    // Each meaning has its own tint, distinct from the grey "over" chip.
    const tints = new Set(["completed", "open", "disputed", "cancelled"].map((s) => messageStatusChipFor(s).bg));
    expect(tints.size).toBe(4);
    expect(messageStatusChipFor("cancelled")).toBe(MESSAGE_STATUS_CHIP);
    expect(messageStatusChipFor(null)).toBe(MESSAGE_STATUS_CHIP);
    // Never rust (money only) and never the bare alert fill as text.
    for (const s of ["completed", "open", "disputed"]) expect(messageStatusChipFor(s).text).not.toMatch(/sienna|rust|--alert\)/);
    // The inbox row, the chat header and the order chat row all use it.
    expect(src("src/components/messages/ConversationRow.tsx")).toContain("messageStatusChipFor(s)");
    expect(src("src/components/messages/ChatHeader.tsx")).toContain("messageStatusChipFor(status)");
    expect(src("src/components/messages/DeclutterOrderTalkInbox.tsx")).toContain("messageStatusChipFor(row.stage)");
  });

  it("V-281: a pickup-time row and a payout-setup row each get a real button", async () => {
    const { quickActionFor } = await import("@/components/notificationPanel/quickActions");
    const pickup = quickActionFor(
      { type: "declutter_sales", title: "Payment received", message: "You paid $30. Next: choose your pickup time in Buying.", job_id: null },
      () => "/declutter?tab=buying",
    );
    expect(src("src/components/NotificationPanelView.tsx")).toContain('action.label === CHOOSE_PICKUP_LABEL ? t("notif.choosePickup") : action.label === SET_UP_PAYOUTS_LABEL ? t("notif.setUpPayouts")');
    expect(pickup).toEqual({ label: "Choose pickup time", href: "/declutter?tab=buying" });
    for (const title of ["Finish payout setup to get paid", "Set up payouts again to get paid", "Finish with Stripe to get paid", "Add your bank again to get paid", "Add your bank to get your $30"]) {
      const a = quickActionFor({ type: "payment", title, message: "$30 is waiting for you.", job_id: null }, () => "/profile?tab=earnings");
      expect(a).toEqual({ label: "Add your bank", href: "/profile?tab=earnings" });
    }
    // A plain row still gets none.
    expect(quickActionFor({ type: "message", title: "New message", message: "Hi", job_id: null }, () => "/messages")).toBeNull();
    const es = (await import("@/lib/i18n/esNotifications")).esNotifications as Record<string, string>;
    expect(es["notif.choosePickup"]).toBeTruthy();
    expect(es["notif.setUpPayouts"]).toBeTruthy();
  });

  it("V-282: the English notification list reads in everyday words", async () => {
    const { plainNoticeWords } = await import("@/components/notificationPanel/notificationPanelHelpers");
    expect(plainNoticeWords('Thanks for approving "Mow". Your Helpr is paid Fri, Dec 4.')).toBe(
      'Thanks for approving "Mow". The person who did your job gets paid Fri, Dec 4.',
    );
    expect(plainNoticeWords('Nobody was hired for "Mow", so the hold on your card was released. Your card was not charged.')).toBe(
      'Nobody was hired for "Mow", so the money we set aside on your card is back with you. Your card was not charged.',
    );
    expect(plainNoticeWords("None of the seller's pickup times were open, so the order is cancelled. You get no strike.")).toMatch(/No penalty\.$/);
    expect(plainNoticeWords("Pickup Sat 11/2, 3–5 PM · porch.")).toBe("Pickup Sat 11/2, 3–5 PM · Porch pickup.");
    expect(plainNoticeWords("Finish payout setup in your profile's Earnings tab and we send it.")).toBe("Finish payout setup in You › Money and we send it.");
    expect(plainNoticeWords("Something else entirely.")).toBe("Something else entirely.");
    expect(src("src/components/NotificationPanelView.tsx")).toContain('lang === "es" ? noticeInSpanish(text, isMessage) : plainNoticeWords(text)');
  });

  it("V-282 review: 'and you get no strike.' mid-sentence reads as one sentence (real stored Declutter notices)", async () => {
    const { plainNoticeWords } = await import("@/components/notificationPanel/notificationPanelHelpers");
    expect(plainNoticeWords('Checkout for "Lamp" closed. You were not charged and you get no strike.')).toBe(
      'Checkout for "Lamp" closed. You were not charged and there\'s no penalty.',
    );
    expect(plainNoticeWords('The giver cancelled your claim on "Lamp". Nothing was charged and you get no strike.')).toBe(
      'The giver cancelled your claim on "Lamp". Nothing was charged and there\'s no penalty.',
    );
    expect(plainNoticeWords('You didn\'t pay for "Lamp" in time, so it went back up for sale. You were not charged and you get no strike.')).toBe(
      'You didn\'t pay for "Lamp" in time, so it went back up for sale. You were not charged and there\'s no penalty.',
    );
    expect(plainNoticeWords("None of the seller's pickup times were open, so the order is cancelled. You get no strike.")).toBe(
      "None of the seller's pickup times were open, so the order is cancelled. No penalty.",
    );
  });

  it("V-282 review: 'Time ran out to pay' only when the buyer really ran out of time", async () => {
    const { plainNoticeTitle, plainNoticeWords } = await import("@/components/notificationPanel/notificationPanelHelpers");
    expect(plainNoticeTitle("Checkout closed", 'You didn\'t pay for "Lamp" in time, so it went back up for sale. You were not charged and you get no strike.')).toBe("Time ran out to pay");
    expect(plainNoticeTitle("Checkout closed", 'You didn\'t pay for "Lamp" within 48 hours, so it went back up for sale.')).toBe("Time ran out to pay");
    // Row 62: the switch was turned off for this buyer mid-sale; they did not run out of time.
    expect(plainNoticeTitle("Checkout closed", 'Checkout for "Lamp" closed. You were not charged and you get no strike.')).toBe("Checkout closed");
    expect(plainNoticeWords("Checkout closed")).toBe("Checkout closed");
    expect(plainNoticeTitle("Your Helpr is paid", "x")).toBe("The person who did your job gets paid");
    expect(src("src/components/NotificationPanelView.tsx")).toContain("plainNoticeTitle(n.title, n.message)");
  });

  it("V-282 review: the pickup-time nudge drops 'in Buying' with or without a deadline", async () => {
    const { plainNoticeWords } = await import("@/components/notificationPanel/notificationPanelHelpers");
    expect(plainNoticeWords("Paid. Next: choose your pickup time in Buying.")).toBe("Paid. Next: choose your pickup time.");
    expect(plainNoticeWords("Paid. Next: choose your pickup time in Buying, by Sat 12/5, 9:50 PM.")).toBe(
      "Paid. Next: choose your pickup time, by Sat 12/5, 9:50 PM.",
    );
  });

  it("V-256: Messages with nothing to list says how many notifications wait and opens them", async () => {
    const { NotificationsWaitingNote } = await import("@/components/messages/NotificationsWaitingNote");
    let path = "";
    const Where = () => { path = useLocation().pathname + useLocation().search; return null; };
    counts.notifications = 0;
    const { unmount } = render(<MemoryRouter><NotificationsWaitingNote userId="u1" /></MemoryRouter>);
    expect(screen.queryByTestId("messages-notifications-waiting")).toBeNull();
    unmount();
    counts.notifications = 16;
    render(
      <MemoryRouter initialEntries={["/messages"]}>
        <Routes><Route path="*" element={<><NotificationsWaitingNote userId="u1" /><Where /></>} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("You have 16 new notifications.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See notifications" }));
    expect(path).toBe("/messages?tab=notifications");
    // It sits above the inbox's empty states.
    expect(src("src/components/messages/ConversationListBody.tsx")).toContain("<NotificationsWaitingNote userId={userId} />");
    const es = (await import("@/lib/i18n/esMessages")).esMessages as Record<string, string>;
    expect(es["msg.notifWaitingN"]).toContain("{n}");
  });

  it("FTU-0456: while a tapped Message link opens its thread, the chat placeholder shows, not the inbox", async () => {
    const { ChatOpeningPane } = await import("@/components/messages/chatView/ChatOpeningPane");
    render(<MemoryRouter><ChatOpeningPane embedded /></MemoryRouter>);
    expect(screen.getByTestId("chat-opening")).toBeTruthy();
    const m = src("src/pages/messages/Messages.tsx");
    expect(m).toContain("deepLinkJobId && deepLinkUserId && !deepLinkSettled && !loadError ? <ChatOpeningPane embedded={twoPane} />");
    // The one-pane layout shows the list only when there is no chat (or opening chat) to show.
    expect(m).toContain(") : !chatEl ? (");
  });
});

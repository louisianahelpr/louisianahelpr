/**
 * Visual audit 12-3, lane vis-03 (fix run 12-16): Inbox notifications, the chat thread, the payment return page, the
 * tip page, You and Money. One guard per finding id.
 * @mutate src/lib/i18n/enNotifications.ts | "notif.more": "Read more" | "notif.more": "More"
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";
import { plainNoticeTitle, plainNoticeWords } from "@/components/notificationPanel/notificationPanelHelpers";
import { JobFoldToggle } from "@/components/notificationPanel/JobFoldToggle";
import { NotificationListEmpty } from "@/components/notificationPanel/NotificationListStates";
import type { Notification } from "@/components/notificationPanel/types";
import { enNotifications } from "@/lib/i18n/enNotifications";
import { esNotifications } from "@/lib/i18n/esNotifications";
import { threadStartAt } from "@/components/messages/chatView/ChatIntroLine";
import { enMessages } from "@/lib/i18n/enMessages";
import { splitDontPayAgain } from "@/pages/post-job/paymentReturnCopy";
import { ContactSupportButton } from "@/pages/post-job/ContactSupportButton";
import { YouMenuList } from "@/components/profile/profileLanding/YouMenu";
import { enAccount } from "@/lib/i18n/enAccount";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";

vi.mock("@/pages/info/SupportAi", () => ({ askSupportAiOutcome: async () => ({ answer: null, unreachable: false }) }));
import { MoneyHelp } from "@/components/money/MoneyHelp";

const src = (p: string) => blankComments(readFileSync(resolve(__dirname, "..", p), "utf8"));

afterEach(cleanup);

describe("Inbox: notifications", () => {
  it("V-278: the contact-scan warning says what happened and that it is the first warning, in everyday words", () => {
    const hidden = "Your message was hidden from the other person because it looked like contact info or taking the job off-platform. This is a warning; a second one is a final warning.";
    expect(plainNoticeTitle("Warning: keep it on Helpr", hidden)).toBe("We hid a message (first warning)");
    // Rows written before 12-26 (MSG-11).
    expect(plainNoticeTitle("Warning — keep it on Helpr", hidden)).toBe("We hid a message (first warning)");
    expect(plainNoticeTitle("Warning — keep it on Helpr", "That message was blocked for sharing contact info or taking the job off-platform. This is a warning; a second one is a final warning.")).toBe("We blocked a message (first warning)");
    const words = plainNoticeWords(hidden);
    expect(words).not.toMatch(/off-platform|This is a warning;/);
    expect(words).toContain("a phone number, an email or a plan to pay outside Louisiana Helpr");
    expect(words).toContain("This is your first warning. A second one is a final warning.");
  });

  it("V-285 / V-287: 'Read more', and the page note has no raw totals", () => {
    expect(enNotifications["notif.more"]).toBe("Read more");
    expect(enNotifications["notif.showingNewest"]).not.toContain("{unread}");
    expect(enNotifications["notif.showingNewest"]).toBe("Showing your {count} most recent updates. Mark all read also clears older ones.");
    expect(src("components/notificationPanel/NotificationMessage.tsx")).toContain("text-ds-14 font-semibold");
  });

  it("V-286: the fold says 'Show 1 earlier update', not '1 more on this job (1 unread)'", () => {
    const n = (id: string, read: boolean) => ({ id, read }) as unknown as Notification;
    render(<JobFoldToggle more={[n("a", false)]} open={false} onToggle={() => {}} />);
    expect(screen.getByRole("button").textContent).toBe("Show 1 earlier update (unread)");
    cleanup();
    render(<JobFoldToggle more={[n("a", true), n("b", false)]} open={false} onToggle={() => {}} />);
    expect(screen.getByRole("button").textContent).toBe("Show 2 earlier updates (1 unread)");
    expect(esNotifications["notif.fold.moreOne"]).toBe("Ver 1 novedad anterior");
  });

  it("V-289: the Inbox page's empty Notifications tab draws the shared EmptyState with a real button", () => {
    const onOpenSettings = vi.fn();
    render(<NotificationListEmpty inline unreadOnly={false} onShowAll={() => {}} onOpenSettings={onOpenSettings} />);
    expect(document.querySelector('[data-empty-state="bare"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Notification settings" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("V-291: the phone-alerts ask heads the Inbox list, in plain words, never only a link under the whole list", () => {
    const view = src("components/NotificationPanelView.tsx");
    expect(view).toContain('data-notif-push-card=""');
    expect(view).toMatch(/\{inlinePushCard\}\s*<\/>\s*\) : undefined;/);
    expect(view).not.toContain("{inline && pushRow}");
    expect(enNotifications["notif.turnOnPush"]).toBe("Turn on phone alerts");
  });

  // Messages audit 12-27: the button asks the browser it is tapped in, so "phone" was untrue at a desk.
  it("MNO-29: on a computer the ask names this computer and says how the phone gets alerts", () => {
    const view = src("components/NotificationPanelView.tsx");
    expect(view).toContain('const turnOnWords = isWebDesktop ? t("notif.turnOnPushHere") : t("notif.turnOnPush");');
    // Alerts turned off in the iPhone's Settings come first (IPH-12); then the computer's words, then the phone's.
    expect(view).toContain('{pushBlocked ? t("notif.pushOffHere") : isWebDesktop ? t("notif.pushWhyHere") : t("notif.pushWhy")}');
    expect(view.match(/pushBlocked \? t\("(?:core\.openSettings|notif\.pushOffRow)"\) : turnOnWords\}/g)?.length).toBe(2);
    expect(enNotifications["notif.turnOnPushHere"]).toBe("Turn on alerts on this computer");
    expect(enNotifications["notif.pushWhyHere"]).toMatch(/For your phone, open the app/);
  });
});

describe("Inbox: the chat thread", () => {
  it("V-274: the card's details line starts at the title's left edge", () => {
    expect(src("components/messages/chatView/DealCard.tsx")).toContain('className="-mt-2 pl-14 font-sans text-ds-12 text-muted-foreground" data-deal-meta=""');
  });

  it("V-275: 'started' is never later than the first row drawn; the application box names the applicant", () => {
    expect(threadStartAt("2026-12-01T10:00:00Z", "2026-10-12T18:00:00Z")).toBe("2026-10-12T18:00:00Z");
    expect(threadStartAt("2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z")).toBe("2026-12-01T10:00:00Z");
    expect(threadStartAt("2026-12-01T10:00:00Z", undefined)).toBe("2026-12-01T10:00:00Z");
    expect(src("components/messages/ChatView.tsx")).toContain("firstAt={threadStartAt(messages[0].created_at, timeline[0]?.at)}");
    expect(enMessages["msg.dc.nameApplication"]).toBe("{name}'s note when they applied");
    expect(src("components/messages/chatView/ApplicationNoteCard.tsx")).toContain('t("msg.dc.nameApplication", { name: who })');
  });

  it("V-276 / V-277: reactions are 14px emoji; a quote names the sender", () => {
    const bubble = src("components/messages/MessageBubble.tsx");
    expect(bubble).toContain("rounded-full px-1.5 py-0.5 text-ds-14 leading-none");
    expect(bubble).not.toMatch(/\{replyParent\.mine \? t\("msg\.you"\) : t\("msg\.them"\)\}/);
    expect(bubble).toContain("activeConvo?.otherUserName?.trim() ? activeConvo.otherUserName.trim() : t(\"msg.them\")");
  });
});

describe("Payment return and tip pages", () => {
  it("V-294: Contact support is an outlined button with when we answer", () => {
    render(<MemoryRouter><ContactSupportButton /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Contact support" })).toBeTruthy();
    expect(screen.getByText("We usually answer within a few hours.")).toBeTruthy();
    expect(src("pages/post-job/ContactSupportButton.tsx")).toContain('variant="outline"');
  });

  it("V-296: 'Please don't pay again.' is split out to its own bold line; the body is 15px", () => {
    expect(splitDontPayAgain("Not sure yet. Please don't pay again. Check below.")).toEqual({ lead: "Please don't pay again.", rest: "Not sure yet. Check below." });
    expect(splitDontPayAgain("Nothing to split.")).toEqual({ lead: null, rest: "Nothing to split." });
    expect(splitDontPayAgain("Uno. Por favor no pague otra vez. Dos.").lead).toBe("Por favor no pague otra vez.");
    // JOB-03 moved the return body (and UnknownBody) into PaymentReturnBody; the 15px wrapper stays on the page.
    expect(src("pages/post-job/PaymentReturnBody.tsx")).toContain("<UnknownBody body={unknownBody} />");
    expect(src("pages/post-job/PaymentSuccess.tsx")).toContain('className="font-sans text-ds-15 leading-relaxed"');
  });

  it("V-299 / V-300: the missing-tip line is 16px and never says 'isn't yours to see'", () => {
    const tip = src("pages/tips/TipMoment.tsx");
    expect(tip).not.toContain("isn't yours to see");
    expect(tip).toContain('wordInLang("mny.tip.notFoundBody"');
    expect(tip).toContain('className="text-ds-16"');
    expect(enMoneyPages["mny.tip.notFoundBody"]).toMatch(/^This link may be old, or it belongs to a different account\./);
  });
});

describe("You and Money", () => {
  it("V-305 / V-306: Money says what it holds when nothing is coming; every row ends in a chevron", () => {
    render(<YouMenuList captions={{ earnings: null }} onSelect={() => {}} />);
    const money = document.querySelector('[data-you-caption="earnings"]') as HTMLElement;
    expect(money.textContent).toBe("Earnings, payouts and cards");
    expect(money.style.color).toBe("");
    expect(money.className).toContain("[.web-desktop_&]:text-left");
    expect(document.querySelectorAll("[data-you-chevron]").length).toBe(4);
  });

  it("V-307: no photo draws a camera badge and asks for a photo", () => {
    const card = src("components/profile/profileLanding/YouCard.tsx");
    expect(card).toContain('data-testid="you-card-camera"');
    expect(card).toContain("onClick={needsPhoto ? openEdit : open}");
    expect(card).toContain('t("yp.you.addPhoto")');
  });

  it("V-325: the profile link row says what it is", () => {
    expect(enAccount["acct.linkNone"]).toBe("See and share the page others see about you");
  });

  it("V-312: 'How does this work?' is a tappable row like Receipts", () => {
    render(<MemoryRouter><MoneyHelp /></MemoryRouter>);
    const row = screen.getByRole("button", { name: /^How does this work\?/ });
    expect(row.textContent).toContain("Payments, payouts and refunds, in plain words");
    expect(row.querySelector("svg")).not.toBeNull();
  });

  it("V-313 / V-315 / V-316: no 'amounts owed'; the period switch is the quiet one; tips say they are extra", () => {
    expect(enMoneyPages["mny.receiptsSub"]).toBe("What you paid and your tax forms");
    expect(src("components/profile/earningsTab/EarningsRangeToggle.tsx")).toContain('tone="quiet"');
    expect(src("components/profile/earningsTab/MoneyViewSwitcher.tsx")).toContain('labelSize="md"');
    expect(enMoneyPages["mny.inTipsOne"]).toBe("extra in tips · 1 tip");
  });
});

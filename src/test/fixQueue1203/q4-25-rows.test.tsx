/**
 * Fix queue 1203, packet Q4-25, third review (12-09): the poster's deal card price, the notification row's time and
 * the inbox row's line 1.
 *
 * V-270: the poster's chat job card showed a bare bold "$110" with no payment state and no Completed tag. Under the
 * price there is one short line read from payment_status ("Paid", "Refunded", "Your price") and a green Completed tag
 * on a completed job. Still no "held safely" line (owner 11-01, A3-87).
 * V-283 (the rest): the time sat in its own column at the end of the notice title's row, so phone titles wrapped. It
 * is handed to NotificationMessage and drawn on the line under the text, beside More.
 * V-258 (the rest): the status chip sat on line 1 beside the title, so phone titles were cut to about 15 letters. Line
 * 1 is the title and the time; the chip is on line 2 with the name and role (the pin stays by the time, Q1090).
 *
 * @mutate src/components/messages/chatView/PosterDealPrice.tsx |       <p data-deal-pay-state="" className="font-sans text-ds-12" style={{ color: "hsl(var(--muted-foreground))" }}>{pay}</p> |
 * @mutate src/components/messages/chatView/PosterDealPrice.tsx |   const done = status === "completed"; |   const done = false;
 * @mutate src/components/messages/chatView/DealCard.tsx |           <PosterDealPrice budget={job.budget} status={job.status} paymentStatus={job.payment_status} /> |           <div data-deal-paid="">${formatPrice(job.budget)}</div>
 * @mutate src/components/NotificationPanelView.tsx |                                 {sayTitle(n)}\n                              </p>\n | {sayTitle(n)}\n                              </p>\n{notifTime}\n
 * @mutate src/components/notificationPanel/NotificationMessage.tsx |       {time}\n |
 * @mutate src/components/messages/ConversationRow.tsx |                 {headline}\n              </p>\n | {headline}\n              </p>\n{statusChip && <span data-testid="row-status-chip">{statusChip.label}</span>}\n
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { PosterDealPrice } from "@/components/messages/chatView/PosterDealPrice";
import { NotificationMessage } from "@/components/notificationPanel/NotificationMessage";
import { ConversationRow } from "@/components/messages/ConversationRow";
import type { Conversation } from "@/components/messages/types";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { blankComments } from "@/test/helpers/blankNonCode";

afterEach(cleanup);

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));

describe("V-270: the poster's deal card says what the price is", () => {
  const CASES = [
    { status: "completed", pay: "released", line: "Paid", done: true },
    { status: "in_progress", pay: "escrow", line: "Paid", done: false },
    { status: "cancelled", pay: "refunded", line: "Refunded", done: false },
    { status: "open", pay: null, line: "Your price", done: false },
  ] as const;

  it("V-270 covers paid, held, refunded and unpaid (inventory floor)", () => {
    expect(CASES.length).toBeGreaterThan(3);
  });

  for (const c of CASES) {
    it(`V-270 status=${c.status} payment=${c.pay}: "$110", then "${c.line}"${c.done ? ", then a green Completed tag" : ""}`, () => {
      const { container } = render(<PosterDealPrice budget={110} status={c.status} paymentStatus={c.pay} />);
      const box = container.querySelector("[data-deal-paid]")!;
      expect(box.textContent).toContain("$110");
      expect(container.querySelector("[data-deal-pay-state]")?.textContent).toBe(c.line);
      const tag = container.querySelector("[data-deal-completed]") as HTMLElement | null;
      expect(!!tag).toBe(c.done);
      if (tag) {
        expect(tag.textContent).toBe("Completed");
        expect(tag.style.color).toBe("hsl(var(--sage-ink))");
      }
      expect(box.textContent).not.toMatch(/held safely/i);
    });
  }

  it("V-270 the deal card draws it on the poster's side, and every word is in English and Spanish", () => {
    const card = read("src/components/messages/chatView/DealCard.tsx");
    expect(card).toMatch(/viewerIsPoster && \([\s\S]{0,200}<PosterDealPrice budget=\{job\.budget\} status=\{job\.status\} paymentStatus=\{job\.payment_status\} \/>/);
    for (const k of ["msg.dc.payPaid", "msg.dc.payRefunded", "msg.dc.payPrice", "msg.dc.completed"] as const) {
      expect(enMessages[k], k).toBeTruthy();
      expect((esMessages as Record<string, string>)[k], k).toBeTruthy();
      expect(enMessages[k]).not.toMatch(/—|!/);
    }
  });
});

describe("V-283: the notice's time is under the text, off the title row", () => {
  it("V-283 NotificationMessage draws the time on the line under the text, with More", () => {
    render(<NotificationMessage text={"Your card was not charged for the job. ".repeat(4)} time={<span data-notif-time="">5m</span>} />);
    const foot = document.querySelector("[data-notif-foot]")!;
    const msg = document.querySelector("[data-notif-message]")!;
    expect(foot.querySelector("[data-notif-time]")?.textContent).toBe("5m");
    expect(foot.contains(screen.getByRole("button", { name: "More" }))).toBe(true);
    expect(msg.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("V-283 the panel's title row holds no time; the time is handed to NotificationMessage", () => {
    const panel = read("src/components/NotificationPanelView.tsx");
    const body = panel.slice(panel.indexOf("const body = ("), panel.indexOf("return framer ? (", panel.indexOf("const body = (")));
    expect(body.length).toBeGreaterThan(500);
    const title = body.indexOf("{sayTitle(n)}");
    const rowStart = body.lastIndexOf('<div className="flex items-center gap-2">', title);
    const message = body.indexOf("<NotificationMessage");
    expect(rowStart).toBeGreaterThan(-1);
    expect(message).toBeGreaterThan(title);
    // The title's flex row runs from its div to the message: no time in it.
    expect(body.slice(rowStart, message)).not.toMatch(/data-notif-time|notifTime|timeAgo/);
    expect(body.slice(message)).toMatch(/^<NotificationMessage text=\{say\(n\.message\)\} time=\{notifTime\} \/>/);
    expect(panel).toMatch(/const notifTime = <span data-notif-time="" [^\n]*\{timeAgo\(n\.created_at\)\}<\/span>;/);
  });
});

describe("V-258: line 1 is the title and the time", () => {
  const STATUSES = ["open", "accepted", "in_progress", "completed", "disputed", "revision_requested"];
  it("V-258 inventory of chipped statuses is real", () => {
    expect(STATUSES.length).toBeGreaterThan(4);
  });
  for (const status of STATUSES) {
    it(`V-258 ${status}: the chip is on line 2 with the name, not on line 1`, () => {
      render(
        <ConversationRow
          convo={{
            otherUserId: "u-1", otherUserName: "Hallie Hebert", jobId: "j-1",
            jobTitle: "Trim crepe myrtles and haul the limbs", jobStatus: status,
            lastMessage: "Can you come Tuesday?", lastAt: new Date().toISOString(), unread: 0,
          } as unknown as Conversation}
          currentUserId="me"
          openConvo={() => {}}
        />,
      );
      const line = screen.getByTestId("row-line-1");
      const chip = screen.getByTestId("row-status-chip");
      expect(line.contains(chip), "no status chip on line 1").toBe(false);
      expect(line.contains(screen.getByTestId("row-title"))).toBe(true);
      expect(line.contains(screen.getByTestId("row-time-cluster"))).toBe(true);
      const caption = document.querySelector("[data-thread-caption]")!;
      expect(chip.parentElement, "the chip sits beside the name and role").toBe(caption.parentElement);
      expect(caption.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  }
});

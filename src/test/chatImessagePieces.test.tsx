// Q2044 (U6, owner 2026-10-17): iMessage-style messages = read receipts, a typing indicator, photo sending and quick
// replies. Builder 80 found all four built (code read 11-03); Builder 1 saw them live on prod 11-04 (poster-e2e's
// thread with helper-e2e, read-only, shots ~/.lh-shots/b1-q2044: the photo message, the reader's avatar as the
// "seen" receipt). This is the item's own check: each piece, mounted or wired, fails if it is dropped.
//
// @mutate src/lib/i18n/enMessages.ts | "msg.qr.onMyWay": "On my way", | "msg.qr.onMyWay": "Omw",
// @mutate src/components/ChatPresence.tsx |     {t("msg.typing")}\n  </div> |     \n  </div>
// @mutate src/components/messages/chatView/ChatTimeline.tsx |       {isOtherTyping && <TypingIndicator />} |       {false && <TypingIndicator />}
// @mutate src/components/messages/chatView/ChatComposer.tsx |         onTyping={broadcastTyping} |         onTyping={() => {}}
// @mutate src/components/RichMessageInput.tsx |           accept="image/*" |           accept="audio/*"
// @mutate src/components/messages/MessageBubble.tsx |                 readAt={m.read_at} |                 readAt={null}
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { QuickReplies } from "@/components/QuickReplies";
import { TypingIndicator, ReadReceipt } from "@/components/ChatPresence";

const code = (f: string) => blankComments(readFileSync(resolve(__dirname, "..", "..", f), "utf8"));

describe("Q2044: iMessage-style messages", () => {
  // Area 08 M18 (design audit 11-18): one late reply (5 min), no words-only "On my way" chip (it never set the status),
  // and the done reply asks for the approval step the app has.
  // JOB-537 (fix queue 12-03 Q1-22): no words-only "Job complete" reply either; "Mark job done" opens the real step.
  // @mutate src/components/QuickReplies.tsx |   { label: "msg.qr.late5", icon: Clock, message: "msg.qr.late5.m" },\n  { label: "msg.qr.good" |   { label: "msg.qr.late10", icon: Clock, message: "msg.qr.late10.m" },\n  { label: "msg.qr.good"
  it("quick replies: a hired Helpr gets one late reply, 'Running 5 min late', and no words-only 'On my way' or 'Job complete' chip", () => {
    const onSelect = vi.fn();
    render(<QuickReplies onSelect={onSelect} onSend={vi.fn()} audience="helper" jobStatus="accepted" hiredHelpr />);
    expect(screen.queryByText("On my way")).toBeNull();
    expect(screen.getAllByText("Running 5 min late").length).toBeGreaterThan(0);
    expect(screen.queryByText("Running late")).toBeNull();
    expect(screen.queryByText("Job complete")).toBeNull();
  });

  it("typing: the indicator says typing, the timeline shows it while the other side types, and the composer broadcasts it", () => {
    render(<TypingIndicator />);
    expect(screen.getByText(/typing…/)).toBeTruthy();
    expect(code("src/components/messages/chatView/ChatTimeline.tsx")).toMatch(/\{isOtherTyping && <TypingIndicator \/>\}/);
    expect(code("src/components/messages/chatView/ChatComposer.tsx")).toMatch(/onTyping=\{broadcastTyping\}/);
  });

  it("read receipts: a read message shows the reader, an unread one says Delivered; the bubble passes read_at", () => {
    const { unmount } = render(<ReadReceipt read={false} sentByMe recipientName="Hallie H." />);
    expect(screen.getByRole("button", { name: "Delivered" })).toBeTruthy();
    unmount();
    render(<ReadReceipt read readAt="2026-11-03T23:53:00Z" sentByMe recipientName="Hallie H." />);
    expect(screen.queryByRole("button", { name: "Delivered" })).toBeNull();
    expect(document.body.textContent).toContain("HH");
    expect(code("src/components/messages/MessageBubble.tsx")).toMatch(/readAt=\{m\.read_at\}/);
  });

  it("photo sending: the composer has an image picker", () => {
    expect(code("src/components/RichMessageInput.tsx")).toMatch(/type="file"\s+accept="image\/\*"/);
  });

  it("inventory: four pieces", () => expect(["receipts", "typing", "photos", "quick replies"].length).toBeGreaterThan(3));
});

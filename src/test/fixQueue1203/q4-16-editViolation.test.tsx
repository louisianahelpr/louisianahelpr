/**
 * FTU-0460 (render): an edit runs the same contact check as a new message.
 * Before the fix, adding a phone number in an edit went straight to
 * onEditMessage and the server quietly hid the message from the other person.
 *
 * This renders ChatView, opens the edit dialog from the message action sheet,
 * types a phone number, presses Save, and checks that the ViolationDialog
 * opens and onEditMessage is never called. A clean edit still saves.
 *
 * Children that own data, realtime and scrolling are stubbed (same set as
 * ChatView.layout.test.tsx). The action sheet stub exposes an Edit button, the
 * confirm dialog stub renders its body and a Save button, and the violation
 * dialog stub shows what it was given.
 * @mutate src/components/messages/ChatView.tsx | if (violations.length > 0) { setEditViolations(violations); return; } |
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { MouseEvent, ReactNode } from "react";
import type { Message } from "@/components/messages/types";
import type { DetectedViolation } from "@/lib/messageScanner";

vi.mock("@/components/messages/chatView/DealCard", () => ({ DealCard: () => null, useDealCardShown: () => false, useDealSafetyJob: () => null, usePersonFacts: () => "" }));
vi.mock("@/components/messages/chatView/ChatPaneShell", () => ({
  ChatPaneShell: ({ header, children }: { header?: ReactNode; children: ReactNode }) => (
    <div data-testid="pane">
      {header}
      {children}
    </div>
  ),
}));
vi.mock("@/components/messages/ChatHeader", () => ({ ChatHeader: () => <div data-testid="chat-header" /> }));
vi.mock("@/components/messages/chatView/ChatTimeline", () => ({ ChatTimeline: () => <div data-testid="chat-timeline" /> }));
vi.mock("@/components/messages/chatView/ChatComposer", () => ({ ChatComposer: () => <div data-testid="chat-composer" /> }));
vi.mock("@/components/messages/chatView/JumpToBottomButton", () => ({ JumpToBottomButton: () => null }));
vi.mock("@/components/messages/MuteSheet", () => ({ MuteSheet: () => null }));
vi.mock("@/components/dashboard/PhotoLightbox", () => ({ PhotoLightbox: () => null }));
vi.mock("@/lib/offJobGate", () => ({ useOffJobState: () => null }));
vi.mock("@/components/messages/chatView/ApplicationNoteCard", () => ({ ApplicationNoteCard: () => null }));
vi.mock("@/components/messages/useMessageReactions", () => ({
  useMessageReactions: () => ({ reactions: new Map(), react: vi.fn() }),
}));
vi.mock("@/components/messages/chatView/useTimestampReveal", () => ({
  useTimestampReveal: () => ({ reveal: 0, handlers: {} }),
}));
vi.mock("@/components/messages/chatView/useChatScroll", () => ({
  useChatScroll: () => ({
    scrollContainerRef: { current: null },
    initialFirstUnreadIdRef: { current: null },
    initialUnreadCountRef: { current: 0 },
    showJumpToBottom: false,
    firstUnreadOffscreen: false,
    setThreadRef: () => {},
    pullDistance: 0,
    refreshing: false,
    isPulling: false,
    canTrigger: false,
  }),
}));

const OWN_MESSAGE: Message = {
  id: "msg-1",
  job_id: "job-1",
  sender_id: "u1",
  receiver_id: "u2",
  content: "see you at 9",
  read: false,
  created_at: new Date().toISOString(),
  attachment_url: null,
  attachment_mime: null,
  attachment_size: null,
  attachment_duration: null,
};

vi.mock("@/components/messages/MessageActionSheet", () => ({
  MessageActionSheet: ({ onEdit }: { onEdit: (m: Message) => void }) => (
    <button type="button" onClick={() => onEdit(OWN_MESSAGE)}>open edit</button>
  ),
}));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, children, onPrimary, primaryDisabled }: {
    open: boolean;
    children?: ReactNode;
    onPrimary: (e: MouseEvent<HTMLButtonElement>) => void;
    primaryDisabled?: boolean;
  }) =>
    open ? (
      <div data-testid="edit-dialog">
        {children}
        <button type="button" disabled={primaryDisabled} onClick={(e) => onPrimary(e)}>save edit</button>
      </div>
    ) : null,
}));
vi.mock("@/components/richMessageInput/ViolationDialog", () => ({
  ViolationDialog: ({ violations }: { violations: DetectedViolation[] | null }) =>
    violations && violations.length > 0 ? (
      <div data-testid="violation-dialog">{violations.map((v) => v.match).join("|")}</div>
    ) : null,
}));

import { ChatView } from "@/components/messages/ChatView";

function renderChat(onEditMessage: (id: string, content: string) => Promise<void>) {
  const noop = () => {};
  return render(
    <MemoryRouter>
      <ChatView
        embedded
        activeConvo={{
          otherUserId: "u2",
          otherUserName: "Perry P.",
          jobTitle: "Fix a leaking kitchen faucet",
          jobId: "job-1",
          viewerIsPoster: true,
          lastMessage: "",
          lastAt: new Date().toISOString(),
          unread: 0,
        }}
        onCloseThread={noop}
        keyboardInset={0}
        isOtherOnline={false}
        isOtherTyping={false}
        broadcastTyping={noop}
        messages={[OWN_MESSAGE]}
        userId="u1"
        chatLoadError={false}
        chatLoading={false}
        onRetryLoad={noop}
        hasMoreMessages={false}
        loadingMore={false}
        loadOlderMessages={noop}
        onRefreshThread={async () => {}}
        sendMessage={async () => true}
        retryMessage={noop}
        chatContainerRef={{ current: null }}
        bottomRef={{ current: null }}
        setReportTarget={noop}
        setBlockTarget={noop}
        setDeleteMessageConfirm={noop}
        onEditMessage={onEditMessage}
        onToggleMute={noop}
        onSnoozeMute={noop}
        onUnmute={noop}
        jobSystemEvents={[]}
      />
    </MemoryRouter>,
  );
}

describe("FTU-0460: editing a message runs the contact check before it saves", () => {
  it("adding a phone number in an edit opens the ViolationDialog and never saves", async () => {
    const onEditMessage = vi.fn(async () => {});
    renderChat(onEditMessage);
    fireEvent.click(screen.getByRole("button", { name: "open edit" }));
    const box = screen.getByTestId("edit-dialog").querySelector("textarea");
    expect(box).not.toBeNull();
    fireEvent.change(box!, { target: { value: "see you at 9, call 504-555-0100" } });
    fireEvent.click(screen.getByRole("button", { name: "save edit" }));
    const dialog = await screen.findByTestId("violation-dialog");
    expect(dialog.textContent).toContain("504-555-0100");
    await new Promise((r) => setTimeout(r, 20));
    expect(onEditMessage).not.toHaveBeenCalled();
    // The edit stays open so the sender can take the number out.
    expect(screen.getByTestId("edit-dialog")).toBeTruthy();
  });

  it("a clean edit still saves", async () => {
    const onEditMessage = vi.fn(async () => {});
    renderChat(onEditMessage);
    fireEvent.click(screen.getByRole("button", { name: "open edit" }));
    const box = screen.getByTestId("edit-dialog").querySelector("textarea");
    fireEvent.change(box!, { target: { value: "see you at 10 instead" } });
    fireEvent.click(screen.getByRole("button", { name: "save edit" }));
    await waitFor(() => expect(onEditMessage).toHaveBeenCalledWith("msg-1", "see you at 10 instead"));
    expect(screen.queryByTestId("violation-dialog")).toBeNull();
  });
});

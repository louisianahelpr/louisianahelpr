/**
 * MNO-01 + MNO-22 (messages audit 12-27): what waits in a chat's box belongs to that chat, and an exact spot is only
 * sent after the member has seen what goes and to whom.
 *
 * Before: on a computer, a photo picked for one person stayed in the box when another chat was clicked, so Send gave it
 * to the wrong person; the quoted reply carried over too. One tap on "Location" sent six-decimal coordinates at once.
 *
 * @mutate src/pages/messages/Messages.tsx |       key={chatDraftKey(userId, activeConvo.jobId, activeConvo.otherUserId)} |       key="chat"
 * @mutate src/components/messages/chatView/ChatComposer.tsx |         boxKey={chatDraftKey(userId, activeConvo.jobId, activeConvo.otherUserId)} |         boxKey="chat"
 * @mutate src/components/RichMessageInput.tsx |   const [stagedFile, setStagedFile] = useChatBoxItem(boxKey, "photo"); |   const [stagedFile, setStagedFile] = useChatBoxItem("one box", "photo");
 * @mutate src/components/messages/chatView/chatBox.ts |     if (item) box[kind] = item; |     if (item) void item;
 * @mutate src/components/richMessageInput/useShareLocation.tsx |       setState(spot); |       if (spot) onSend(`📍 Location: ${spot.lat},${spot.lng}`);
 * @mutate src/components/richMessageInput/useShareLocation.tsx | toast.error(t("msg.locationDenied"), settingsToastAction()); | toast.error(t("msg.locationDenied"));
 */
import { readFileSync } from "node:fs";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import type { Conversation, Message } from "@/components/messages/types";

vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticHeavy: vi.fn(), hapticWarning: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useImpersonation", () => ({ assertWritable: () => true }));
const toSettings = vi.hoisted(() => ({ action: { label: "Open Settings", onClick: () => {} } }));
vi.mock("@/lib/iphoneSettings", () => ({ settingsToastAction: () => toSettings }));

import { toast } from "sonner";
import { ChatComposer } from "@/components/messages/chatView/ChatComposer";
import { chatDraftKey } from "@/components/messages/chatView/useChatDraft";
import { useChatBoxItem } from "@/components/messages/chatView/chatBox";

const convo = (jobId: string, otherUserId: string, otherUserName: string): Conversation => ({
  jobId, otherUserId, otherUserName, jobTitle: "Clean the kitchen", lastMessage: "hi", lastAt: "2026-12-27T10:00:00.000Z", unread: 0,
});
const MARIE = convo("job-1", "marie", "Marie B.");
const CY = convo("job-2", "cy", "Cy C.");
// The same job, another applicant: the job alone does not name a chat.
const BO = convo("job-1", "bo", "Bo B.");

const sent: { to: string | null; content: string }[] = [];
const keyOf = (c: Conversation) => chatDraftKey("me", c.jobId, c.otherUserId);

/** The box of whichever chat is open, keyed as Messages.tsx keys the whole chat (read from its code below). */
const box = (c: Conversation) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <ChatComposer
        key={keyOf(c)} composerLocked={false} chatLoadError={false} keyboardInset={0} activeConvo={c} messages={[]} userId="me"
        draft="" setDraft={vi.fn()} broadcastTyping={vi.fn()}
        sendMessage={async (content) => { sent.push({ to: c.otherUserId, content }); return true; }}
      />
    </MemoryRouter>
  </QueryClientProvider>
);
const pick = (container: HTMLElement) => {
  const input = container.querySelector<HTMLInputElement>('input[accept="application/pdf"]')!;
  fireEvent.change(input, { target: { files: [new File(["x"], "lease.pdf", { type: "application/pdf" })] } });
};

beforeEach(() => { sent.length = 0; localStorage.clear(); });

describe("a picked file stays with the chat it was picked in (MNO-01)", () => {
  it("another chat opens with an empty box, the same job's other person included; coming back finds it again", () => {
    const { container, rerender } = render(box(MARIE));
    pick(container);
    expect(screen.getByText("lease.pdf")).toBeTruthy();
    rerender(box(CY));
    expect(screen.queryByText("lease.pdf")).toBeNull();
    rerender(box(BO));
    expect(screen.queryByText("lease.pdf")).toBeNull();
    rerender(box(MARIE));
    expect(screen.getByText("lease.pdf")).toBeTruthy();
    // Taken out, it stays out.
    fireEvent.click(screen.getByRole("button", { name: /remove/i }));
    rerender(box(CY));
    rerender(box(MARIE));
    expect(screen.queryByText("lease.pdf")).toBeNull();
  });

  it("a quoted reply is remembered per chat, and per member on a shared phone", () => {
    const quoted = { id: "m1", content: "Is Friday ok?" } as Message;
    const hold = renderHook(() => useChatBoxItem(keyOf(MARIE), "reply"));
    act(() => hold.result.current[1](quoted));
    expect(renderHook(() => useChatBoxItem(keyOf(CY), "reply")).result.current[0]).toBeNull();
    expect(renderHook(() => useChatBoxItem(chatDraftKey("someone-else", "job-1", "marie"), "reply")).result.current[0]).toBeNull();
    expect(renderHook(() => useChatBoxItem(keyOf(MARIE), "reply")).result.current[0]).toBe(quoted);
  });

  it("Messages gives every chat its own ChatView, and ChatView keeps the reply under the same key", () => {
    const page = blankComments(readFileSync("src/pages/messages/Messages.tsx", "utf8"));
    expect(page).toMatch(/<ChatView\s+key=\{chatDraftKey\(userId, activeConvo\.jobId, activeConvo\.otherUserId\)\}/);
    const view = blankComments(readFileSync("src/components/messages/ChatView.tsx", "utf8"));
    expect(view).toMatch(/\[replyTo, setReplyTo\] = useChatBoxItem\(chatDraftKey\(userId, activeConvo\.jobId, activeConvo\.otherUserId\), "reply"\)/);
  });
});

describe("a location is shown before it is sent (MNO-22)", () => {
  let found: ((pos: { coords: { latitude: number; longitude: number } }) => void) | null = null;
  beforeEach(() => {
    found = null;
    localStorage.setItem("__helpr_rationale_confirmed", JSON.stringify(["location"]));
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (ok: typeof found) => { found = ok; } } });
  });
  const tapLocation = async () => {
    fireEvent.click(screen.getByRole("button", { name: /^add/i }));
    await act(async () => { fireEvent.click(screen.getByText("Send my location")); });
  };
  const arrive = () => act(async () => { found?.({ coords: { latitude: 30.451468, longitude: -91.187149 } }); });

  it("asks by name, links to the very spot, and sends only on the second yes", async () => {
    render(box(MARIE));
    await tapLocation();
    expect(screen.getByText("Send Marie your location?")).toBeTruthy();
    await arrive();
    expect(sent).toEqual([]);
    expect(screen.getByRole("link", { name: /see the spot/i }).getAttribute("href")).toBe("https://maps.google.com/?q=30.451468,-91.187149");
    fireEvent.click(screen.getByRole("button", { name: "Send my location" }));
    await waitFor(() => expect(sent).toEqual([{ to: "marie", content: "📍 Location: 30.451468,-91.187149" }]));
  });

  it("Cancel sends nothing, even when the spot is found afterwards", async () => {
    render(box(MARIE));
    await tapLocation();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await arrive();
    expect(screen.queryByText("Send Marie your location?")).toBeNull();
    expect(sent).toEqual([]);
  });

  it("a spot found after another chat was opened reaches nobody", async () => {
    const { rerender } = render(box(MARIE));
    await tapLocation();
    rerender(box(CY));
    await arrive();
    expect(screen.queryByText(/your location\?/)).toBeNull();
    expect(sent).toEqual([]);
  });

  it("a refused spot closes the question and its message carries the button that opens Settings (IPH-12)", async () => {
    let refuse: () => void = () => {};
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (_: unknown, no: () => void) => { refuse = no; } } });
    render(box(MARIE));
    await tapLocation();
    await act(async () => { refuse(); });
    expect(screen.queryByText("Send Marie your location?")).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(expect.any(String), toSettings);
    // The camera's and the photo library's refusal carry their own (nativeCamera.ts pickerFailure).
    const code = blankComments(readFileSync("src/components/RichMessageInput.tsx", "utf8"));
    expect(code.length).toBeGreaterThan(5000);
    expect(code.split("toast.error(failure.copy, failure.options)").length - 1).toBe(2);
    expect(code).not.toContain("toast.error(failure.copy)");
  });
});

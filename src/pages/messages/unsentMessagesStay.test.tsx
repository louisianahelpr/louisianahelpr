/**
 * MNO-05 + MNO-23 (messages audit 12-27): a message is on its way, sent, or "Not sent" with a way to try again; it is
 * never gone. Before: a failed message vanished on Back or a refresh with nothing in the inbox to say so, and a photo or
 * voice note whose upload failed was thrown away under "Failed to fetch (our server's address)".
 *
 * @mutate src/pages/messages/messagesData/sendHandlers.ts |     keepUnsent(next); |     void next;
 * @mutate src/pages/messages/useMessagesData.ts |       const withKept = withUnsentMessages(resolvedUserId, convo, sorted); |       const withKept = sorted; void withUnsentMessages;
 * @mutate src/pages/messages/useMessagesData.ts |     return withUnsent(resolvedUserId, allConversations).filter( |     return (withUnsent, allConversations).filter(
 * @mutate src/pages/messages/useMessagesData.ts |     for (const m of interruptedSends(resolvedUserId)) void dispatchMessage(m); |     void interruptedSends;
 * @mutate src/pages/messages/messagesData/unsent.ts |   if (missing.length === 0) return marked; |   return marked;
 * @mutate src/pages/messages/messagesData/sendHandlers.ts |     if (!optimistic.attachment_mime \|\| optimistic.attachment_url \|\| !optimistic.clientId) return optimistic; |     if (!optimistic.attachment_mime \|\| !optimistic.clientId) return optimistic;
 * @mutate src/pages/messages/messagesData/unsent.ts |   if (m.sendStatus !== "sending" \|\| isSendingHere(m.clientId) \|\| Date.now() - Date.parse(m.created_at) < RESUME_MS) return m; |   return m;
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation, Message } from "@/components/messages/types";

const net = vi.hoisted(() => ({ up: true, rows: [] as Record<string, unknown>[], uploads: 0, uploadUp: true, idb: new Map<string, unknown>(), hang: false, answer: null as null | ((v: unknown) => void), blocked: new Set<string>() }));
const fetchConversationsMock = vi.hoisted(() => vi.fn());
vi.mock("./messagesData/loadConversations", () => ({ fetchConversations: () => fetchConversationsMock(), buildDeepLinkPlaceholder: vi.fn(), buildTeamThreadPlaceholder: vi.fn() }));
vi.mock("idb-keyval", () => ({ get: async (k: string) => net.idb.get(k), set: async (k: string, v: unknown) => { net.idb.set(k, v); }, del: async (k: string) => { net.idb.delete(k); }, keys: async () => [...net.idb.keys()], delMany: async (ks: string[]) => ks.forEach((k) => net.idb.delete(k)) }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: async () => net.blocked }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/hooks/useNotificationPermissionPrompt", () => ({ offerPushAfterAction: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticHeavy: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/messageAttachments", async (real) => ({
  ...(await real<typeof import("@/lib/messageAttachments")>()),
  uploadMessageAttachment: async (f: File, job: string) => { net.uploads += 1; return net.uploadUp ? { path: `${job}/${f.name}`, mime: f.type, size: f.size } : { error: "Failed to fetch (our-server.example)" }; },
  uploadVoiceNote: async (b: Blob, mime: string) => { net.uploads += 1; return net.uploadUp ? { path: "voice", mime, size: b.size } : { error: "Failed to fetch" }; },
}));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    let row: Record<string, unknown> | null = null;
    let job = "";
    const c: Record<string, unknown> = {};
    for (const m of ["select", "or", "order", "limit", "lt", "lte", "gt", "like", "in", "is", "update"]) c[m] = () => c;
    c.eq = (col: string, v: string) => { if (col === "job_id") job = v; return c; };
    c.insert = (r: Record<string, unknown>) => { row = r; return c; };
    c.single = async () => {
      if (net.hang) return new Promise((res) => { net.answer = res; });
      if (!net.up) return { data: null, error: { message: "Failed to fetch" } };
      const stored = { id: `srv-${net.rows.length + 1}`, created_at: new Date().toISOString(), read: false, is_system: false, ...row };
      net.rows.push(stored);
      return { data: stored, error: null };
    };
    c.maybeSingle = async () => ({ data: null, error: null });
    c.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: table === "messages" ? net.rows.filter((r) => r.job_id === job).reverse() : [], error: null }).then(res);
    return c;
  };
  return { supabase: { from, rpc: async () => ({ data: [], error: null }) } };
});

const convo = (jobId: string, otherUserId: string): Conversation => ({
  jobId, otherUserId, otherUserName: "Marie B.", jobTitle: "Clean the kitchen", lastMessage: "See you", lastAt: "2026-12-20T10:00:00.000Z", unread: 0,
});
const MARIE = convo("job-1", "marie");
const CY = convo("job-2", "cy");

/** The page as a browser that just loaded it: nothing carries over but what the browser itself keeps. */
async function visit(inbox: Conversation[] = [MARIE, CY]) {
  vi.resetModules();
  fetchConversationsMock.mockResolvedValue(inbox);
  const { useMessagesData } = await import("./useMessagesData");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const activeConvoRef = { current: null as Conversation | null };
  const page = renderHook(() => useMessagesData({
    userId: "me", cachedUser: { id: "me" }, deepLinkJobId: null, deepLinkUserId: null, navigate: vi.fn(), scrollToBottom: vi.fn(),
    activeConvoRef, chatContainerRef: { current: null },
  }), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(page.result.current.loading).toBe(false));
  return page;
}
const status = (list: Message[]) => list.map((m) => `${m.content || m.attachment_mime}:${m.sendStatus ?? "sent"}`);
const photo = () => new File(["pixels"], "gate.png", { type: "image/png" });

beforeEach(() => { localStorage.clear(); Object.assign(net, { up: true, rows: [], uploads: 0, uploadUp: true, idb: new Map(), hang: false, answer: null, blocked: new Set() }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("a message that did not send (MNO-05)", () => {
  it("is still there after Back and after a refresh, marks its inbox row, and is sent once by Try again", async () => {
    net.up = false;
    let page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { await page.result.current.sendMessage("Here at the gate"); });
    expect(status(page.result.current.messages)).toEqual(["Here at the gate:failed"]);

    // Over to another chat: its own messages only, while the inbox says which chat holds the unsent one.
    await act(async () => { await page.result.current.openConvo(CY); });
    expect(page.result.current.messages).toEqual([]);
    expect(page.result.current.conversations.map((c) => c.notSent?.text)).toEqual(["Here at the gate", undefined]);
    page.unmount();

    page = await visit();
    expect(page.result.current.conversations.find((c) => c.jobId === "job-1")?.notSent?.text).toBe("Here at the gate");
    await act(async () => { await page.result.current.openConvo(MARIE); });
    expect(status(page.result.current.messages)).toEqual(["Here at the gate:failed"]);

    net.up = true;
    await act(async () => { await page.result.current.retryMessage(page.result.current.messages[0].clientId!); });
    expect(status(page.result.current.messages)).toEqual(["Here at the gate:sent"]);
    expect(net.rows).toHaveLength(1);
    expect(page.result.current.conversations.some((c) => c.notSent)).toBe(false);
    page.unmount();
    page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    expect(status(page.result.current.messages)).toEqual(["Here at the gate:sent"]);
  });

  it("keeps a row for a chat whose only message was never sent, and Delete takes it away for good", async () => {
    net.up = false;
    let page = await visit([]);
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { await page.result.current.sendMessage("Hello Marie"); });
    page.unmount();
    page = await visit([]);
    expect(page.result.current.conversations.map((c) => [c.jobId, c.otherUserName, c.notSent?.text])).toEqual([["job-1", "Marie B.", "Hello Marie"]]);
    await act(async () => { await page.result.current.openConvo(page.result.current.conversations[0]); });
    act(() => page.result.current.discardUnsent(page.result.current.messages[0].clientId!));
    expect(page.result.current.messages).toEqual([]);
    expect(page.result.current.conversations).toEqual([]);
  });

  it("a send a refresh cut short goes on by itself; one from an hour ago waits for the member", async () => {
    net.hang = true;
    let page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { void page.result.current.sendMessage("I'm outside"); });
    page.unmount();
    const kept = localStorage.getItem("helpr.chatUnsent:me")!;

    net.hang = false;
    page = await visit();
    await waitFor(() => expect(net.rows.map((r) => r.content)).toEqual(["I'm outside"]));
    page.unmount();

    net.rows = [];
    const old = JSON.parse(kept) as { message: Message }[];
    old[0].message.created_at = new Date(Date.now() - 3_600_000).toISOString();
    localStorage.setItem("helpr.chatUnsent:me", JSON.stringify(old));
    page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    expect(status(page.result.current.messages)).toEqual(["I'm outside:failed"]);
    expect(net.rows).toEqual([]);
  });

  it("is never shown twice when only the answer was lost", async () => {
    net.up = false;
    const page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { await page.result.current.sendMessage("Got it"); });
    // It did reach the server.
    net.rows = [{ id: "srv-9", job_id: "job-1", sender_id: "me", receiver_id: "marie", content: "Got it", created_at: new Date().toISOString(), client_id: page.result.current.messages[0].clientId }];
    await act(async () => { await page.result.current.openConvo(MARIE); });
    expect(status(page.result.current.messages)).toEqual(["Got it:sent"]);
    expect(localStorage.getItem("helpr.chatUnsent:me")).toBeNull();
  });
});

describe("a photo or voice note that did not upload (MNO-23)", () => {
  it("stays with its message through a refresh, says nothing technical, and Try again sends both", async () => {
    net.uploadUp = false;
    let page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    const file = photo();
    await act(async () => { await page.result.current.sendMessage("Here is the gate", { file, name: file.name, mime: file.type, size: file.size }); });
    expect(status(page.result.current.messages)).toEqual(["Here is the gate:failed"]);
    const { toast } = await import("sonner");
    expect(vi.mocked(toast.error).mock.calls.flat().join(" ")).not.toMatch(/fetch|example/);
    page.unmount();

    page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    net.uploadUp = true;
    net.up = false; // uploaded, but the message itself still fails
    await act(async () => { await page.result.current.retryMessage(page.result.current.messages[0].clientId!); });
    const uploads = net.uploads;
    net.up = true;
    await act(async () => { await page.result.current.retryMessage(page.result.current.messages[0].clientId!); });
    expect(net.uploads).toBe(uploads);
    expect(net.rows).toMatchObject([{ content: "Here is the gate", attachment_url: "job-1/gate.png", attachment_mime: "image/png" }]);
    expect(net.idb.size).toBe(0);
  });

  it("says so when the file itself is gone, instead of failing for ever", async () => {
    net.uploadUp = false;
    let page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { await page.result.current.sendMessage("", { file: photo(), name: "gate.png", mime: "image/png", size: 6 }); });
    page.unmount();
    net.idb.clear();
    net.uploadUp = true;
    page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { await page.result.current.retryMessage(page.result.current.messages[0].clientId!); });
    expect(page.result.current.messages[0]).toMatchObject({ sendStatus: "refused", failReason: "file_gone" });
  });
});

describe("an unsent message that must go (review of the messages batch)", () => {
  // @mutate src/pages/messages/messagesData/unsent.ts |     for (const u of list) if (!kept.includes(u)) forgetFile(uid, u.message); |     void forgetFile;
  it("F2: after a month it is let go, its photo with it", async () => {
    net.uploadUp = false;
    let page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { await page.result.current.sendMessage("Old", { file: photo(), name: "gate.png", mime: "image/png", size: 6 }); });
    page.unmount();
    expect(net.idb.size).toBe(1);
    const old = JSON.parse(localStorage.getItem("helpr.chatUnsent:me")!) as { message: Message }[];
    old[0].message.created_at = new Date(Date.now() - 31 * 86_400_000).toISOString();
    localStorage.setItem("helpr.chatUnsent:me", JSON.stringify(old));
    page = await visit();
    await waitFor(() => expect(net.idb.size).toBe(0));
    expect(localStorage.getItem("helpr.chatUnsent:me")).toBeNull();
    expect(page.result.current.conversations.some((c) => c.notSent)).toBe(false);
  });

  // @mutate src/pages/messages/useMessagesData.ts |       if (left.some((id) => blocked.has(id))) dropUnsentChats( |       if (false) dropUnsentChats(
  it("F3: a chat a block took away does not come back for it; one nobody blocked does", async () => {
    net.up = false;
    let page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { await page.result.current.sendMessage("Hello Marie"); });
    await act(async () => { await page.result.current.openConvo(CY); });
    await act(async () => { await page.result.current.sendMessage("Hello Cy"); });
    page.unmount();
    net.blocked = new Set(["marie"]);
    page = await visit([]); // neither chat is on the server's list any more
    await waitFor(() => expect(page.result.current.conversations.map((c) => c.otherUserId)).toEqual(["cy"]));
    expect(localStorage.getItem("helpr.chatUnsent:me")).not.toContain("Hello Marie");
  });

  // @mutate src/pages/messages/messagesData/unsent.ts |   for (const u of read(uid)) if (u.message.clientId && gone(u.convo)) dropUnsent(uid, u.message.clientId, null); |   void gone;
  // @mutate src/pages/messages/Messages.tsx |             if (userId) dropUnsentChats(userId, (c) => c.otherUserId === blockTarget.id); |             void dropUnsentChats;
  // @mutate src/pages/messages/useDeleteForMe.tsx |       dropUnsentChats(userId, |       void ((userId: string, fn: unknown) => fn)(userId,
  it("F3: Block and Delete for me drop that chat's unsent messages at once", async () => {
    net.up = false;
    const page = await visit([]);
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { await page.result.current.sendMessage("Hello Marie"); });
    expect(page.result.current.conversations).toHaveLength(1);
    const { dropUnsentChats } = await import("./messagesData/unsent");
    act(() => dropUnsentChats("me", (c) => c.otherUserId === "marie"));
    expect(page.result.current.conversations).toEqual([]);
    const src = (f: string) => readFileSync(f, "utf8");
    expect(src("src/pages/messages/Messages.tsx")).toContain("if (userId) dropUnsentChats(userId, (c) => c.otherUserId === blockTarget.id);");
    expect(src("src/pages/messages/useDeleteForMe.tsx")).toContain("dropUnsentChats(userId, (c) => c.jobId === convo.jobId && c.otherUserId === convo.otherUserId);");
  });

  // @mutate src/pages/messages/messagesData/sendHandlers.ts |     if (!isUnsent(optimistic.sender_id, optimistic.clientId)) return; |     void isUnsent;
  // @mutate src/pages/messages/messagesData/sendHandlers.ts | (m.clientId === optimistic.clientId && m.sendStatus ? | (m.clientId === optimistic.clientId ?
  for (const [name, error, away] of [
    ["the answer was lost with that chat closed", { message: "Failed to fetch" }, true],
    ["the retry was refused", { code: "42501", message: "You can't message this user" }, false],
  ] as const) it(`F6: once the live copy arrived it never reads Not sent, and nothing pops up: ${name}`, async () => {
    net.hang = true;
    const page = await visit();
    await act(async () => { await page.result.current.openConvo(MARIE); });
    await act(async () => { void page.result.current.sendMessage("On my way"); });
    await waitFor(() => expect(net.answer).not.toBeNull());
    const mine = page.result.current.messages[0];
    const { dropUnsent } = await import("./messagesData/unsent");
    const { toast } = await import("sonner");
    vi.mocked(toast.error).mockClear();
    // What the realtime listener does with my own row (chatRaceShowsTheOpenChat.test.tsx).
    act(() => dropUnsent("me", mine.clientId!, { ...mine, id: "srv-1", clientId: undefined, sendStatus: undefined, client_id: mine.clientId } as Message));
    if (away) await act(async () => { await page.result.current.openConvo(CY); });
    await act(async () => { net.answer!({ data: null, error }); });
    if (!away) expect(status(page.result.current.messages)).toEqual(["On my way:sent"]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(page.result.current.conversations.some((c) => c.notSent)).toBe(false);
  });
});

describe("what the member sees", () => {
  it("the bubble offers Try again and Delete, and the inbox row says Not sent", async () => {
    vi.resetModules();
    const { MessageBubble } = await import("@/components/messages/MessageBubble");
    const { ConversationRow } = await import("@/components/messages/ConversationRow");
    const retry = vi.fn();
    const del = vi.fn();
    const m = { id: "optimistic-n1", clientId: "n1", job_id: "job-1", sender_id: "me", receiver_id: "marie", content: "Hi", read: false, created_at: new Date().toISOString(), attachment_url: null, attachment_mime: null, attachment_size: null, attachment_duration: null, sendStatus: "failed" } as Message;
    render(
      <MemoryRouter>
        <MessageBubble m={m} mine showReadReceipt={false} activeConvo={MARIE} retryMessage={retry} setLightboxPhoto={vi.fn()} onDelete={del} onLongPress={vi.fn()} />
        <ConversationRow convo={{ ...MARIE, notSent: { text: "", mime: "audio/mp4" } }} currentUserId="me" openConvo={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /tap to try again/i }));
    expect(retry).toHaveBeenCalledWith("n1");
    fireEvent.click(screen.getByRole("button", { name: "Delete this unsent message" }));
    expect(del).toHaveBeenCalledWith("optimistic-n1");
    expect(screen.getByTestId("row-preview").textContent).toBe("Not sent:Voice note");
  });
});

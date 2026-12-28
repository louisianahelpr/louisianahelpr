// NAVIGATION CONTRACT (asserted below): opening a thread PUSHES
// `/messages?chat=<jobId>&with=<userId>` (F27; it was `?chat=1`) carrying `state.threadOpen`, it does not replace. That
// changed deliberately. `replace: true` overwrote the `/messages` entry, so the
// hardware/gesture back left Messages entirely — and the list it eventually
// returned to still carried `?chat=1`, which MobileNav reads as "a thread is
// open" and hides the whole bottom dock for. Owner, on device: "Where is the
// bottom nav? I'm stuck here." `replace` is now reserved for RE-opening while
// the flag is already set (retry / desktop thread switch), so one open thread
// is always exactly one history entry. See src/pages/messages/constants.ts.
//
// The Messages inbox used to live in `useState` with `loading` initialised to
// `true`, so every navigation back to /messages blanked the list and refetched
// 200 rows + five RPCs from scratch (owner-reported: "Messages jumps/loads
// every time I go on it"). It is now a React Query query.
//
// These tests pin the property that fix depends on: with a warm cache the hook
// hands back the conversations on its FIRST render, with `loading` already
// false and no second fetch. If someone reintroduces local state — or drops the
// `cachedUser.id` fallback that makes the query key correct on frame one — the
// warm-cache test fails.

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { setConnectivity } from "@/lib/connectivity";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { NavigateFunction } from "react-router-dom";
import type { Conversation } from "@/components/messages/types";

/** A spy that also satisfies react-router's NavigateFunction overloads. */
const makeNavigate = () =>
  vi.fn() as unknown as NavigateFunction & ReturnType<typeof vi.fn>;

const fetchConversationsMock = vi.fn();
const buildDeepLinkPlaceholderMock = vi.fn();

vi.mock("./messagesData/loadConversations", () => ({
  fetchConversations: (...args: unknown[]) => fetchConversationsMock(...args),
  buildDeepLinkPlaceholder: (...args: unknown[]) =>
    buildDeepLinkPlaceholderMock(...args),
}));

// The thread loader's Supabase calls. A chainable stub: every builder method
// returns the chain, and awaiting it resolves to the table's canned result.
// `fromCalls` records which tables were read so a test can prove the thread's
// messages were actually requested.
const fromCalls: string[] = [];
const THREAD_ROWS = [
  {
    id: "m-1",
    job_id: "job-1",
    sender_id: "other-1",
    receiver_id: "user-1",
    content: "History from before the notification",
    created_at: "2026-08-17T09:00:00.000Z",
    read: true,
    is_system: false,
  },
];
vi.mock("@/integrations/supabase/client", () => {
  const chain = (result: unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "order", "limit", "lt", "lte", "like", "in", "update"]) {
      c[m] = () => c;
    }
    c.maybeSingle = () => Promise.resolve(result);
    c.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(res, rej);
    return c;
  };
  return {
    supabase: {
      from: (table: string) => {
        fromCalls.push(table);
        if (table === "messages") return chain({ data: THREAD_ROWS, error: null });
        return chain({ data: null, error: null });
      },
      auth: { refreshSession: () => Promise.resolve({ data: {}, error: null }) },
    },
  };
});

import { useMessagesData } from "./useMessagesData";

const CONVO: Conversation = {
  otherUserId: "other-1",
  otherUserName: "Dana R.",
  jobTitle: "Fix the fence",
  jobId: "job-1",
  lastMessage: "On my way",
  lastAt: "2026-08-17T10:00:00.000Z",
  unread: 2,
};

const USER_ID = "user-1";

function makeWrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function renderMessagesData(
  client: QueryClient,
  opts: {
    deepLinkJobId?: string | null;
    deepLinkUserId?: string | null;
    navigate?: NavigateFunction & ReturnType<typeof vi.fn>;
  } = {},
) {
  return renderHook(
    () =>
      useMessagesData({
        userId: null,
        // Mirrors the real page: `userId` is seeded by an effect, so the
        // already-cached auth user is what keys the query on frame one.
        cachedUser: { id: USER_ID },
        deepLinkJobId: opts.deepLinkJobId ?? null,
        deepLinkUserId: opts.deepLinkUserId ?? null,
        navigate: opts.navigate ?? makeNavigate(),
        scrollToBottom: vi.fn(),
        activeConvoRef: { current: null },
        chatContainerRef: { current: null },
      }),
    { wrapper: makeWrapper(client) },
  );
}

beforeEach(() => {
  fetchConversationsMock.mockReset();
  buildDeepLinkPlaceholderMock.mockReset();
  fetchConversationsMock.mockResolvedValue([CONVO]);
  fromCalls.length = 0;
});

describe("useMessagesData — inbox caching", () => {
  it("shows the skeleton only on a cold cache, then resolves the inbox", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result } = renderMessagesData(client);

    // Cold: nothing cached, so the page is entitled to its skeleton.
    expect(result.current.loading).toBe(true);
    expect(result.current.conversations).toEqual([]);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.conversations).toEqual([CONVO]);
    expect(fetchConversationsMock).toHaveBeenCalledTimes(1);
  });

  it("renders cached conversations on the first render of a revisit — no blank flash, no refetch", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const first = renderMessagesData(client);
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    first.unmount();

    // Re-entering /messages remounts the hook against the same cache.
    const second = renderMessagesData(client);

    // The assertion that matters: populated and NOT loading on render one.
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.conversations).toEqual([CONVO]);
    // Still inside the 60s staleTime, so the revisit costs zero requests.
    expect(fetchConversationsMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces a failed inbox fetch as loadError instead of an empty inbox", async () => {
    fetchConversationsMock.mockRejectedValue(new Error("permission denied"));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result } = renderMessagesData(client);

    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.conversations).toEqual([]);
  });

  // IPH-11 (audit 2026-12-27): opened with no signal and nothing kept, the inbox was grey boxes for as long as it lasted.
  // @mutate src/pages/messages/useMessagesData.ts |   const offlineEmpty = !online && conversationsPending && !allConversations; |   const offlineEmpty = false as boolean;
  it("offline with nothing kept says so (the error card's offline words); kept threads still show; back online it loads", async () => {
    let arrive: (c: Conversation[]) => void = () => {};
    fetchConversationsMock.mockImplementation(() => new Promise((r) => { arrive = r; }));
    setConnectivity(false);
    try {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { result } = renderMessagesData(client);
      expect(result.current.loading).toBe(false);
      expect(result.current.loadError).toBe(true);
      act(() => setConnectivity(true));
      expect(result.current.loading).toBe(true);
      expect(result.current.loadError).toBe(false);
      await act(async () => { arrive([CONVO]); });
      await waitFor(() => expect(result.current.conversations).toEqual([CONVO]));
      act(() => setConnectivity(false));
      expect(result.current.loadError).toBe(false);
      expect(result.current.conversations).toEqual([CONVO]);
    } finally {
      act(() => setConnectivity(true));
    }
  });

  it("setConversations writes through to the cache so optimistic edits survive a remount", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const first = renderMessagesData(client);
    await waitFor(() => expect(first.result.current.loading).toBe(false));

    // Same shape the mark-as-read / mute / patch callers use.
    first.result.current.setConversations((prev) =>
      prev.map((c) => ({ ...c, unread: 0 })),
    );
    await waitFor(() =>
      expect(first.result.current.conversations[0].unread).toBe(0),
    );
    first.unmount();

    const second = renderMessagesData(client);
    expect(second.result.current.conversations[0].unread).toBe(0);
  });
});

describe("useMessagesData — deep links against the cache", () => {
  it("opens a thread that is already in the cached inbox", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const navigate = makeNavigate();
    const { result } = renderMessagesData(client, {
      deepLinkJobId: CONVO.jobId,
      deepLinkUserId: CONVO.otherUserId,
      navigate,
    });

    await waitFor(() => expect(result.current.activeConvo).toEqual(CONVO));
    expect(navigate).toHaveBeenCalledWith("/messages?chat=job-1&with=other-1", {
      state: { threadOpen: true },
      replace: false,
    });
    expect(buildDeepLinkPlaceholderMock).not.toHaveBeenCalled();
  });

  // Owner-reported 2026-09-14: a message notification's link opened the right
  // thread and painted "Say hello. Send the first message…" over a thread with
  // 38 messages. The deep-link effect set the active thread and the URL flag
  // but never ran the loader the inbox tap runs, so `messages` stayed [].
  it("a deep-link open loads the thread's messages, exactly like an inbox tap", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result } = renderMessagesData(client, {
      deepLinkJobId: CONVO.jobId,
      deepLinkUserId: CONVO.otherUserId,
    });

    await waitFor(() => expect(result.current.activeConvo).toEqual(CONVO));
    await waitFor(() => expect(result.current.messages).toHaveLength(1));
    expect(fromCalls).toContain("messages");
    expect(result.current.messages[0].id).toBe("m-1");
    expect(result.current.chatLoading).toBe(false);
  });

  it("revalidates before falling back to a placeholder — a cached inbox that predates the thread must not render it as empty", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    // Warm the cache with an inbox that does NOT contain the deep-linked
    // thread (the "user just applied and was sent straight here" case).
    const warm = renderMessagesData(client);
    await waitFor(() => expect(warm.result.current.loading).toBe(false));
    warm.unmount();

    // The revalidation the deep link forces now returns the real thread.
    const fresh: Conversation = {
      ...CONVO,
      jobId: "job-2",
      otherUserId: "other-2",
      otherUserName: "Sam T.",
    };
    fetchConversationsMock.mockResolvedValue([CONVO, fresh]);
    buildDeepLinkPlaceholderMock.mockResolvedValue({ ...fresh, otherUserName: "Nobody" });

    const navigate = makeNavigate();
    const { result } = renderMessagesData(client, {
      deepLinkJobId: "job-2",
      deepLinkUserId: "other-2",
      navigate,
    });

    await waitFor(() => expect(result.current.activeConvo).toEqual(fresh));
    // Resolved from the refetch: the placeholder built alongside it (Q380) is
    // discarded, never inserted over the real thread.
    expect(fetchConversationsMock).toHaveBeenCalledTimes(2);
    expect(result.current.conversations.map((c) => c.otherUserName)).not.toContain("Nobody");
  });

  // Q380 (nightly-red #1719, 2026-09-24): "Message Helpr" right after a hire
  // links to a thread with no messages yet, which the confirming refetch can
  // never return. The placeholder used to be built only AFTER that refetch
  // settled, so the slow profile paid two full round-trip chains and the
  // thread had not opened 30s after the tap. It is now built in parallel.
  it("builds the placeholder while the confirming refetch is still in flight", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const warm = renderMessagesData(client);
    await waitFor(() => expect(warm.result.current.loading).toBe(false));
    warm.unmount();

    let releaseRefetch: (v: Conversation[]) => void = () => {};
    fetchConversationsMock.mockImplementation(
      () => new Promise<Conversation[]>((r) => { releaseRefetch = r; }),
    );
    const placeholder: Conversation = {
      otherUserId: "other-9",
      otherUserName: "New Person",
      jobTitle: "Brand new job",
      jobId: "job-9",
      lastMessage: "",
      lastAt: "2026-08-17T11:00:00.000Z",
      unread: 0,
    };
    buildDeepLinkPlaceholderMock.mockResolvedValue(placeholder);

    const { result } = renderMessagesData(client, {
      deepLinkJobId: "job-9",
      deepLinkUserId: "other-9",
    });

    await waitFor(() => expect(fetchConversationsMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(buildDeepLinkPlaceholderMock).toHaveBeenCalledTimes(1));
    // Still before the refetch settles: nothing opened yet.
    expect(result.current.activeConvo).toBeNull();
    releaseRefetch([CONVO]);
    await waitFor(() => expect(result.current.activeConvo).toEqual(placeholder));
  });

  it("falls back to a placeholder once the revalidation confirms there is no thread", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const placeholder: Conversation = {
      otherUserId: "other-9",
      otherUserName: "New Person",
      jobTitle: "Brand new job",
      jobId: "job-9",
      lastMessage: "",
      lastAt: "2026-08-17T11:00:00.000Z",
      unread: 0,
    };
    buildDeepLinkPlaceholderMock.mockResolvedValue(placeholder);

    const navigate = makeNavigate();
    const { result } = renderMessagesData(client, {
      deepLinkJobId: "job-9",
      deepLinkUserId: "other-9",
      navigate,
    });

    // Inbox settles first (job-9 is genuinely absent), then the deep link
    // forces its one confirming refetch before the placeholder is built.
    await waitFor(() => expect(result.current.loading).toBe(false));
    await waitFor(() =>
      expect(buildDeepLinkPlaceholderMock).toHaveBeenCalledTimes(1),
    );
    await waitFor(() =>
      expect(result.current.activeConvo).toEqual(placeholder),
    );
    expect(fetchConversationsMock).toHaveBeenCalledTimes(2);
    expect(result.current.conversations[0]).toEqual(placeholder);
    expect(navigate).toHaveBeenCalledWith("/messages?chat=job-9&with=other-9", {
      state: { threadOpen: true },
      replace: false,
    });
  });
});

// docs/OPEN.md Q333: a link to a person who deleted their account resolves to
// a placeholder with otherUserId null. When the inbox already has that job's
// deleted-account thread (it holds what I sent them), that thread opens, and
// no second, empty copy is prepended.
// @mutate src/pages/messages/useMessagesData.ts |         if (deletedThread) { |         if (false) {
describe("useMessagesData — deep link to a deleted account (Q333)", () => {
  it("opens the job's existing deleted-account thread instead of an empty placeholder", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const deletedThread: Conversation = {
      otherUserId: null,
      otherUserName: "Former member",
      jobTitle: "Paint the porch",
      jobId: "job-7",
      lastMessage: "See you Saturday",
      lastAt: "2026-08-17T12:00:00.000Z",
      unread: 0,
    };
    fetchConversationsMock.mockResolvedValue([CONVO, deletedThread]);
    buildDeepLinkPlaceholderMock.mockResolvedValue({
      ...deletedThread,
      lastMessage: "",
      lastAt: "2026-09-26T00:00:00.000Z",
    });

    const { result } = renderMessagesData(client, {
      deepLinkJobId: "job-7",
      deepLinkUserId: "gone-7",
    });

    await waitFor(() => expect(buildDeepLinkPlaceholderMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.activeConvo).toEqual(deletedThread));
    expect(result.current.conversations.filter((c) => c.jobId === "job-7")).toHaveLength(1);
  });
});

// Q380: build the placeholder only after the refetch settles again.
// @mutate src/pages/messages/useMessagesData.ts | const placeholderP = deepLinkUserId | await loadConversations(resolvedUserId);\n      const placeholderP = deepLinkUserId
// Proof this guard can fail: open the deep-linked thread by hand instead of
// through the ONE loader. The thread opens with zero messages — owner,
// 2026-09-14, "Say hello" painted over 38 messages.
// @mutate src/pages/messages/useMessagesData.ts |       void openConvo(match); |       setActiveConvo(match);\n      openThreadUrl(match);

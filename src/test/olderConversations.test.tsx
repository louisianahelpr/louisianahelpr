/**
 * FTU-0475: the inbox read only the newest 200 messages, so a thread that last spoke before those was in no list and
 * no search. "Load older conversations" brings the next 50 threads into the same list.
 *
 * @mutate src/pages/messages/messagesData/loadConversations.ts | ...olderUnread, ...olderThreads.filter((m) => !held.has(m.id))] | ...olderUnread]
 * @mutate src/lib/olderConversations.ts | more: rows.length > want, failed: false | more: false, failed: false
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpcMock = vi.fn();
let messageRows: Record<string, unknown>[] = [];
vi.mock("@/integrations/supabase/client", () => {
  const builder = (data: unknown) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "or", "order", "limit", "in", "eq", "not", "is", "neq", "gt", "maybeSingle"]) b[m] = () => b;
    b.then = (ok?: (v: unknown) => unknown, no?: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok, no);
    return b;
  };
  return {
    supabase: {
      from: (table: string) => builder(table === "messages" ? messageRows : []),
      rpc: (fn: string, args: unknown) => rpcMock(fn, args),
    },
  };
});
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: async () => new Set<string>() }));
vi.mock("@/lib/threadMutes", () => ({ getMutedThreadMap: async () => new Map(), threadMuteKey: (a: string, b: string) => `${a}_${b}` }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { fetchConversations } from "@/pages/messages/messagesData/loadConversations";
import { LoadOlderConversations } from "@/components/messages/LoadOlderConversations";
import { askForOlderConversations, resetOlderConversations } from "@/lib/olderConversations";
import { report } from "@/lib/errorLogger";

const ME = "me", ANN = "ann";
const msg = (id: string, job: string, day: number) => ({
  id, job_id: job, sender_id: ANN, receiver_id: ME, content: id, read: true, is_system: false,
  created_at: new Date(Date.UTC(2026, 0, 1) + day * 86_400_000).toISOString(), attachment_url: null, attachment_mime: null,
});
let older: { data: unknown; error: unknown };
const thumb = () => ({ current: false });
const inbox = async () => (await fetchConversations(ME, thumb())).map((c) => c.jobId);

beforeEach(() => {
  resetOlderConversations();
  vi.mocked(report).mockClear();
  messageRows = Array.from({ length: 200 }, (_, i) => msg(`new-${i}`, "job-new", 400 - i));
  older = { data: [msg("old-1", "job-old", 5)], error: null };
  rpcMock.mockReset().mockImplementation(async (fn: string) => (fn === "get_older_conversations" ? older : { data: [], error: null }));
});

const button = () => render(
  <QueryClientProvider client={new QueryClient()}><LoadOlderConversations userId={ME} searching={false} /></QueryClientProvider>,
);

describe("threads older than the newest 200 messages (FTU-0475)", () => {
  it("offers them, then lists them after a tap", async () => {
    button();
    expect(await inbox()).toEqual(["job-new"]);
    fireEvent.click(await screen.findByRole("button", { name: "Load older conversations" }));
    expect(await inbox()).toEqual(["job-new", "job-old"]);
    // The last page is already in the list above, so the offer goes with it.
    await act(async () => {});
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks nothing when the inbox already holds everything", async () => {
    messageRows = messageRows.slice(0, 199);
    await inbox();
    expect(rpcMock.mock.calls.some(([fn]) => fn === "get_older_conversations")).toBe(false);
  });

  it("a failed page keeps the inbox, says so, and asks for the same page again", async () => {
    button();
    older = { data: null, error: { code: "57014", message: "timeout" } };
    askForOlderConversations(ME);
    expect(await inbox()).toEqual(["job-new"]);
    expect(report).toHaveBeenCalled();
    older = { data: [msg("old-1", "job-old", 5)], error: null };
    fireEvent.click(await screen.findByRole("button", { name: "Couldn’t load older conversations. Try again." }));
    expect(await inbox()).toEqual(["job-new", "job-old"]);
    expect(rpcMock.mock.calls.filter(([fn]) => fn === "get_older_conversations").map(([, a]) => (a as { p_limit: number }).p_limit)).toEqual([51, 51]);
  });

  it("stays quiet where the server function is not there yet", async () => {
    button();
    older = { data: null, error: { code: "PGRST202", message: "Could not find the function public.get_older_conversations" } };
    askForOlderConversations(ME);
    expect(await inbox()).toEqual(["job-new"]);
    expect(report).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

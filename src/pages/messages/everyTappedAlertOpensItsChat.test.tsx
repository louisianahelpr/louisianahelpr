/**
 * MNO-03 (messages audit 12-27): with a chat open, tapping an alert about another chat closed the open one and left the
 * member on the list, because the page opened one link per visit. Every tapped link opens its own chat now, the same
 * one tapped twice included, and a link still being looked up never replaces a chat the member opened meanwhile.
 *
 * @mutate src/pages/messages/useMessagesDeepLink.ts |   return { linkTurn: names ? key : FIRST_LINK, freshLink: names && !byBack }; |   return { linkTurn: FIRST_LINK, freshLink: names && !byBack };
 * @mutate src/pages/messages/useMessagesData.ts |       if (stale()) return; // the member opened another chat by hand meanwhile: never swap it under them (MNO-03) |       // nothing
 * @mutate src/pages/messages/Messages.tsx |     if (wasFlagged && !threadFlagInUrl && !freshLink) setActiveConvo(null); |     if (wasFlagged && !threadFlagInUrl) setActiveConvo(null);
 */
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, useNavigate, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import type { Conversation } from "@/components/messages/types";

const list = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("./messagesData/loadConversations", () => ({
  fetchConversations: () => list.fetch(),
  buildDeepLinkPlaceholder: async () => ({ problem: "gone" }),
  buildTeamThreadPlaceholder: async () => ({ problem: "gone" }),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "order", "limit", "lt", "lte", "gt", "like", "in", "is", "update"]) c[m] = () => c;
    c.maybeSingle = async () => ({ data: null, error: null });
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    return c;
  };
  return { supabase: { from: chain, rpc: async () => ({ data: [], error: null }) } };
});

import { useMessagesData } from "./useMessagesData";
import { useLinkTurn, useMessagesDeepLink } from "./useMessagesDeepLink";

const convo = (jobId: string, otherUserId: string): Conversation => ({
  jobId, otherUserId, otherUserName: otherUserId, jobTitle: jobId, lastMessage: "hi", lastAt: "2026-12-27T10:00:00.000Z", unread: 0,
});
const A = convo("job-a", "ann");
const B = convo("job-b", "bo");
const C = convo("job-c", "cy");
const linkTo = (c: Conversation) => `/messages?jobId=${c.jobId}&userId=${c.otherUserId}`;

/** What Messages.tsx does with its address, on the real browser history. */
function page(url: string) {
  window.history.replaceState(null, "", url);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const activeConvoRef = { current: null as Conversation | null };
  return renderHook(() => {
    const go = useNavigate();
    const [params] = useSearchParams();
    const { deepLinkJobId, deepLinkUserId, deepLinkTeamUserId } = useMessagesDeepLink(params);
    const { linkTurn, freshLink } = useLinkTurn(params);
    const data = useMessagesData({
      userId: "me", cachedUser: { id: "me" }, deepLinkJobId, deepLinkUserId, deepLinkTeamUserId, linkTurn,
      navigate: go, scrollToBottom: vi.fn(), activeConvoRef, chatContainerRef: { current: null },
    });
    return { ...data, go, freshLink };
  }, {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><BrowserRouter>{children}</BrowserRouter></QueryClientProvider>,
  });
}

beforeEach(() => { localStorage.clear(); list.fetch.mockReset(); list.fetch.mockResolvedValue([A, B]); });
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

describe("every tapped alert opens its own chat (MNO-03)", () => {
  it("a second alert while a chat is open opens that chat, and tapping the first again opens the first", async () => {
    const { result } = page(linkTo(A));
    const open = () => result.current.activeConvo?.otherUserId;
    await waitFor(() => expect(open()).toBe("ann"));
    await act(async () => { result.current.go(linkTo(B)); });
    expect(open()).toBe("bo");
    expect(window.location.search).toBe("?chat=job-b&with=bo");
    await act(async () => { result.current.go(linkTo(A)); });
    expect(open()).toBe("ann");
    await act(async () => { result.current.go(linkTo(A)); });
    expect(open()).toBe("ann");
  });

  it("after an alert, the chat this page was opened on is not opened again", async () => {
    const { result } = page("/messages?chat=job-a&with=ann");
    await waitFor(() => expect(result.current.activeConvo?.otherUserId).toBe("ann"));
    await act(async () => { result.current.go(linkTo(B)); });
    expect(result.current.activeConvo?.otherUserId).toBe("bo");
    act(() => { result.current.setActiveConvo(null); });
    await act(async () => { result.current.go("/messages"); });
    expect(result.current.activeConvo).toBeNull();
  });

  it("an alert opened first on a plain inbox does not reopen anything when its address goes", async () => {
    const { result } = page("/messages");
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { result.current.go(linkTo(B)); });
    expect(result.current.activeConvo?.otherUserId).toBe("bo");
    act(() => { result.current.setActiveConvo(null); });
    await act(async () => { result.current.go("/messages"); });
    expect(result.current.activeConvo).toBeNull();
  });

  it("a chat opened by hand while the alert is looked up stays open", async () => {
    const { result } = page("/messages");
    await waitFor(() => expect(result.current.loading).toBe(false));
    let found: (rows: Conversation[]) => void = () => {};
    list.fetch.mockReturnValue(new Promise<Conversation[]>((resolve) => { found = resolve; }));
    await act(async () => { result.current.go(linkTo(C)); }); // not in the list yet: looked up
    await act(async () => { void result.current.openConvo(A); });
    await act(async () => { found([A, B, C]); });
    expect(result.current.activeConvo?.otherUserId).toBe("ann");
  });

  it("Back to an address that once named a chat is not a new alert, and Messages closes a chat only without one", async () => {
    const { result } = page("/messages");
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { result.current.go(linkTo(B)); });
    await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)); });
    expect(window.location.search).toContain("jobId=job-b");
    expect(result.current.freshLink).toBe(false);
    const src = blankComments(readFileSync("src/pages/messages/Messages.tsx", "utf8"));
    expect(src).toContain("if (wasFlagged && !threadFlagInUrl && !freshLink) setActiveConvo(null);");
  });
});

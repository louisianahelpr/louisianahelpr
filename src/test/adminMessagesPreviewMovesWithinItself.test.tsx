/**
 * press-every-control 51303077494: in the Messages preview, "To do", "Jobs" and "Declutter" and every order chat row did
 * nothing but say "this would open another screen". They move by setSearchParams, which the router resolves against the
 * address the screen is on (/admin/preview/messages), and the preview only let /messages through. Opened, an order chat
 * then had no sample to draw.
 */
// @mutate src/pages/admin/preview/MessagesPreviewPage.tsx |     if (u.pathname !== "/messages" && u.pathname !== PREVIEW_PATH) return null; |     if (u.pathname !== "/messages") return null;
// @mutate src/pages/admin/preview/messagesPreviewSamples.ts |       declutter_order_talk_view: (body: Record<string, unknown>) => declutterOrderTalk(body.p_order_id, ago),\n |
// @mutate src/pages/admin/preview/messagesPreviewBackend.ts | const QUIET_RPCS = new Set(["declutter_mark_talk_read"]); | const QUIET_RPCS = new Set<string>();
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const toasts = vi.hoisted(() => [] as string[]);
vi.mock("sonner", async (orig) => {
  const real = await orig<typeof import("sonner")>();
  const say = (msg: string) => { toasts.push(String(msg)); return msg; };
  return { ...real, toast: Object.assign(say, real.toast, { error: say, success: say, warning: say }) };
});
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), track: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "11111111-1111-4111-8111-111111111111" }, isLoading: false, isAdmin: true, adminStatus: "admin", profile: null, profileQuery: { status: "success", fetchStatus: "idle" }, refresh: async () => undefined }),
}));

import MessagesPreviewPage from "@/pages/admin/preview/MessagesPreviewPage";
import { messagesPreviewChecks } from "@/pages/admin/preview/messagesPreviewBackend";

const realFetch = globalThis.fetch;
let unlisted: string[] = [];
let sent: string[] = [];
let at = "";
function Where() {
  const l = useLocation();
  at = l.pathname + l.search;
  return null;
}
beforeEach(() => {
  Element.prototype.scrollTo = function scrollTo() {};
  Element.prototype.scrollIntoView = function scrollIntoView() {};
  toasts.length = 0; unlisted = []; sent = [];
  messagesPreviewChecks.onUnlisted = (what) => unlisted.push(what);
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    sent.push(input instanceof Request ? input.url : String(input));
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});
/** An order chat row's own move: ?order_talk=<id> on the address it is on (DeclutterOrderTalkInbox.tsx). */
const chat = (n: number) => `/admin/preview/messages?stage=inbox&side=poster&order_talk=00000000-0000-4000-d000-00000000000${n}`;
const open = (address = "/admin/preview/messages") =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[address]}>
        <Where />
        <Routes><Route path="/admin/preview/messages" element={<MessagesPreviewPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
afterEach(() => { cleanup(); globalThis.fetch = realFetch; messagesPreviewChecks.onUnlisted = undefined; });

const chip = (value: string) => document.querySelector<HTMLElement>(`[data-inbox-chip="${value}"]`);

describe("the Messages preview moves within itself", () => {
  it.each(["todo", "jobs", "declutter"])("the %s chip filters the list and stays on the preview", async (value) => {
    open();
    await waitFor(() => expect(chip(value)).toBeTruthy(), { timeout: 10_000 });
    fireEvent.click(chip(value)!);
    await waitFor(() => expect(chip(value)).toHaveAttribute("aria-pressed", "true"));
    // What the section reads settles before the preview is taken down.
    await new Promise((r) => setTimeout(r, 800));
    expect(at).toMatch(new RegExp(`^/admin/preview/messages\\?.*section=${value}`));
    expect(toasts).toEqual([]);
  });

  // The list is drawn by height, so its rows are not in jsdom; the chat is opened at the address a row moves to.
  it.each([1, 2, 3, 4])("order chat %i opens with its messages, from the sample alone", async (n) => {
    open(chat(n));
    expect(await screen.findByText("Yes, any time after 9.", undefined, { timeout: 10_000 })).toBeTruthy();
    expect(at).toContain("order_talk=");
    // Nothing left for the sheet to wait on, and nothing asked of the real backend.
    await new Promise((r) => setTimeout(r, 1500));
    expect(unlisted).toEqual([]);
    expect(toasts).toEqual([]);
    expect(sent.filter((u) => u.includes("order_talk"))).toEqual([]);
  });
});

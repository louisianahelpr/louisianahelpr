/**
 * SHO-414: an open shop chat downloaded its whole history again every 15 seconds. The first read is the newest 100, each
 * check after it asks only for what came after the newest message held, and "Show earlier" adds the part before.
 * The server half is src/test/pglite/shopsTalkPages.pglite.mjs.
 *
 * @mutate src/components/shops/ShopTalk.tsx | last ? { after: last.created_at } : {} | {}
 * @mutate src/components/shops/ShopTalk.tsx | qc.setQueryData<ShopTalkView>(key, (now) => joinShopTalk(now, part)); | qc.setQueryData<ShopTalkView>(key, part);
 * @mutate src/components/shops/ShopTalk.tsx |     el.scrollTop = el.scrollHeight - heightBefore.current; |     el.scrollTop = 0;
 * @mutate src/lib/shops/talk.ts |   if (!isMissingRpcNamed(page.error, "shops_talk_page")) { |   if (true) {
 * @mutate src/lib/shops/talkPages.ts |     return newer ?? m; |     return m;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const TALK = "11111111-1111-4111-8111-111111111111";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { ShopTalkFromLink } from "./ShopTalk";
import { joinShopTalk } from "@/lib/shops/talkPages";
import type { ShopTalkView } from "@/lib/shops/talk";

const at = (n: number) => new Date(Date.UTC(2026, 11, 1, 10, n)).toISOString();
const msg = (n: number) => ({ id: `m${n}`, mine: false, body: `message ${n}`, created_at: at(n) });
const all = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(from + i));
const view = (messages: ReturnType<typeof msg>[], has_earlier: boolean | null) =>
  ({ talk_id: TALK, shop_id: "s1", side: "buyer", other_label: "Ruth's Bakery", open: true, messages, has_earlier }) as ShopTalkView;

let sent = all(1, 250);
let deployed = true;
beforeEach(() => {
  sent = all(1, 250);
  deployed = true;
  rpc.mockReset();
  rpc.mockImplementation(async (name: string, args: Record<string, string> = {}) => {
    if (name === "shops_talk_view") return { data: view(sent, null), error: null };
    if (name !== "shops_talk_page") return { data: name === "shops_my_talks" ? [] : null, error: null };
    if (!deployed) return { data: null, error: { code: "PGRST202", message: "Could not find the function public.shops_talk_page(p_talk_id) in the schema cache" } };
    if (args.p_after) return { data: view(sent.filter((m) => m.created_at > args.p_after), null), error: null };
    const end = args.p_before ? sent.findIndex((m) => m.id === args.p_before) : sent.length;
    return { data: view(sent.slice(Math.max(0, end - 100), end), end > 100), error: null };
  });
});

const pageCalls = () => rpc.mock.calls.filter((c) => c[0] === "shops_talk_page").map((c) => c[1]);
async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/shops/s1?talk=${TALK}`]}><ShopTalkFromLink /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText("message 250");
  return { poll: () => act(async () => { await qc.refetchQueries({ queryKey: ["shops", "talk", TALK] }); }) };
}
const bubbles = () => [...document.querySelectorAll("[data-shop-talk-bubble]")].map((b) => b.textContent);

describe("SHO-414: an open shop chat is read in parts", () => {
  it("opens on the newest 100, and each check asks only for what came after them", async () => {
    const { poll } = await mount();
    expect(bubbles()).toHaveLength(100);
    expect(pageCalls()).toEqual([{ p_talk_id: TALK }]);
    await poll();
    expect(pageCalls()[1]).toEqual({ p_talk_id: TALK, p_after: at(250) });
    expect(bubbles()).toHaveLength(100);
    sent = [...sent, msg(251)];
    await poll();
    await waitFor(() => expect(bubbles()).toHaveLength(101));
    expect(bubbles().slice(-1)[0]).toBe("message 251");
    // The check says nothing about older messages, so the way to them stays.
    expect(screen.getByRole("button", { name: "Show earlier messages" })).toBeInTheDocument();
    await poll();
    expect(pageCalls().slice(-1)[0]).toEqual({ p_talk_id: TALK, p_after: at(251) });
    expect(rpc.mock.calls.some((c) => c[0] === "shops_talk_view")).toBe(false);
  });

  it("Show earlier adds the part before, keeps the place in the list, and goes away at the start of the chat", async () => {
    const { poll } = await mount();
    const list = document.querySelector<HTMLElement>("[data-shop-talk-scroll]")!;
    Object.defineProperty(list, "scrollHeight", { configurable: true, get: () => bubbles().length * 50 });
    list.scrollTop = 30;
    fireEvent.click(screen.getByRole("button", { name: "Show earlier messages" }));
    await waitFor(() => expect(bubbles()).toHaveLength(200));
    expect(bubbles()[0]).toBe("message 51");
    expect(list.scrollTop).toBe(200 * 50 - (100 * 50 - 30));
    fireEvent.click(await screen.findByRole("button", { name: "Show earlier messages" }));
    await waitFor(() => expect(bubbles()).toHaveLength(250));
    expect(pageCalls().slice(-1)[0]).toEqual({ p_talk_id: TALK, p_before: "m51" });
    expect(screen.queryByRole("button", { name: "Show earlier messages" })).toBeNull();
    expect(document.activeElement).toBe(list);
    // The next check keeps what was brought in.
    await poll();
    expect(bubbles()).toHaveLength(250);
  });

  it("a server without the new read still shows the whole chat", async () => {
    deployed = false;
    await mount();
    expect(bubbles()).toHaveLength(250);
    expect(screen.queryByRole("button", { name: "Show earlier messages" })).toBeNull();
  });

  it("joins by id: an overlap shows once, the newer copy wins, and a late one lands in its place", () => {
    const joined = joinShopTalk(view([msg(1), msg(3)], true), view([{ ...msg(3), body: "changed" }, msg(2)], null));
    expect(joined.messages.map((m) => m.body)).toEqual(["message 1", "message 2", "changed"]);
    expect(joined.has_earlier).toBe(true);
  });
});

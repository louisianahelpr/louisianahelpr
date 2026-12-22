/**
 * SHO-390 / SHO-391 / SHO-400, the client half (the database half is
 * src/test/pglite/sho390ShopChatAboutRemovePages.pglite.mjs).
 * @mutate src/lib/shops/talk.ts | p_before_id: | p_before_idx:
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { SHOP_TALKS_PAGE, fetchMyShopTalks, sendShopTalkMessage } from "@/lib/shops/talk";
import { useMyShopTalks } from "@/lib/shops/useMyShopTalks";
import { OlderShopTalks } from "@/components/shops/OlderShopTalks";

const row = (n: number) => ({
  talk_id: `t${n}`, shop_id: `s${n}`, side: "shop", other_label: `Buyer ${n}`,
  last_at: new Date(Date.UTC(2026, 11, 20, 12, 0, 0) - n * 60_000).toISOString(), last_mine: false, unread: false,
});

function List() {
  const talks = useMyShopTalks("shop");
  return (
    <>
      <ul>{(talks.data ?? []).map((t) => <li key={t.talk_id}>{t.other_label}</li>)}</ul>
      <OlderShopTalks talks={talks} />
    </>
  );
}
const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => rpc.mockReset());
afterEach(cleanup);

describe("SHO-400: every chat is reachable, a page at a time", () => {
  it("a full first page offers older chats, and the next read starts after the last row", async () => {
    const all = Array.from({ length: SHOP_TALKS_PAGE + 3 }, (_, i) => row(i));
    rpc.mockImplementation(async (_fn: string, args: { p_before: string | null }) => ({
      data: args?.p_before ? all.slice(SHOP_TALKS_PAGE) : all.slice(0, SHOP_TALKS_PAGE), error: null,
    }));
    wrap(<List />);
    fireEvent.click(await screen.findByRole("button", { name: "Show older chats" }));
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(SHOP_TALKS_PAGE + 3));
    const last = all[SHOP_TALKS_PAGE - 1];
    expect(rpc.mock.calls[1]).toEqual(["shops_my_talks", { p_before: last.last_at, p_before_id: last.talk_id, p_side: "shop" }]);
    expect(screen.queryByRole("button", { name: "Show older chats" })).toBeNull();
  });

  it("a short first page offers nothing more", async () => {
    rpc.mockResolvedValue({ data: [row(1)], error: null });
    wrap(<List />);
    await screen.findByText("Buyer 1");
    expect(screen.queryByRole("button", { name: "Show older chats" })).toBeNull();
  });

  it("the plain read asks for the first page of both sides", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await fetchMyShopTalks();
    expect(rpc.mock.calls[0][0]).toBe("shops_my_talks");
  });
});

describe("SHO-390: a message says which order it is about", () => {
  it("sends the order it was opened from, and nothing extra without one", async () => {
    rpc.mockResolvedValue({ data: "m1", error: null });
    await sendShopTalkMessage("t1", "Hi", { kind: "order", id: "o1" });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_talk_id: "t1", p_body: "Hi", p_about_order_id: "o1" });
    await sendShopTalkMessage("t1", "Hi");
    expect(rpc.mock.calls[1][1]).toEqual({ p_talk_id: "t1", p_body: "Hi" });
  });
});

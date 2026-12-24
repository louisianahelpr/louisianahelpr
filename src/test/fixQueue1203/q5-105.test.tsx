/**
 * Fix queue 1203 Q5-105: shop chats (ShopTalk sheet, the owner's Messages card, Messages -> Shops rows).
 *
 *   SHO-406  the shop side gets its own empty line, "Message this shopper" when the name is hidden, "Chat" while loading.
 *   SHO-407  the unread dot (role status, "Unread") and rowAge on both surfaces; no " · New" text and no "New" pill.
 *   SHO-409  two row skeletons while the list loads, never a blank pane.
 *   SHO-410  a sheet opened by a push closes by going back, so Back afterwards leaves the page.
 *   SHO-413  the quote line comes from i18n, the box is focused with the cursor at the end, and a sent quote says
 *            where the answer comes.
 * @mutate src/lib/i18n/enMessages.ts | "msg.shop.shopLast": "The shop wrote last" | "msg.shop.shopLast": "New"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const TALK = "11111111-1111-4111-8111-111111111111";
const send = vi.hoisted(() => vi.fn(async () => undefined));
const view = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
const rows = vi.hoisted(() => ({ current: [] as unknown[], pending: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/shops/talk", () => ({
  SHOP_TALKS_PAGE: 50,
  MY_SHOP_TALKS_KEY: ["shops", "my-talks"],
  fetchMyShopTalks: vi.fn(() => (rows.pending ? new Promise(() => undefined) : Promise.resolve(rows.current))),
  openShopTalk: vi.fn(async () => TALK),
  openShopOrderTalk: vi.fn(),
  openShopRequestTalk: vi.fn(),
  sendShopTalkMessage: send,
  fetchShopTalk: async () => view.current,
  markShopTalkRead: async () => undefined,
}));

import { ShopMessageButton, ShopTalkFromLink, ShopTalksCard, shopTalkTitle } from "@/components/shops/ShopTalk";
import { ShopTalkRows, shopTalkRowLine } from "@/components/messages/ShopTalkInbox";

const BUYER_VIEW = { talk_id: TALK, shop_id: "s1", side: "buyer", other_label: "Bayou Consignment", open: true, messages: [] };
const SHOP_VIEW = { talk_id: TALK, shop_id: "s1", side: "shop", other_label: "A shopper", open: true, messages: [] };
const ROW = { talk_id: TALK, side: "shop", other_label: "Mae", last_at: new Date(Date.now() - 2 * 3600_000).toISOString(), last_mine: false, unread: true };

let loc = { pathname: "", search: "" };
function Spy() { const l = useLocation(); loc = { pathname: l.pathname, search: l.search }; return null; }

function mount(ui: React.ReactNode, entries: string[] = ["/shops/s1"]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let nav: ReturnType<typeof useNavigate> | null = null;
  function Grab() { nav = useNavigate(); return null; }
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Routes><Route path="*" element={<>{ui}<Spy /><Grab /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { back: () => act(() => { nav!(-1); }) };
}

beforeEach(() => { vi.clearAllMocks(); view.current = BUYER_VIEW; rows.current = [ROW]; rows.pending = false; });

describe("fix queue Q5-105: shop chats", () => {
  it("SHO-406 shop side: its own empty line, 'Message this shopper' for a hidden name, 'Chat' while loading", async () => {
    expect(shopTalkTitle(undefined)).toBe("Chat");
    expect(shopTalkTitle({ side: "buyer", other_label: "Bayou Consignment" })).toBe("Message Bayou Consignment");
    view.current = SHOP_VIEW;
    mount(<ShopTalkFromLink />, [`/shops/s1?talk=${TALK}`]);
    expect(await screen.findByText("Message this shopper")).toBeTruthy();
    expect(screen.queryByText("Message A shopper")).toBeNull();
    expect(screen.getByText("No messages yet. You can let them know when their order is ready or answer a pickup question.")).toBeTruthy();
    expect(screen.queryByText(/Ask about an item, an order or a pickup time/)).toBeNull();
  });

  it("SHO-407 unread is the dot (role status 'Unread') with rowAge on the owner card and the inbox row", async () => {
    mount(<><ShopTalksCard /><ShopTalkRows empty={null} /></>);
    await waitFor(() => expect(screen.getAllByRole("status", { name: "Unread" })).toHaveLength(2));
    expect(screen.getAllByText("2h")).toHaveLength(2);
    expect(screen.queryByText(/· New/)).toBeNull();
    expect(screen.queryByText("New")).toBeNull();
  });

  it("SHO-409 the Shops list shows two row placeholders while it loads, never a blank pane", async () => {
    rows.pending = true;
    mount(<ShopTalkRows empty={null} />);
    const loading = await screen.findByRole("status", { name: "Loading your shop chats" });
    expect(loading.children).toHaveLength(2);
  });

  it("SHO-410 a chat opened with Message closes by going back, so the next Back leaves the page", async () => {
    view.current = BUYER_VIEW;
    const { back } = mount(<><ShopMessageButton shopId="s1" /><ShopTalkFromLink /></>, ["/declutter", "/shops/s1"]);
    fireEvent.click(screen.getByRole("button", { name: "Message" }));
    await screen.findByText("Message Bayou Consignment");
    expect(loc.search).toBe(`?talk=${TALK}`);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    await waitFor(() => expect(loc.search).toBe(""));
    expect(loc.pathname).toBe("/shops/s1");
    back();
    await waitFor(() => expect(loc.pathname).toBe("/declutter"));
  });

  it("SHO-413 the quote line is an i18n key, the box is focused at the end, and a sent quote says where the answer comes", async () => {
    const es = readFileSync(resolve(__dirname, "../../lib/i18n/esMessages.ts"), "utf8");
    expect(es).toMatch(/"msg\.shop\.quoteDraft": "Quisiera un presupuesto/);
    mount(<ShopTalkFromLink />, [`/shops/s1?talk=${TALK}&ask=quote`]);
    await screen.findByText("Message Bayou Consignment");
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    expect(box.value).toBe("I'd like a quote to help sell my items: ");
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(box.selectionStart).toBe(box.value.length);
    fireEvent.change(box, { target: { value: `${box.value}a garage full` } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Sent. Bayou Consignment answers here, and we'll let you know.")).toBeTruthy();
  });

  it("SHO-408 (line part) a shopper reads who wrote last without 'A shop'; the owner reads Your shop and whose turn", () => {
    expect(shopTalkRowLine({ side: "buyer", last_mine: false })).toBe("The shop wrote last");
    expect(shopTalkRowLine({ side: "buyer", last_mine: true })).toBe("You wrote last");
    expect(shopTalkRowLine({ side: "shop", last_mine: false })).toBe("Your shop · Waiting on your answer");
    expect(shopTalkRowLine({ side: "shop", last_mine: true })).toBe("Your shop · You answered");
  });
});

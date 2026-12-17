/**
 * Deep audit Shops 12-03, the shop chat sheet (lane ml-sho-10):
 * - SHO-393: the sheet works like the Declutter order chat: one pinned row (rounded box + icon Send), the sheet's X as
 *   the only close, the count only from 900 characters, day dividers, the job chats' bubble look, and who · when plus
 *   Report on a line under the bubble (never inside it).
 * - SHO-394: the contact filter's refusal is said by its reason in plain words, and the same words show under the box
 *   while typing, before Send.
 * - SHO-399: the block refusal never names a block.
 * - SHO-392: the chat's refusals read in Spanish.
 * - SHO-388: reading a chat outside Messages tells the Messages badge the fresh unread count at once.
 *
 * @mutate src/components/shops/ShopTalk.tsx |                   <p className="mt-0.5 flex items-center gap-1 px-1 text-ds-11 text-muted-foreground" data-shop-talk-meta=""> |                   <p className="mt-0.5 flex items-center gap-1 px-1 text-ds-11 text-muted-foreground">
 * @mutate src/components/shops/ShopTalk.tsx |                 {!refusal && leak && <p id={`shop-talk-leak-${talkId}`} | {false && leak && <p id={`shop-talk-leak-${talkId}`}
 * @mutate src/lib/shops/errors.ts |   if (chat && /does not allow contact details in Shops\.$/.test(message)) return shopChatLeakWords(chat[1]) ?? message; |   if (chat && false) return message;
 * @mutate src/lib/shops/errors.ts |   talk_blocked: "You can't message in this chat right now.", |   talk_blocked: "You can't message each other because one of you blocked the other.",
 * @mutate src/lib/shops/errors.ts |   talk_blocked: "msg.shop.errBlocked", |   talk_blocked_x: "msg.shop.errBlocked",
 * @mutate src/lib/shops/talkUnread.ts |   if (messagesSummaryMounted) return; |   return;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const TALK = "11111111-1111-4111-8111-111111111111";
// shops_my_talks (the badge's re-read, SHO-388): one chat, read.
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: [{ talk_id: "t", unread: false }], error: null })) } }));
vi.mock("@/lib/shops/talk", () => ({
  MY_SHOP_TALKS_KEY: ["shops", "my-talks"],
  fetchMyShopTalks: vi.fn(async () => []),
  openShopTalk: vi.fn(),
  sendShopTalkMessage: vi.fn(),
  blockShopTalkOther: vi.fn(),
  markShopTalkRead: vi.fn(async () => undefined),
  fetchShopTalk: vi.fn(async () => ({
    talk_id: TALK, shop_id: "s1", side: "buyer", other_label: "Mae's Bakery", open: true,
    messages: [
      { id: "m1", mine: true, body: "Hi there", created_at: "2026-11-04T15:00:00Z" },
      { id: "m2", mine: false, body: "Hello back", created_at: "2026-11-05T15:00:00Z" },
    ],
  })),
}));

import { ShopTalkFromLink } from "@/components/shops/ShopTalk";
import { SHOP_TALKS_UNREAD_EVENT } from "@/lib/shops/talkUnread";
import { SHOPS_ERROR_COPY, shopsErrorMessage } from "@/lib/shops/errors";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/shops/s1?talk=${TALK}`]}><ShopTalkFromLink /></MemoryRouter>
    </QueryClientProvider>,
  );
}

const leakSentence = (reason: string) =>
  `${reason} in the message. Keep phone numbers, emails and payment out of the chat; Louisiana Helpr does not allow contact details in Shops.`;

afterEach(() => { __resetLangForTests(); });

describe("SHO-393: the shop chat sheet works like the other chats", () => {
  it("SHO-393 one pinned composer row, no footer Close, day dividers, and who · when + Report under the bubble", async () => {
    mount();
    await screen.findByText("Hello back");
    const box = screen.getByLabelText("Message");
    expect(box.getAttribute("placeholder")).toBe("Write to the shop");
    const send = screen.getByRole("button", { name: "Send" });
    expect(send.closest("form")).toBe(box.closest("form"));
    // The sheet's own X is the one Close (no footer Close button).
    expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(1);
    expect(document.querySelectorAll("[data-shop-talk-day]")).toHaveLength(2);
    const theirs = document.querySelector("[data-shop-talk-bubble='theirs']") as HTMLElement;
    expect(theirs.textContent).toBe("Hello back");
    const metas = document.querySelectorAll("[data-shop-talk-meta]");
    expect(metas).toHaveLength(2);
    expect(metas[0].textContent).toMatch(/^You · /);
    expect(metas[1].textContent).toMatch(/^Mae's Bakery · /);
    const report = screen.getByRole("button", { name: "Report this message from Mae's Bakery" });
    expect(metas[1].contains(report)).toBe(true);
    expect(report.className).toContain("min-h-11");
    expect(document.querySelector("[data-shop-talk-count]")).toBeNull();
  });
});

describe("SHO-388: the Messages badge drops when a chat is read outside Messages", () => {
  it("SHO-388 the shop page's chat sheet tells the badge the fresh unread count after its read mark", async () => {
    const seen: unknown[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ unread: number }>).detail.unread);
    window.addEventListener(SHOP_TALKS_UNREAD_EVENT, on);
    try {
      mount();
      await screen.findByText("Hello back");
      await waitFor(() => expect(seen).toEqual([0]));
    } finally {
      window.removeEventListener(SHOP_TALKS_UNREAD_EVENT, on);
    }
  });
});

describe("SHO-394: the contact filter in plain words, before and after Send", () => {
  it("SHO-394 each server reason maps to one plain line, never 'Off-platform ... detected'", () => {
    expect(shopsErrorMessage({ message: leakSentence("Off-platform payment intent detected"), code: "23514" }))
      .toBe("Shop orders are paid through Louisiana Helpr checkout, so the chat can't arrange another way to pay. Take that part out to send.");
    expect(shopsErrorMessage({ message: leakSentence("Off-platform payment service mentioned"), code: "23514" }))
      .toBe("Shop orders are paid through Louisiana Helpr checkout, so the chat can't arrange another way to pay. Take that part out to send.");
    expect(shopsErrorMessage({ message: leakSentence("Phone number detected"), code: "23514" }))
      .toBe("Take the phone number out to send this. Keeping the chat in the app keeps your order protected.");
    expect(shopsErrorMessage({ message: leakSentence("Email address detected"), code: "23514" }))
      .toBe("Take the email address out to send this. Keeping the chat in the app keeps your order protected.");
  });

  it("SHO-394 the same words show under the box while typing", async () => {
    mount();
    const box = await screen.findByLabelText("Message");
    expect(document.querySelector("[data-shop-talk-leak]")).toBeNull();
    fireEvent.change(box, { target: { value: "text me at 337-555-0142" } });
    const hint = document.querySelector("[data-shop-talk-leak]") as HTMLElement;
    expect(hint.textContent).toBe("Take the phone number out to send this. Keeping the chat in the app keeps your order protected.");
    expect(box.getAttribute("aria-describedby")).toContain(hint.id);
    fireEvent.change(box, { target: { value: "Can I pay with venmo?" } });
    expect(document.querySelector("[data-shop-talk-leak]")?.textContent).toMatch(/^Shop orders are paid through Louisiana Helpr checkout/);
  });
});

describe("SHO-399 / SHO-392: the chat's refusals", () => {
  it("SHO-399 talk_blocked never names a block", () => {
    expect(SHOPS_ERROR_COPY.talk_blocked).not.toMatch(/block/i);
    expect(shopsErrorMessage({ message: "talk_blocked" })).toBe("You can't message in this chat right now.");
  });

  it("SHO-392 the chat's refusals read in Spanish", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    await import("@/lib/i18n/esMessages");
    expect(shopsErrorMessage({ message: "talk_blocked" })).toBe("No puede enviar mensajes en este chat ahora.");
    expect(shopsErrorMessage({ message: "talk_closed" })).toBe("Esta tienda no está en Helpr ahora, así que el chat está cerrado.");
    expect(shopsErrorMessage({ message: "message_rate_limited" })).toBe("Espere un poco y vuelva a enviarlo.");
    expect(shopsErrorMessage({ message: "invalid_message" })).toBe("Escriba un mensaje de hasta 1,000 caracteres.");
    expect(shopsErrorMessage({ message: leakSentence("Email address detected"), code: "23514" }))
      .toBe("Quite el correo electrónico para enviarlo. Mantener el chat en la app protege su pedido.");
  });
});

/**
 * Fix queue 1203, Q4-99 (Declutter: notices, emails, push, Messages and badges).
 *
 * DEC-464: unread Declutter order chats count in the Messages badge (and so the app-icon badge), as they already do in
 * Messages' Unread chip. DEC-467: every title declutter_notice_type files, and the new chat alerts, read in Spanish.
 * DEC-473: chat alerts name who wrote and which item (migration 20261211190000; PGlite proof
 * src/test/pglite/q499TalkAlertsNameItem.pglite.mjs).
 *
 * @mutate src/components/mobileNav/useNavUnreadCount.ts | store.count = store.messages + shop + orders + homes; | store.count = store.messages + shop + homes;
 * @mutate src/components/mobileNav/useOrderTalksInBadge.ts | return unreadOrderTalks(await (first ?? offerFirstRows("order", "badge", userId, m.fetchMyOrderTalks()))).length; | return (await m.fetchMyOrderTalks()).length;
 * @mutate src/components/MobileNav.tsx | useOrderTalksInBadge(user); | void user;
 * @mutate src/components/declutter/useMarkTalkRead.ts | if (kind === "order") window.dispatchEvent | if (false) window.dispatchEvent
 * @mutate supabase/functions/_shared/noticeEs.ts | ["Check out within 24 hours", "Pague en 24 horas"], | 
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql | '/declutter?tab=buying' \|\| CASE WHEN t.source_kind | '/declutter?tab=buying' \|\| CASE WHEN t.source_kind IS NULL AND t.source_kind
 * @mutate supabase/migrations/20261212015807_ftud_declutter_chats_messages_switch_fewer_pings_delivery_link.sql | \|\| '. Reply when you get a chance.', | \|\| '. Next: open the message and reply.',
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const calls = vi.hoisted(() => ({ n: 0, rows: [] as { unread?: boolean }[] }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/declutter/orderTalk", async (io) => ({
  ...(await io<typeof import("@/lib/declutter/orderTalk")>()),
  fetchMyOrderTalks: async () => { calls.n++; return calls.rows; },
}));
vi.mock("@/hooks/usePageReadsSettled", async (io) => ({
  ...(await io<typeof import("@/hooks/usePageReadsSettled")>()),
  useChromeReadsMayStart: () => true,
}));

import { useOrderTalksInBadge, __resetOrderTalksBadgeReads } from "@/components/mobileNav/useOrderTalksInBadge";
import { stores, type UnreadStore } from "@/components/mobileNav/navUnreadStore";
import { __resetNotificationStore, setNotificationUser } from "@/components/notificationPanel/notificationStore";
import { ORDER_TALKS_UNREAD_EVENT } from "@/lib/declutter/orderTalkUnread";

const USER = { id: "u-order-badge" } as User;
let orders = -1;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 10)); });

beforeEach(() => {
  calls.n = 0;
  calls.rows = [{ unread: true }, { unread: false }, {}, { unread: true }];
  orders = -1;
  __resetOrderTalksBadgeReads();
  __resetNotificationStore();
  setNotificationUser(USER.id);
  const store: UnreadStore = {
    count: 0, messages: 0, listeners: new Set(),
    publish: () => {}, setShop: () => {}, setOrderTalks: (n) => { orders = n; }, close: () => {},
  };
  stores.set(USER.id, store);
});
afterEach(() => { cleanup(); stores.clear(); });

describe("Q4-99 DEC-464: unread Declutter order chats join the Messages badge", () => {
  it("DEC-464 the badge takes the unread order chats, the same ones the Unread chip counts, and both navs share one read", async () => {
    renderHook(() => useOrderTalksInBadge(USER));
    renderHook(() => useOrderTalksInBadge(USER));
    await waitFor(() => expect(orders).toBe(2));
    await settle();
    expect(calls.n).toBe(1);
  });

  it("DEC-464 Messages' fresh count is taken at once, and a bare event (a chat was read) reads again", async () => {
    renderHook(() => useOrderTalksInBadge(USER));
    await waitFor(() => expect(orders).toBe(2));
    act(() => { window.dispatchEvent(new CustomEvent(ORDER_TALKS_UNREAD_EVENT, { detail: { unread: 7 } })); });
    await waitFor(() => expect(orders).toBe(7));
    calls.rows = [{ unread: true }];
    act(() => { window.dispatchEvent(new CustomEvent(ORDER_TALKS_UNREAD_EVENT)); });
    await waitFor(() => expect(orders).toBe(1));
  });

  it("DEC-464 the store adds the order chats to what the badge shows, and both navs and the chat-read hook feed it", () => {
    const store = blankComments(readFileSync("src/components/mobileNav/useNavUnreadCount.ts", "utf8"));
    expect(store).toContain("store.count = store.messages + shop + orders + homes;");
    for (const f of ["src/components/MobileNav.tsx", "src/components/DesktopSidebarNav.tsx"]) {
      expect(blankComments(readFileSync(f, "utf8"))).toContain("useOrderTalksInBadge(user);");
    }
    expect(blankComments(readFileSync("src/components/declutter/useMarkTalkRead.ts", "utf8"))).toContain("ORDER_TALKS_UNREAD_EVENT");
    expect(blankComments(readFileSync("src/pages/messages/useMessageSections.tsx", "utf8"))).toContain("ORDER_TALKS_UNREAD_EVENT");
    // Lazy: the order chat code stays off the first-paint path.
    expect(blankComments(readFileSync("src/components/mobileNav/useOrderTalksInBadge.ts", "utf8"))).toContain('import("@/lib/declutter/orderTalk")');
  });
});

describe("Q4-99 DEC-467 / DEC-473: Declutter notices in Spanish", () => {
  it("DEC-467 every title declutter_notice_type files comes back in Spanish", () => {
    const dir = "supabase/migrations/";
    const file = readdirSync(dir).filter((f) => /\.sql$/.test(f)
      && /FUNCTION public\.declutter_notice_type\(/.test(readFileSync(dir + f, "utf8"))).sort().pop()!;
    const t = blankSqlComments(readFileSync(dir + file, "utf8"));
    const body = t.slice(t.indexOf("FUNCTION public.declutter_notice_type"), t.indexOf("$fn$;", t.indexOf("AS $fn$", t.indexOf("FUNCTION public.declutter_notice_type"))));
    const titles = new Set<string>();
    for (const m of body.matchAll(/p_title (?:NOT )?IN \(([\s\S]*?)\)\s*(?:THEN|AND|OR)/g)) {
      for (const s of m[1].matchAll(/'((?:[^']|'')*)'/g)) titles.add(s[1].replace(/''/g, "'"));
    }
    expect(titles.size).toBeGreaterThan(100);
    const english = [...titles].filter((x) => noticeInSpanish(x) === x);
    expect(english).toEqual([]);
  });

  it("DEC-467 the sweep titles and the price-drop line are in Spanish too", () => {
    for (const x of ["Answer the offer", "Offer closes soon", "Answer the refund request", "Refund offer closes soon", "Price dropped",
      "New item matches your saved search", "Porch pickup day changed", "Pickup in 1 hour", "Choose a pickup within 24 hours"]) {
      expect(noticeInSpanish(x), x).not.toBe(x);
    }
    expect(noticeInSpanish('"Lamp" dropped to $20.')).toBe('"Lamp" bajó a $20.');
  });

  it("DEC-473 the new chat alerts read in Spanish, with the person and the item kept", () => {
    expect(noticeInSpanish('Ann S. is waiting on your reply about "Lamp" and "Chair". Open the chat to answer.'))
      .toBe('Ann S. espera su respuesta sobre "Lamp" y "Chair". Abra el chat para responder.');
    expect(noticeInSpanish('The seller is still waiting on your reply about "Lamp" and 2 more items. Open the chat to answer.'))
      .toBe('El vendedor todavía espera su respuesta sobre "Lamp" y 2 artículos más. Abra el chat para responder.');
    expect(noticeInSpanish("Bo J. sent you a photo about your item.")).toBe("Bo J. le envió una foto sobre su artículo.");
    expect(noticeInSpanish("The buyer sent you a message about picking up your Declutter item."))
      .toBe("El comprador le envió un mensaje sobre la recogida de su artículo de Declutter.");
    expect(noticeInSpanish('Ann S. sent you a message about "Brass lamp".')).toBe('Ann S. le envió un mensaje sobre "Brass lamp".');
  });

  it("DEC-473 the newest definitions of the three writers name the person and the item", () => {
    const dir = "supabase/migrations/";
    const newest = (name: string) => {
      const f = readdirSync(dir).filter((x) => x.endsWith(".sql") && readFileSync(dir + x, "utf8").includes(`FUNCTION public.${name}(`)).sort().pop()!;
      const t = blankSqlComments(readFileSync(dir + f, "utf8"));
      const i = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
      return { f, body: t.slice(i, t.indexOf("$fn$;", t.indexOf("AS $fn$", i))) };
    };
    const sweep = newest("sweep_declutter_talk_reminders");
    const hand = newest("declutter_send_handover_message");
    const order = newest("declutter_send_order_message");
    // FTUD-149 (20261212015807) restated the sweep: one reminder, softer words; the item and the person stay named.
    expect(sweep.f).toBe("20261212015807_ftud_declutter_chats_messages_switch_fewer_pings_delivery_link.sql");
    for (const w of [sweep, hand, order]) {
      if (w !== sweep) expect(w.f).toBe("20261211190100_q4_99_chat_alerts_name_the_item_and_person.sql");
      expect(w.body).toContain("declutter_talk_who(");
    }
    expect(sweep.body).toContain("declutter_order_items_named(r.order_id)");
    expect(sweep.body).toContain("declutter_pair_items_named(r.buyer_id, r.seller_id)");
    expect(sweep.body).toContain("'. Reply when you get a chance.'");
    expect(sweep.body).not.toContain("Next: open the message and reply.");
    expect(hand.body).toContain("declutter_pair_items_named(v_talk.buyer_id, v_talk.seller_id)");
    expect(order.body).toContain("declutter_order_items_named(o.id)");
    // The person is hidden across a block or ban and without a name.
    const who = blankSqlComments(readFileSync(dir + hand.f, "utf8"));
    expect(who).toContain("NOT public.declutter_names_hidden(p_sender, p_recipient)");
    expect(who).toContain("'The ' || CASE WHEN p_side = 'seller' THEN 'seller' ELSE 'buyer' END");
  });

  it("DEC-469 the delivery chat alert opens the buyer's and the seller's order, not the bare tab", () => {
    const dir = "supabase/migrations/";
    const f = readdirSync(dir).filter((x) => x.endsWith(".sql") && readFileSync(dir + x, "utf8").includes("FUNCTION public.helpr_task_send_message(")).sort().pop()!;
    // FTUD-150 (20261212015807) restated it to add &delivery_talk=<task> after the order.
    expect(f).toBe("20261221210904_shops_notices_name_and_open_the_order.sql"); // SHO-488 restated it: only the shop delivery links changed
    const t = blankSqlComments(readFileSync(dir + f, "utf8"));
    const body = t.slice(t.lastIndexOf("CREATE OR REPLACE FUNCTION public.helpr_task_send_message("));
    expect(body).toContain("'/declutter?tab=buying' || CASE WHEN t.source_kind = 'declutter_delivery' THEN '&order=' || t.source_id::text || ");
    expect(body).toContain("'/declutter?tab=selling' || CASE WHEN t.source_kind = 'declutter_delivery' THEN '&order=' || t.source_id::text || ");
    expect(body).toContain("WHEN v_to = t.customer_id THEN");
  });
});

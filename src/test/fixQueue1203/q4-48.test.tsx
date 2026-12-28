/**
 * Fix queue 1203, packet Q4-48: Declutter notices, emails, push, Messages and badges.
 *
 * DEC-462  reading an order chat re-reads the chat lists, so Messages drops the unread row (useMarkTalkRead).
 * DEC-463  the order chat sheet stays open when a reply turns the last unread row read (ConversationListBody).
 * DEC-459  a notice the server marks read lowers the bell (and the app-icon badge, which reads the same store) at
 *          once; coming back to the app after the reuse window re-reads the count (notificationFeed, userRealtimeBus).
 * FTU-0495 one chat message is counted once: its type 'message' notice stays off the bell (confirmed: JOB-544).
 * DEC-470  held, needs-a-change, came-down and sale-waiting-for-a-check listing notices are emailed; Listings has a real Email switch
 *          (behaviour in real Postgres: src/test/pglite/noticeSwitchesMatch.pglite.mjs).
 * DEC-485 / FTU-0500  the Listings description names what the row sends.
 * FTU-0488 info/success notices (support replies) follow Account and safety alerts, push and email; the money rows'
 *          descriptions say which one switches card holds.
 * V-359    Job reminders switches line up on the right edge, under their own "App + email + text" head; Always on is
 *          a grey pill with a lock.
 * V-360    the phone box asks for "Your mobile number" in a lighter grey; the sample number sits under it.
 * V-364    every switch row's description runs full width under the title and switches on a phone.
 * FTU-0473 the Messages list, swipe, restore, edited mark, composer notes, application card, attach menu, voice and
 *          location toasts, read marks, block dialog, strike toasts and refusal toasts read their words from enMessages / esMessages instead of English literals.
 *
 * @mutate src/components/declutter/useMarkTalkRead.ts |       await qc.invalidateQueries({ queryKey: kind === "order" ? MY_ORDER_TALKS_KEY : ["declutter", "handover-talks"] }); |       void qc;
 * @mutate src/components/messages/ConversationListBody.tsx |           <OrderTalkFromLink /> |           {null}
 * @mutate src/components/notificationPanel/notificationFeed.ts |     if (delta !== 0) setUnreadTotal((t) => (t === null ? t : Math.max(0, t + delta))); |     void delta;
 * @mutate src/components/notificationPanel/notificationFeed.ts |     if (lastLoadFailed \|\| (lastLoadedAt > 0 && Date.now() - lastLoadedAt >= LIST_REUSE_MS)) void load(); |     if (lastLoadFailed) void load();
 * @mutate src/components/notificationPanel/notificationFeed.ts |       recount = setTimeout(() => void load(), UPDATE_RECOUNT_MS); |       void 0;
 * @mutate src/components/notificationPanel/notificationFeed.ts |       clearTimeout(recount);\n      recount = setTimeout(() => void load(), UPDATE_RECOUNT_MS); |       recount = setTimeout(() => void load(), UPDATE_RECOUNT_MS);
 * @mutate src/lib/userRealtimeBus.ts |       dispatch("notifications:update"), |       () => {},
 * @mutate src/components/notificationPreferences/constants.tsx | { key: "declutter_listings", emailKey: "email_declutter_listings", label: "Listings", | { key: "declutter_listings", emailKey: "email_declutter_listings", noEmailSwitch: NO_EMAIL, label: "Listings",
 * @mutate supabase/functions/_shared/notificationTypes.ts |   info:              { prefCol: 'email_system_alerts',    category: 'system' }, |   info:              { prefCol: 'email_work_status',      category: 'work_status' },
 * @mutate src/components/notificationPreferences/JobRemindersGroup.tsx |             {t("np.jr.colHead")} |             {null}
 * @mutate src/components/notificationPreferences/SmsAlertsCard.tsx |                 placeholder={t("np.sms.phonePlaceholder")} |                 placeholder="(225) 555-0123"
 * @mutate src/components/messages/ConversationListBody.tsx | {t("msg.showAllN", { n: items.length })} | Show all {items.length} conversations
 * @mutate src/components/richMessageInput/AttachSourceSheet.tsx | label: t("msg.att.library"), | label: "Photo library",
 * @mutate src/components/notificationPreferences/rowLayout.ts | export const NOTIF_ROW_DESC = "col-span-2 md:col-span-1 md:col-start-1 min-[360px]:pl-[38px]"; | export const NOTIF_ROW_DESC = "";
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import { MemoryRouter, useSearchParams } from "react-router-dom";
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import type { ReactNode } from "react";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";

/* ---- shared mocks ---- */
const rig = vi.hoisted(() => ({
  unreadRows: [] as Record<string, unknown>[],
  unreadCount: 0,
  limitCalls: 0,
  reminders: [] as Record<string, unknown>[],
  handlers: new Map<string, (p: { new: Record<string, unknown> }) => void>(),
  markGate: null as null | Promise<void>,
  marks: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "neq", "or", "in", "order"]) q[k] = () => q;
    q.limit = async () => {
      rig.limitCalls += 1;
      return { data: rig.unreadRows, error: null, count: rig.unreadCount };
    };
    q.then = (resolve: (v: unknown) => unknown) =>
      resolve(table === "job_reminder_types" ? { data: rig.reminders, error: null } : { data: [], error: null, count: 0 });
    return q;
  };
  return {
    supabase: {
      from: (t: string) => chain(t),
      rpc: async () => ({ data: null, error: null }),
      auth: { getUser: async () => ({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    },
  };
});
vi.mock("@/lib/userRealtimeBus", () => ({
  subscribeUserRealtime: (_u: string, topic: string, h: (p: { new: Record<string, unknown> }) => void) => {
    rig.handlers.set(topic, h);
    return () => { rig.handlers.delete(topic); };
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/declutter/talkRead", () => ({
  markTalkRead: async (kind: string, ref: string) => {
    if (rig.markGate) await rig.markGate;
    rig.marks.push(`${kind}:${ref}`);
  },
}));
// ConversationList's harness (as in src/components/messages/declutterOrderTalkInbox.test.tsx).
vi.mock("@/components/VirtualList", () => ({
  VirtualList: <T,>({ items, getKey, renderItem }: {
    items: T[]; getKey: (item: T, i: number) => string; renderItem: (item: T, i: number) => ReactNode;
  }) => <div data-testid="inbox-rows">{items.map((it, i) => <div key={getKey(it, i)}>{renderItem(it, i)}</div>)}</div>,
}));
vi.mock("@/lib/pinnedConversations", async (io) => {
  const actual = await io<typeof import("@/lib/pinnedConversations")>();
  const none = new Set<string>();
  return { ...actual, loadPins: async () => none, getPinnedSet: () => none };
});
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title, search }: { title?: string; search?: ReactNode }) => <header><h1>{title}</h1>{search}</header>,
}));
vi.mock("@/components/declutter/DeclutterOrderTalk", () => ({
  OrderTalkFromLink: function Stub() {
    const [p] = useSearchParams();
    return p.get("order_talk") ? <div data-testid="order-talk-sheet">{p.get("order_talk")}</div> : null;
  },
}));

import { useMarkTalkRead } from "@/components/declutter/useMarkTalkRead";
import { MY_ORDER_TALKS_KEY, type OrderTalkListRow } from "@/lib/declutter/orderTalk";
import { ConversationList } from "@/components/messages/ConversationList";
import type { OrderTalkInbox } from "@/components/messages/DeclutterOrderTalkInbox";
import { useNotificationFeed, __resetNotificationFeedLoad, LIST_REUSE_MS, BELL_SKIPS_TYPE } from "@/components/notificationPanel/notificationFeed";
import { getNotificationSnapshot, bellUnreadCount, __resetNotificationStore } from "@/components/notificationPanel/notificationStore";
import { declutterRows, rows, defaultPrefs } from "@/components/notificationPreferences/constants";
import { CategoryRow } from "@/components/notificationPreferences/CategoryRow";
import { JobRemindersGroup } from "@/components/notificationPreferences/JobRemindersGroup";
import { NOTIF_ROW_DESC } from "@/components/notificationPreferences/rowLayout";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { NOTIFICATION_TYPE_MAP } from "../../../supabase/functions/_shared/notificationTypes";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const MIG = "supabase/migrations";
/** The newest migration that writes the given SQL pattern. */
const newestWith = (re: RegExp) =>
  readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort()
    .map((f) => blankSqlComments(readFileSync(`${MIG}/${f}`, "utf8")))
    .filter((sql) => re.test(sql)).pop() ?? "";

afterEach(() => cleanup());

describe("DEC-462: reading an order chat clears it in Messages", () => {
  const wrap = (qc: QueryClient) => ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;

  it("DEC-462: once the read mark is in, the order chat list is re-read (not before)", async () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    let open!: () => void;
    rig.markGate = new Promise<void>((r) => { open = r; });
    renderHook(() => useMarkTalkRead("order", "order-1", 3), { wrapper: wrap(qc) });
    await act(async () => { await Promise.resolve(); });
    expect(spy).not.toHaveBeenCalled();
    await act(async () => { open(); await rig.markGate; });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: MY_ORDER_TALKS_KEY }));
    expect(rig.marks).toContain("order:order-1");
    rig.markGate = null;
  });

  it("DEC-462: a handover chat re-reads the handover chat list", async () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    renderHook(() => useMarkTalkRead("handover", "h-1", 1), { wrapper: wrap(qc) });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["declutter", "handover-talks"] }));
  });
});

describe("DEC-463: the order chat stays open when its row stops being unread", () => {
  const A = "00000000-0000-4000-8000-0000000000a1";
  const row: OrderTalkListRow = { order_id: A, side: "buyer", title: "Brass lamp", last_at: "2026-12-03T10:00:00Z", last_mine: false, open: true } as OrderTalkListRow;
  const inbox = (rs: OrderTalkListRow[]): OrderTalkInbox => ({ rows: rs, pending: false, error: null, reload: vi.fn() });
  const list = (orderTalks: OrderTalkInbox | null) => (
    <ConversationList conversations={[]} loading={false} loadError={false} retryInbox={vi.fn()} userId="user-1"
      loadConversations={vi.fn(async () => {})} openConvo={vi.fn()} setDeleteConvoConfirm={vi.fn()} onBatchArchive={vi.fn()}
      orderTalks={orderTalks} />
  );

  it("DEC-463: on Unread, a reply that makes the last row read (no rows, then no order-chat list at all) keeps the sheet", async () => {
    const { rerender } = render(<MemoryRouter initialEntries={[`/messages?section=unread&order_talk=${A}`]}>{list(inbox([row]))}</MemoryRouter>);
    expect(await screen.findByTestId("order-talk-sheet")).toHaveTextContent(A);
    // The refetch after Send: the row is read, so Unread has no order rows and the list shows its empty state.
    rerender(<MemoryRouter initialEntries={[`/messages?section=unread&order_talk=${A}`]}>{list(inbox([]))}</MemoryRouter>);
    expect(screen.getByTestId("order-talk-sheet")).toHaveTextContent(A);
    // useMessageSections hands Unread no order-chat list once none is unread.
    rerender(<MemoryRouter initialEntries={[`/messages?section=unread&order_talk=${A}`]}>{list(null)}</MemoryRouter>);
    expect(screen.getByTestId("order-talk-sheet")).toHaveTextContent(A);
  });
});

describe("DEC-459 / FTU-0495: the bell count follows the server", () => {
  const U = "33333333-3333-3333-3333-333333333333";
  const unread = { id: "n1", user_id: U, type: "declutter_sales", title: "Reserved: check out within 30 minutes", message: "", read: false, created_at: "2026-12-03T10:00:00Z", link: null };

  beforeEach(() => {
    __resetNotificationFeedLoad();
    __resetNotificationStore();
    rig.unreadRows = [unread];
    rig.unreadCount = 1;
    rig.limitCalls = 0;
    vi.useFakeTimers();
    focusManager.setFocused(true);
    onlineManager.setOnline(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    focusManager.setFocused(undefined);
  });

  async function mount() {
    const hook = renderHook(() => useNotificationFeed(U));
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(1);
    return hook;
  }

  it("DEC-459: a stored unread notice the server marks read lowers the bell (and so the app badge) at once", async () => {
    const hook = await mount();
    const onUpdate = rig.handlers.get("notifications:update");
    expect(onUpdate, "the feed listens for notice updates").toBeTruthy();
    act(() => onUpdate!({ new: { ...unread, read: true } }));
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(0);
    expect(getNotificationSnapshot().notifications.find((n) => n.id === "n1")?.read).toBe(true);
    // The same update again (or the bell's own mark arriving back) does not count twice.
    act(() => onUpdate!({ new: { ...unread, read: true } }));
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(0);
    hook.unmount();
  });

  it("DEC-459 review: a retired notice past the loaded page re-reads the count once (not ignored, not per event)", async () => {
    // The server counts 2 unread; only n1 is in the loaded page. n9 (not loaded) is retired.
    rig.unreadCount = 2;
    const hook = renderHook(() => useNotificationFeed(U));
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(2);
    const before = rig.limitCalls;
    rig.unreadCount = 1;
    const onUpdate = rig.handlers.get("notifications:update")!;
    act(() => {
      onUpdate({ new: { ...unread, id: "n9", read: true } });
      onUpdate({ new: { ...unread, id: "n10", read: true } });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(rig.limitCalls - before, "one re-read for the burst").toBe(1);
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(1);
    // A chat-message notice (never on the bell) or an unread flip outside the page re-reads nothing.
    act(() => {
      onUpdate({ new: { ...unread, id: "m7", type: "message", title: "New message", read: true } });
      onUpdate({ new: { ...unread, id: "n11", read: false } });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(rig.limitCalls - before).toBe(1);
    hook.unmount();
  });

  it("DEC-459: coming back to the app after the reuse window re-reads the count (a deleted notice sends no event)", async () => {
    const hook = await mount();
    const before = rig.limitCalls;
    rig.unreadRows = [];
    rig.unreadCount = 0;
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(rig.limitCalls, "no re-read inside the window").toBe(before);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIST_REUSE_MS + 1);
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(rig.limitCalls).toBeGreaterThan(before);
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(0);
    hook.unmount();
  });

  it("DEC-459: the shared realtime channel binds notice UPDATEs for this member only", () => {
    const bus = src("src/lib/userRealtimeBus.ts");
    expect(bus).toMatch(/\{ event: "UPDATE", schema: "public", table: "notifications", filter: `user_id=eq\.\$\{userId\}` \},\s*dispatch\("notifications:update"\)/);
    expect(bus).not.toMatch(/event: "DELETE"/);
  });

  it("FTU-0495: a chat-message notice never reaches the bell's count (Messages counts it)", async () => {
    const hook = await mount();
    expect(BELL_SKIPS_TYPE).toBe("message");
    act(() => rig.handlers.get("notifications:insert")!({ new: { ...unread, id: "m1", type: "message", title: "New message" } }));
    expect(bellUnreadCount(getNotificationSnapshot())).toBe(1);
    expect(src("src/components/notificationPanel/notificationFeed.ts").match(/\.or\(BELL_ROWS_FILTER\)/g)?.length).toBe(2);
    hook.unmount();
  });
});

describe("DEC-470 / DEC-485 / FTU-0500 / FTU-0488: each switch says what it sends, and sends it", () => {
  it("DEC-470: held, needs-a-change, came-down and sale-check listing notices are emailed, and only those", () => {
    const trg = newestWith(/CREATE TRIGGER trg_email_declutter_notice\s/);
    expect(trg).toMatch(/OR \(NEW\.type = 'declutter_listings'\s+AND NEW\.title IN \('Your listing is waiting for a check', 'Your listing needs a change', 'Your listing wasn''t approved',\s+'Your listing came down', 'Your listing was taken down',\s+'Your sale is waiting for a check'\)\)\)/);
    const listings = declutterRows.find((r) => r.key === "declutter_listings");
    expect(listings?.noEmailSwitch, "Listings has a real Email switch").toBeUndefined();
    expect(declutterRows.filter((r) => r.noEmailSwitch).length).toBe(0);
    expect(declutterRows.length).toBeGreaterThan(4);
  });

  // FTUD-182 (12-11): the retired "still available?" checks are no longer promised; the line names an item turning free.
  it("DEC-485 / FTU-0500: the Listings line names live, renew, down, checks, price tips, haul-away and an item turning free", () => {
    const en = enNotifPrefs["np.d.declutter_listings"];
    expect(declutterRows.find((r) => r.key === "declutter_listings")?.description).toBe(en);
    for (const w of ["goes live", "renews", "comes down", "needs a check", "price tips", "haul-away", "turns free"]) expect(en).toContain(w);
    const es = esNotifPrefs["np.d.declutter_listings"];
    for (const w of ["se publica", "se renueva", "se retira", "revisión", "consejos de precio", "llevarse lo que no se vendió", "pasa a ser gratis"]) expect(es).toContain(w);
    // Review: haul-away is not "retiro" (it clashed with "se retira", comes down, in the same line).
    expect(es).not.toMatch(/\bretiro\b/);
  });

  it("DEC-485 review: the Listings line says email covers only checks and take-downs (what the trigger emails)", () => {
    expect(enNotifPrefs["np.d.declutter_listings"]).toMatch(/Emails only come when a listing needs a check or comes down\.$/);
    expect(esNotifPrefs["np.d.declutter_listings"]).toMatch(/Solo le llega un correo cuando un anuncio necesita una revisión o se retira\.$/);
  });

  it("FTU-0488: info and success notices follow Account and safety alerts for push and email", () => {
    expect(NOTIFICATION_TYPE_MAP.info).toEqual({ prefCol: "email_system_alerts", category: "system" });
    expect(NOTIFICATION_TYPE_MAP.success).toEqual({ prefCol: "email_system_alerts", category: "system" });
    const seed = newestWith(/INSERT INTO public\.notification_type_pref_map[\s\S]*\('info',/);
    expect(seed).toMatch(/\('info',\s+'system_alerts'/);
    expect(seed).toMatch(/\('success',\s+'system_alerts'/);
  });

  it("FTU-0488: the rows say which switch covers card holds and support replies", () => {
    const d = (k: string) => rows.find((r) => r.key === k)?.description ?? "";
    expect(d("payments")).toBe("Job receipts and refunds.");
    expect(d("financial_alerts")).toMatch(/hold and charge on your card/);
    expect(d("system_alerts")).toMatch(/replies from our support team/);
    // Review follow-up: application results ride the same switch ('info'), so the row says so in both languages.
    expect(d("system_alerts")).toMatch(/application results/);
    expect(esNotifPrefs["np.d.system_alerts"]).toMatch(/resultados de solicitudes/);
    expect(esNotifPrefs["np.d.system_alerts"]).toMatch(/respuestas de nuestro equipo de ayuda/);
    for (const k of ["payments", "financial_alerts", "system_alerts"]) expect(enNotifPrefs[`np.d.${k}` as keyof typeof enNotifPrefs]).toBe(d(k));
  });
});

describe("V-359 / V-360 / V-364: Notification settings layout", () => {
  it("V-359: Job reminders switches sit on the right edge under their own head; Always on is a pill with a lock", async () => {
    rig.reminders = [
      { kind: "starting_soon", label: "Starting soon", description: "About 30 minutes before a job starts.", always_on: false, pref_column: "remind_starting_soon", sort_order: 1 },
      { kind: "approve", label: "Approve the work", description: "When a job needs your OK.", always_on: true, pref_column: null, sort_order: 2 },
    ];
    render(<JobRemindersGroup prefs={defaultPrefs} pushReaches emailMasterEnabled loaded savingKey={null} locked={false} columnsReady={() => true} onToggle={() => {}} />);
    await screen.findByText("Starting soon");
    const head = document.querySelector("[data-reminder-column-head]");
    expect(head?.textContent).toBe("Push + email + text"); // JOB-553 (audit 1216): the App column only ever switched push
    expect(esNotifPrefs["np.jr.colHead"]).toBe("Push + correo + texto");
    const cells = [...document.querySelectorAll<HTMLElement>("[data-reminder-switch-cell]")];
    expect(cells.length).toBe(2);
    for (const c of cells) expect(c.className).toMatch(/(^| )justify-end( |$)/);
    const pill = document.querySelector("[data-always-on-pill]");
    expect(pill?.textContent).toBe("Always on");
    expect(pill?.className).toMatch(/rounded-full/);
    expect(pill?.querySelector("svg")).not.toBeNull();
  });

  it("V-360: the phone box asks for their number in light grey; the sample sits under it", () => {
    const card = src("src/components/notificationPreferences/SmsAlertsCard.tsx");
    expect(card).not.toMatch(/placeholder="\(225\) 555-0123"/);
    // Light grey from the shared Input itself (placeholder:text-muted-foreground), no per-field override (shared controls,
    // land #5251).
    expect(card).toMatch(/placeholder=\{t\("np\.sms\.phonePlaceholder"\)\}\s+value=\{phone\}/);
    expect(src("src/components/ui/input.tsx")).toContain("placeholder:text-muted-foreground");
    expect(card).toMatch(/data-sms-phone-example=""[^>]*>\s*\{t\("np\.sms\.phoneExample"\)\}/);
    expect(enNotifPrefs["np.sms.phonePlaceholder"]).toBe("Your mobile number");
    expect(enNotifPrefs["np.sms.phoneExample"]).toBe("Example: (225) 555-0123");
    expect(esNotifPrefs["np.sms.phonePlaceholder"]).toBe("Su número de celular");
    expect(esNotifPrefs["np.sms.phoneExample"]).toBe("Ejemplo: (225) 555-0123");
  });

  it("V-364: a row's description sits outside the title column, full width under the switches on a phone", () => {
    const item = rows.find((r) => r.key === "financial_alerts")!;
    render(<CategoryRow item={item} prefs={defaultPrefs} emailMasterEnabled emailShownOn saving={false} loaded savingKey={null} locked={false} onToggle={() => {}} />);
    const row = document.querySelector<HTMLElement>('[data-notif-row="financial_alerts"]')!;
    expect(row.className).toMatch(/(^| )grid( |$)/);
    const desc = row.querySelector<HTMLElement>("[data-notif-row-desc]")!;
    expect(desc.parentElement).toBe(row);
    expect(desc.className).toContain("col-span-2");
    expect(desc.className).toContain("md:col-span-1");
    expect(NOTIF_ROW_DESC).toMatch(/col-span-2/);
    // Every switch row on the screen shares the layout.
    for (const f of ["JobRemindersGroup", "QuoteRemindersRow", "MessagePreviewRow", "CategoryRow"]) {
      expect(src(`src/components/notificationPreferences/${f}.tsx`), f).toMatch(/\$\{NOTIF_ROW_DESC\}/);
    }
  });
});

describe("FTU-0473: Messages words reach Spanish members", () => {
  const MOVED: Record<string, string[]> = {
    "src/components/messages/ConversationListBody.tsx": ["finished conversation", "Show all"],
    "src/components/messages/ConversationSwipeLayer.tsx": ['"Unpin"', '"Pin"'],
    "src/components/messages/RestoreConversationButton.tsx": ["Restored conversation", "Restore conversation", "this person", ">Restore<", "      Restore\n"],
    "src/components/messages/MessageBubble.tsx": [" · Edited\""],
    "src/components/messages/chatView/ChatComposer.tsx": ["Not sent\n", "Your application's in"],
    "src/components/messages/chatView/ApplicationNoteCard.tsx": ["Their application\n", "Applied {", 'toLocaleDateString("en-US"'],
    "src/components/RichMessageInput.tsx": ["Voice dictation isn't", "Couldn't start a voice note", "too large", "Couldn't upload that", "can't share location", "Location access denied", "Recording…", "Voice note —", "Stop dictating", "Types what you say"],
    "src/components/messages/chatView/ChatComposer.tsx#2": ["Replying to"],
    "src/components/ChatPresence.tsx": ['aria-label="Delivered"', 'title="Delivered"', "            Delivered\n", '`Read ${', '"Read"', "`Read by"],
    "src/components/BlockUserDialog.tsx": ["Block {blockedUserName}?", "Sign in to continue", "Couldn't block this person", "also cancels", "You will pay about", "You won&apos;t see", "They can&apos;t apply", "They won&apos;t be notified", "Open Declutter offers and trades", "Jobs cancelled:", "Show all {jobs.length}", "That covers", "You get most of the rest", "Mute instead", "Reason (optional", "Also report {blockedUserName}", "Blocking…", '"Block and report"', ">Cancel<"],
    "src/pages/messages/logViolation.ts": ["Sharing contact info", "Final warning —", "Your account is restricted for 7 days"],
    "src/pages/messages/messagesData/sendHandlers.ts": ["Message didn't go through", "Remove contact details", "DELETED_ACCOUNT_TOAST", "OFF_JOB_TOAST"],
    "src/lib/offJobGate.ts": ["OFF_JOB_TOAST", "so the message wasn't sent"],
    "src/lib/deletedCounterparty.ts": ["DELETED_ACCOUNT_TOAST", "so the message wasn't sent"],
    "src/lib/recipientGate.ts": ["RECIPIENT_RESTRICTED_TOAST", "RECIPIENT_NOT_ON_JOB_TOAST", "so the message wasn't sent"],
    "src/lib/messagingLockout.ts": ["THREAD_CLOSED_TOAST", "THREAD_CANCELLED_TOAST", "so the message wasn't sent"],
    "src/components/richMessageInput/AttachSourceSheet.tsx": ['"Camera"', '"Photo library"', '"Files"', '"Location"', '"Voice note"', "Records and sends", "Photos and PDFs up to"],
    // Review round 2: the closed, deleted, off-job and expired notices, dictation and camera errors, and the small labels.
    "src/lib/deletedCounterparty.ts#2": ["This account has been deleted"],
    "src/lib/messagingLockout.ts#2": ["the job was cancelled", "This chat closed 24 hours"],
    "src/lib/recipientGate.ts#2": ["hasn't applied"],
    "src/lib/expiredListingInThread.ts": ["expired with no Helpr hired", "no longer open", '"Expired"', '"Closed"'],
    "src/hooks/useVoiceDictation.ts": ["Microphone access is off", "Speech recognition is off", "Dictation stopped", "Couldn't start dictation", "Dictation didn't pick"],
    "src/lib/nativeCamera.ts": ["access is off", "Couldn't open"],
    "src/components/ChatPresence.tsx#2": ["typing…"],
    "src/components/messages/useConversationListState.ts": ["can't be hidden"],
    "src/components/richMessageInput/AttachSourceSheet.tsx#2": ['aria-label="Attach"'],
    "src/components/messages/PinnedChip.tsx": ['aria-label="Pinned"'],
    // Review round 3: refusal toasts and bubble lines, voice note toasts, pin toasts, the block failure text.
    "src/lib/messageSendRefusal.ts": ["hourly message limit", "You can't message this person", "Your account is restricted", "Confirm your email", "Not sent \u2014"],
    "src/hooks/useVoiceRecorder.ts": ["Microphone access denied", "is not supported on this device"],
    "src/components/messages/useConversationListState.ts#2": ["Couldn't pin", "Couldn't unpin"],
    "src/lib/userBlocks.ts": ["Blocking is briefly unavailable", "try again?"],
  };
  it("FTU-0473: the list, swipe, restore, edited mark, composer, application card and attach menu use t() words", () => {
    let n = 0;
    for (const [file, literals] of Object.entries(MOVED)) {
      const code = src(file.replace(/#\d+$/, ""));
      for (const lit of literals) {
        expect(code.includes(lit), `${file} still has ${lit}`).toBe(false);
        n += 1;
      }
    }
    expect(n).toBeGreaterThan(20);
  });
  it("FTU-0473: every new Messages word has its own Spanish, with no em dash", () => {
    const keys = ["msg.agedOut1", "msg.agedOutN", "msg.showAllN", "msg.restore", "msg.restoredWith", "msg.restoreWith",
      "msg.thisPerson", "msg.notSent", "msg.appliedWait", "msg.appliedOn", "msg.att.camera", "msg.att.library",
      "msg.att.files", "msg.att.location", "msg.att.voice", "msg.att.voiceHint", "msg.att.limit",
      "msg.dictateOff", "msg.voiceStartFail", "msg.fileTooBig", "msg.uploadFail", "msg.noLocation", "msg.locationDenied", "msg.recording",
      "msg.voiceNoteLen", "msg.dictateStopTitle", "msg.dictateTitle", "msg.replyingSelf", "msg.replyingTo", "msg.replyingThem",
      "msg.delivered", "msg.read", "msg.readAt", "msg.readBy", "msg.readByAt", "msg.readAtSr", "msg.strike1", "msg.strike2", "msg.strike3",
      "msg.contactBlocked", "msg.sendFailedToast", "msg.toast.offJob", "msg.toast.deleted", "msg.toast.recipientRestricted",
      "msg.toast.notOnJob", "msg.toast.threadClosed", "msg.toast.threadCancelled", "msg.blk.title", "msg.blk.cancels1", "msg.blk.cancelsN",
      "msg.blk.pay1", "msg.blk.pay2", "msg.blk.noFee", "msg.blk.hiredStrike", "msg.blk.li1", "msg.blk.li2", "msg.blk.li3", "msg.blk.li4",
      "msg.blk.jobsCancelled", "msg.blk.jobsAria", "msg.blk.late", "msg.blk.showAll", "msg.blk.coversOne", "msg.blk.covers1",
      "msg.blk.coversN", "msg.blk.restBack", "msg.blk.mute", "msg.blk.reason", "msg.blk.reasonAria", "msg.blk.alsoReport",
      "msg.blk.blocking", "msg.blk.blockReport", "msg.blk.block", "msg.blk.signIn", "msg.blk.failed",
      "msg.refuse.rate.toast", "msg.refuse.blocked.toast", "msg.refuse.restricted.toast", "msg.refuse.email.toast", "msg.refuse.rate.bubble",
      "msg.refuse.blocked.bubble", "msg.refuse.restricted.bubble", "msg.refuse.email.bubble", "msg.voice.denied", "msg.voice.unsupported",
      "msg.pin.failPin", "msg.pin.failUnpin", "msg.blk.unavailable"] as const;
    for (const k of keys) {
      const en = (enMessages as Record<string, string>)[k];
      const es = (esMessages as Record<string, string>)[k];
      expect(en, k).toBeTruthy();
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe(en);
      expect(`${en} ${es}`, k).not.toMatch(/\u2014/);
    }
    expect(esMessages["msg.showAllN"]).toContain("{n}");
    expect(esMessages["msg.appliedOn"]).toContain("{date}");
  });
});

describe("FTU-0473 review: the notices on a refused send read Spanish, notice and toast together", () => {
  it("the deleted, cancelled, closed, off-job and expired notices and toasts come out in Spanish", async () => {
    const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
    const { deletedAccountNotice, deletedAccountToast } = await import("@/lib/deletedCounterparty");
    const { threadClosedCopy } = await import("@/lib/messagingLockout");
    const { recipientRestrictedNotice, recipientRestrictedToast } = await import("@/lib/recipientGate");
    const { expiredCopyFor, threadJobChipLabel } = await import("@/lib/expiredListingInThread");
    const { pickerFailure } = await import("@/lib/nativeCamera");
    const { normalizeStoredSystemMessage } = await import("@/components/messages/chatView/SystemEventRow");
    const es = esMessages as Record<string, string>;
    const read = () => ({
      deleted: [deletedAccountNotice(), deletedAccountToast()],
      cancelled: [threadClosedCopy("cancelled").notice, threadClosedCopy("cancelled").toast],
      closed: [threadClosedCopy("completed").notice, threadClosedCopy("completed").toast],
      notOnJob: [recipientRestrictedNotice(true), recipientRestrictedToast(true)],
      restricted: [recipientRestrictedNotice(false), recipientRestrictedToast(false)],
      poster: [expiredCopyFor({ jobExpired: true, viewerIsPoster: true })!, threadJobChipLabel("cancelled", { jobExpired: true, viewerIsPoster: true })],
      other: [expiredCopyFor({ jobExpired: true, viewerIsPoster: false })!, threadJobChipLabel("cancelled", { jobExpired: true, viewerIsPoster: false })],
      camera: pickerFailure(new Error("User denied access to camera"), "camera")!.copy,
      photos: pickerFailure(new Error("boom"), "photos")!.copy,
      stored: [normalizeStoredSystemMessage("\u2713 Hired").label, normalizeStoredSystemMessage("\u2715 Job cancelled").label, normalizeStoredSystemMessage("\u25B6 Work started: \"Paint a fence\"").label],
    });
    setLang("en");
    const en = read();
    setLang("es");
    await ensureLangLoaded();
    try {
      const sp = read();
      expect(sp.deleted).toEqual([es["msg.notice.deleted"], es["msg.toast.deleted"]]);
      expect(sp.cancelled).toEqual([es["msg.notice.cancelled"], es["msg.toast.threadCancelled"]]);
      expect(sp.closed).toEqual([es["msg.closed.notice"], es["msg.toast.threadClosed"]]);
      expect(sp.notOnJob).toEqual([es["msg.notice.notOnJob"], es["msg.toast.notOnJob"]]);
      expect(sp.restricted).toEqual([es["msg.recipientRestricted"], es["msg.toast.recipientRestricted"]]);
      for (const who of ["poster", "other"] as const) {
        const [copy, chip] = sp[who] as [NonNullable<ReturnType<typeof expiredCopyFor>>, string];
        expect([copy.chip, copy.event, copy.notice, copy.toast]).toEqual(["chip", "event", "notice", "toast"].map((k) => es[`msg.exp.${who}.${k}`]));
        expect(chip).toBe(es[`msg.exp.${who}.chip`]);
      }
      expect(sp.camera).toBe(es["msg.cam.cameraOff"]);
      expect(sp.photos).toBe(es["msg.cam.photosFail"]);
      expect(sp.stored).toEqual([es["msg.sys.hired"], es["msg.sys.cancelled"], 'Trabajo iniciado: "Paint a fence"']);
      // Spanish is never the English text, so a notice left on a literal would fail here.
      for (const k of ["deleted", "cancelled", "closed", "notOnJob", "restricted"] as const) {
        expect(sp[k][0], k).not.toBe(en[k][0]);
        expect(sp[k][1], k).not.toBe(en[k][1]);
      }
      expect(sp.camera).not.toBe(en.camera);
    } finally {
      setLang("en");
    }
  });
  it("FTU-0473: the Messages list previews a stored job-status row in Spanish, never a member's own text", async () => {
    const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
    const { storedSystemPreview } = await import("@/components/messages/storedSystemLabel");
    const es = esMessages as Record<string, string>;
    setLang("es");
    await ensureLangLoaded();
    try {
      expect(storedSystemPreview("\u2713 Job completed")).toBe(es["msg.sys.completed"]);
      expect(storedSystemPreview("\u2713 Hired")).toBe(es["msg.sys.hired"]);
      expect(src("src/pages/messages/messagesData/loadConversations.ts")).toMatch(/lastMessageIsSystem: last\.is_system === true/);
      expect(src("src/components/messages/ConversationRow.tsx")).toMatch(/c\.lastMessageIsSystem\s*\?\s*storedSystemPreview/);
    } finally {
      setLang("en");
    }
  });
  it("FTU-0473: refusal toasts, bubble lines, the voice toasts and the block failure read Spanish", async () => {
    const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
    const { classifySendRefusal, REFUSAL_BUBBLE_LABEL } = await import("@/lib/messageSendRefusal");
    const es = esMessages as Record<string, string>;
    setLang("es");
    await ensureLangLoaded();
    try {
      expect(classifySendRefusal({ message: "You are sending messages too quickly" })?.toast).toBe(es["msg.refuse.rate.toast"]);
      expect(classifySendRefusal({ message: "email_unconfirmed" })?.toast).toBe(es["msg.refuse.email.toast"]);
      expect(REFUSAL_BUBBLE_LABEL.blocked).toBe(es["msg.refuse.blocked.bubble"]);
      expect(REFUSAL_BUBBLE_LABEL.rate_limited).not.toMatch(/\u2014/);
    } finally {
      setLang("en");
    }
    expect(src("src/lib/userBlocks.ts")).toMatch(/t\("msg\.blk\.unavailable"\)/);
  });
  it("the new words have Spanish and no em dash", () => {
    const keys = Object.keys(enMessages).filter((k) => /^msg\.(notice|exp|dict|cam|sys|refuse|voice|pin)\./.test(k) || ["msg.typing", "msg.teamNoHide", "msg.attach", "msg.pinnedOne"].includes(k));
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) {
      const en = (enMessages as Record<string, string>)[k];
      const es = (esMessages as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe(en);
      expect(`${en} ${es}`, k).not.toMatch(/\u2014/);
    }
  });
  it("ChatComposer and sendHandlers show the deleted-account words through the function", () => {
    for (const f of ["src/components/messages/chatView/ChatComposer.tsx", "src/pages/messages/messagesData/sendHandlers.ts"]) {
      const code = src(f);
      expect(code, f).toMatch(/deletedAccountNotice\(\)/);
      expect(code, f).not.toMatch(/DELETED_ACCOUNT_NOTICE/);
    }
  });
});

describe("DEC-470 review: the emailed listing notices have Spanish", () => {
  it("the four titles and their bodies come out in Spanish", async () => {
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    for (const title of ["Your sale is waiting for a check", "Your listing needs a change", "Your listing came down", "Your listing was taken down"]) {
      const out = noticeInSpanish(title);
      expect(out, title).not.toBe(title);
      expect(out, title).not.toMatch(/\u2014/);
    }
    expect(noticeInSpanish('Our automatic check flagged "Oak table" (Mentions a brand). Our team will look at it before you\'re paid.'))
      .toBe('Nuestra revisión automática marcó "Oak table" (Mentions a brand). Nuestro equipo lo revisará antes de que le paguen.');
    expect(noticeInSpanish('Our automatic check flagged "Oak table" (Mentions a brand). Our team will look at it. Buyers can\'t see it until then.'))
      .toBe('Nuestra revisión automática marcó "Oak table" (Mentions a brand). Nuestro equipo lo va a revisar. Los compradores no lo ven hasta entonces.');
    expect(noticeInSpanish('Our automatic check of "Oak table" didn\'t finish, so someone from Louisiana Helpr will look at it before you\'re paid.'))
      .toBe('Nuestra revisión automática de "Oak table" no terminó, así que alguien de Louisiana Helpr lo va a revisar antes de que le paguen.');
    expect(noticeInSpanish('"Oak table" wasn\'t approved: the photo is too dark')).toBe('"Oak table" no fue aprobado: the photo is too dark');
    expect(noticeInSpanish('"Oak table" was taken down: it broke a rule')).toBe('"Oak table" fue retirado: it broke a rule');
    expect(noticeInSpanish('"Oak table" was up four times without a buyer, so it\'s off sale now.'))
      .toBe('"Oak table" estuvo publicado cuatro veces sin comprador, así que ya no está a la venta.');
  });
});

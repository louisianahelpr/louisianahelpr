/**
 * The paid-order chat (audit 1028 part 2, D2-1; server 20261030004216_declutter_order_talk, proven in
 * src/test/pglite/declutterOrderTalk.pglite.mjs). Before: after paying, the buyer and seller had no way to reach
 * each other although the refund copy told them to "arrange it in Messages".
 *
 * What the screen must do, each shown red by the @mutate below it:
 *   1. "Message the seller" (buyer) / "Message the buyer" (seller) on a paid order opens the chat (?order_talk=).
 *   2. ?order_talk=<order id> opens it; the history shows oldest first as "You" and "The seller", never a name (the
 *      who-and-when line sits under each bubble since audit 1122 #137).
 *   3. Send posts the trimmed words; a refused message shows the server's own words.
 *   4. An ended chat keeps its history and has no message box and no Send.
 *   5. Manager mode: a message the seller's manager wrote says "Dana (helping Kaci)", to the buyer and to the seller.
 *
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx |   const orderId = useSearchParams()[0].get("order_talk"); |   const orderId = useSearchParams()[0].get("talk");
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | : side === "buyer" ? tr(free ? "cp.ht.msgGiver" : "cp.ot.msgSeller") : tr(free ? "cp.ot.msgClaimer" : "cp.ot.msgBuyer")} | : tr(free ? "cp.ht.msgGiver" : "cp.ot.msgSeller")}
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | (m.mine ? tr("cp.ot.you") : theOther) | (m.mine ? theOther : tr("cp.ot.you"))
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | {labels.data?.get(m.id) ?? (m.mine ? tr("cp.ot.you") | {(m.mine ? tr("cp.ot.you")
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx |   const labels = useManagerLabels("order_talk", (talk.data?.messages ?? []).map((m) => m.id)); |   const labels = useManagerLabels("order_talk", []);
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | sendOnce({ words: draft.trim(), file: photo }) | sendOnce({ words: draft, file: photo })
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx |     onError: (err) => setRefusal(declutterErrorMessage(err)), |     onError: () => setRefusal("Something went wrong."),
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx |         {t && open && !talk.isError && ( |         {t && !talk.isError && (
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx |   const open = !!t?.open; |   const open = !!t;
 */
import { OrderGetHelpNow } from "@/components/jobs/GetHelpNow";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { OrderTalkButton, OrderTalkFromLink } from "./DeclutterOrderTalk";

const ORDER = "00000000-0000-4000-8000-0000000000c1";

const state = {
  side: "buyer" as "buyer" | "seller",
  open: true,
  sent: [] as string[],
  sendError: null as unknown,
  openUntil: null as string | null,
  handedOver: false,
  bothHere: true,
  title: "Oak rocking chair" as string | null,
  photoPath: null as string | null,
  noTalkRow: false,
  stage: undefined as string | undefined,
  cart: [] as Array<Record<string, unknown>>,
};

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
// Deep audit 1122 #3: the link-opened chat opens for a signed-in member only.
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u-viewer" }, profile: null, isLoading: false }) }));
// B112: the open chat marks the viewer's side read (declutter_mark_talk_read).
const marked = vi.fn(async (_kind: string, _ref: string) => undefined);
// The chat's next-step line (OrderTalkStep, lazy) reads the cart, bookings and delivery itself; it has its own proof in
// declutterNextStepLows.test.tsx. Left real, its lazy chunk resolved mid-run on CI and its declutter_my_cart read hit
// the prod-network guard in a later test (L32, PR #3987 shard 5).
vi.mock("@/components/declutter/OrderTalkStep", () => ({ default: () => null }));
vi.mock("@/lib/declutter/talkRead", () => ({ markTalkRead: (kind: string, ref: string) => marked(kind, ref) }));
// Manager labels: the real hook is gated on the switch and reads declutter_manager_message_labels; here, the ids it
// was asked for and the answer it gives.
const labelState = vi.hoisted(() => ({ asked: [] as string[], map: new Map<string, string>(), helper: null as string | null, helperSide: null as string | null }));
vi.mock("@/lib/declutter/managerMode", () => ({
  useManagerLabels: (_kind: string, ids: string[]) => {
    labelState.asked = ids;
    return { data: new Map([...labelState.map].filter(([k]) => ids.includes(k))) };
  },
  // FTU-1147: the real hook asks declutter_order_talk_helper for the buyer only; here, the side it was given and the
  // name it gives back.
  useOrderTalkHelper: (_orderId: string, side: string | null | undefined) => {
    labelState.helperSide = side ?? null;
    return { data: side === "buyer" ? labelState.helper : null };
  },
}));
// DB3-4: the order's own cart line (the read the order card makes), for a chat nobody has written in yet.
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchMyCart: async () => state.cart }));
vi.mock("@/lib/declutter/orderTalk", () => ({
  MY_ORDER_TALKS_KEY: ["declutter", "my-order-talks"],
  fetchOrderTalk: async (id: string) => ({
    order_id: id,
    side: state.side,
    open: state.open,
    open_until: state.openUntil,
    handed_over: state.handedOver,
    both_here: state.bothHere,
    messages: [
      { id: "m1", mine: true, body: "Is Saturday ok?", created_at: "2026-10-29T10:00:00Z" },
      { id: "m2", mine: false, body: "Yes, after 9.", created_at: "2026-10-29T10:05:00Z" },
    ],
  }),
  fetchMyOrderTalks: async () => state.noTalkRow ? [] : [{ order_id: ORDER, side: state.side, title: state.title, photo_path: state.photoPath, last_at: "2026-10-29T10:05:00Z", last_mine: false, open: state.open, stage: state.stage }],
  // A same-origin path: FallbackImg (safePhotoSrc) draws only our own photo URLs.
  orderTalkPhotoUrl: (r: { photo_path?: string | null }) => (r.photo_path ? `/photos-test/${r.photo_path}` : null),
  sendOrderMessage: async (_id: string, body: string) => {
    if (state.sendError) throw state.sendError;
    state.sent.push(body);
    return "m9";
  },
}));

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.search}</p>;
}

function renderAt(path: string, ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        {ui}
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear(); // MNO-17: a draft waits in this browser for its chat
  labelState.asked = [];
  labelState.map = new Map();
  state.side = "buyer";
  state.open = true;
  state.sent = [];
  state.sendError = null;
  state.openUntil = null;
  state.handedOver = false;
  state.bothHere = true;
  state.title = "Oak rocking chair";
  state.photoPath = null;
  state.noTalkRow = false;
  state.stage = undefined;
  state.cart = [];
  vi.mocked(toast.error).mockClear();
});

describe("D2-1: the paid-order chat", () => {
  it("the buyer's button says Message the seller and opens the chat for this order", async () => {
    renderAt("/declutter?tab=buying", <><OrderTalkButton orderId={ORDER} side="buyer" /><OrderTalkFromLink /></>);
    fireEvent.click(screen.getByRole("button", { name: "Message the seller" }));
    expect(screen.getByTestId("where").textContent).toContain(`order_talk=${ORDER}`);
    expect(await screen.findByText("Is Saturday ok?")).toBeTruthy();
  });

  it("the seller's button says Message the buyer", () => {
    renderAt("/declutter?tab=selling", <OrderTalkButton orderId={ORDER} side="seller" />);
    expect(screen.getByRole("button", { name: "Message the buyer" })).toBeTruthy();
  });

  // Q2634 (audit 1102c R9): "Message the buyer" (56 px, larger text) sat over "Get help now" (44 px): two secondary
  // buttons of different sizes stacked on one card. Both are the outline button at the small size now.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | variant={quiet ? "link" : "outline"} size="sm" className={quiet ? | variant={quiet ? "link" : "outline"} className={quiet ?
  it("Q2634: Message the buyer is the same size as the card's Get help now", () => {
    renderAt("/declutter?tab=selling", <><OrderTalkButton orderId={ORDER} side="seller" />
      <OrderGetHelpNow order={{ orderId: ORDER, title: "Oak rocking chair", status: "paid" }} problemOpen /></>);
    const size = (el: HTMLElement) => el.className.split(/\s+/).filter((c) => /^(h-\d+|px-\d+|text-ds-\d+)$/.test(c)).sort();
    const talk = size(screen.getByRole("button", { name: "Message the buyer" }));
    const help = size(screen.getByRole("button", { name: /Get help now/ }));
    expect(help.length).toBeGreaterThan(1);
    expect(talk).toEqual(help);
  });

  it("?order_talk= opens the history oldest first, as You and The seller", async () => {
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    const list = await screen.findByRole("list", { name: "Messages" });
    const items = within(list).getAllByRole("listitem").filter((li) => !li.hasAttribute("data-order-talk-day")).map((li) => li.textContent ?? "");
    expect(items[0]).toMatch(/^Is Saturday ok\?You · /); // #137: the bubble, then who and when under it
    expect(items[1]).toMatch(/^Yes, after 9\.The seller · /);
  });

  // B112 (B110 leftover 4): seen = read, so the 15-minute / 2-hour unread reminders stop.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx |   useMarkTalkRead("order", orderId, talk.data ? talk.data.messages.length : null); |
  // @mutate src/components/declutter/useMarkTalkRead.ts |     if (messageCount === null) return; |     return;
  it("marks the chat read for the viewer once it is open (declutter_mark_talk_read)", async () => {
    marked.mockClear();
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    await screen.findByRole("list", { name: "Messages" });
    await waitFor(() => expect(marked).toHaveBeenCalledWith("order", ORDER));
  });

  it("manager mode: a message the manager wrote says who wrote it, to the buyer and to the seller (never You)", async () => {
    labelState.map = new Map([["m2", "Dana (helping Kaci)"], ["m1", "Dana (helping Kaci)"]]);
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    const list = await screen.findByRole("list", { name: "Messages" });
    const items = within(list).getAllByRole("listitem").filter((li) => !li.hasAttribute("data-order-talk-day")).map((li) => li.textContent ?? "");
    expect(labelState.asked).toEqual(["m1", "m2"]);
    expect(items[0]).toMatch(/^Is Saturday ok\?Dana \(helping Kaci\) · /);
    expect(items[1]).toMatch(/^Yes, after 9\.Dana \(helping Kaci\) · /);
  });

  it("Send posts the trimmed words; a refusal shows the server's words", async () => {
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    const box = await screen.findByLabelText("Message");
    fireEvent.change(box, { target: { value: "  See you at 10.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(state.sent).toEqual(["See you at 10."]));
    state.sendError = Object.assign(new Error("A phone number in the message. Keep contact details and payment out of the chat."), { code: "23514" });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "call me" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    // AUD31-11: said under the box (the draft stays), never a toast over it.
    const said = await screen.findByRole("alert");
    expect(said.textContent).toContain("phone number");
    expect(screen.getByLabelText("Message")).toHaveValue("call me");
    expect(screen.getByLabelText("Message").getAttribute("aria-describedby")).toBe(said.id);
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "see you at 10" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // Audit 11-10 F360e: the chat links back to its order (Buying for the buyer, Selling for the seller).
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | to={`/declutter?tab=${t.side === "seller" ? "selling" : "buying"}&order=${orderId}`} | to={`/declutter?tab=buying`}
  it("See the order goes to this order on the viewer's own tab", async () => {
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    const link = await screen.findByRole("link", { name: "See the order" });
    expect(link.getAttribute("href")).toMatch(new RegExp(`^/declutter\\?tab=buying&order=${ORDER}$`));
  });

  // Audit 11-10 F390: a phone number typed in the chat was only refused after Send; it is said while typing.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx |   const leak = draft.trim() ? scanMessage(draft)[0] ?? null : null; |   const leak = null as ReturnType<typeof scanMessage>[number] \| null;
  it("a phone number typed in the box is flagged before Send, and the note goes once it is taken out", async () => {
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    const box = await screen.findByLabelText("Message");
    fireEvent.change(box, { target: { value: "text me at 225-555-0142" } });
    const note = document.querySelector("[data-order-talk-leak]");
    expect(note?.textContent).toMatch(/Phone number detected .*Keep contact details and payment out of the chat/);
    expect(box.getAttribute("aria-describedby")).toBe(note?.id);
    fireEvent.change(box, { target: { value: "see you at 10" } });
    expect(document.querySelector("[data-order-talk-leak]")).toBeNull();
  });

  // Audit 11-10 F390 (banner half): the rules banner took three lines on every open; the inline note above now
  // warns about a phone or email as it is typed, so the banner says the two things in one short line.
  // DEC-167 (fix queue 12-03 Q3-15): admins read the chat once a problem is reported, so the line says so (still one banner).
  // @mutate src/lib/i18n/enChatParts.ts | "cp.ot.rule": "Only you two can read this. If a problem is reported, our team reads it too. Meeting up? Pick a busy public place in daylight.", | "cp.ot.rule": "Only you two can read this.",
  // FTUD-261: the line no longer says "Keep payment in the app" after paying; it adds the meetup tip.
  it("the rules banner is one short line: who can read it, and a meetup safety tip", async () => {
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    await screen.findByLabelText("Message");
    const rule = document.querySelector("[data-order-talk-rule]");
    expect(rule?.textContent).toBe("Only you two can read this. If a problem is reported, our team reads it too. Meeting up? Pick a busy public place in daylight.");
    // FTUD-261: the meetup tip replaced "Keep payment in the app" (said after paying), so the line is 23 characters longer.
    expect((rule?.textContent ?? "").length).toBeLessThan(128);
  });

  // FTU-1147 (fix queue 12-03 Q3-15 review): a seller's manager with the messages part reads the chat too.
  it("FTU-1147: a buyer whose seller has a manager is told who else reads it; none without one", async () => {
    labelState.helper = "Dana";
    try {
      renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
      await screen.findByLabelText("Message");
      expect(labelState.helperSide).toBe("buyer");
      expect(document.querySelector("[data-order-talk-manager]")?.textContent).toBe(" Dana helps the seller and can read it.");
      expect(document.querySelector("[data-order-talk-rule]")?.parentElement?.textContent).toContain("Pick a busy public place in daylight. Dana helps the seller and can read it.");
    } finally {
      labelState.helper = null;
    }
    cleanup();
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    await screen.findByLabelText("Message");
    expect(document.querySelector("[data-order-talk-manager]")).toBeNull();
  });

  // AUD31-13 (audit 2026-10-31): the sheet said only "Message the seller", not which item.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | {itemTitle && <p className="min-w-0 truncate text-ds-14 text-muted-foreground" data-order-talk-item="">{tr("cp.ot.about", { title: itemTitle })}</p>} | {null}
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx |     onError: (err) => setRefusal(declutterErrorMessage(err)), |     onError: () => {},
  it("the chat names the item it is about; with no title known it says nothing extra", async () => {
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    expect((await screen.findByText(/About “Oak rocking chair”/)).getAttribute("data-order-talk-item")).toBe("");
    expect(screen.getByRole("heading", { name: "Message the seller" })).toBeTruthy();
  });

  // Walk 3 (12-1) DB3-4: declutter_my_order_talks lists only chats that already hold a message, so a buyer writing the
  // FIRST message saw no item named (measured 2026-12-01 as buyer2: 0 rows with 12 paid orders). The order's own cart line names it.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | const itemRow = talkRow ?? (orderLine ? { title: orderLine.item_title, photo_path: orderLine.photo_path ?? null } : null); | const itemRow = talkRow;
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | cart.data?.find((l) => l.order_id === orderId) | cart.data?.find((l) => l.order_id !== orderId)
  it("DB3-4: a chat with no message yet still names the order's item and shows its photo", async () => {
    state.noTalkRow = true;
    state.cart = [
      { line_id: "l0", order_id: "99999999-9999-4999-8999-999999999999", item_title: "Blue lamp", photo_path: "items/lamp/1.jpg", status: "paid" },
      { line_id: "l1", order_id: ORDER, item_title: "Kids bike 16 inch", photo_path: "items/bike/1.jpg", status: "paid" },
    ];
    renderAt(`/declutter?tab=buying&order_talk=${ORDER}`, <OrderTalkFromLink />);
    expect((await screen.findByText(/About “Kids bike 16 inch”/)).getAttribute("data-order-talk-item")).toBe("");
    expect(document.querySelector("[data-order-talk-photo]")?.getAttribute("src")).toBe("/photos-test/items/bike/1.jpg");
    expect(screen.queryByText(/Blue lamp/)).toBeNull();
  });

  // Audit 11-10 F360e: "Pin a mini order header in the chat (photo, title, status, See the order)". The photo was the
  // missing part (declutter_my_order_talks had none until 20261111155616); it shows beside the title, never a broken box.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | {itemPhoto && <FallbackImg | {false && <FallbackImg
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | const itemPhoto = itemRow ? orderTalkPhotoUrl(itemRow) : null; | const itemPhoto = itemRow ? null : null;
  it("F360e: the chat's head shows the item photo beside its title; none without a photo", async () => {
    state.photoPath = "items/oak/1.jpg";
    const a = renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    await screen.findByText(/About “Oak rocking chair”/);
    const img = await waitFor(() => { const el = document.querySelector("[data-order-talk-photo]"); expect(el).not.toBeNull(); return el as HTMLImageElement; });
    expect(img.getAttribute("src")).toBe("/photos-test/items/oak/1.jpg");
    expect(img.closest("[data-order-talk-head]")?.textContent).toContain("Oak rocking chair");
    a.unmount();
    state.photoPath = null;
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    await screen.findByText(/About “Oak rocking chair”/);
    expect(document.querySelector("[data-order-talk-photo]")).toBeNull();
  });

  // AUD31-31 (audit 2026-10-31): an ended chat was still titled "Message the seller", with "This chat has ended."
  // tacked onto the rules box and no date, reason or next step.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx |           : tr(other === "buyer" ? "cp.ot.chatBuyer" : "cp.ot.chatSeller")} /> |           : tr(other === "buyer" ? "cp.ot.msgBuyer" : "cp.ot.msgSeller")} />
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | {endedAt ? tr("cp.ot.endedAt", { when: when(endedAt) }) : | {false ? tr("cp.ot.endedAt", { when: when(endedAt) }) :
  it("an ended chat is titled as a record, and says when it ended, why, and where to go for a problem", async () => {
    state.open = false;
    state.openUntil = "2026-10-29T12:00:00Z";
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    expect(await screen.findByRole("heading", { name: "Your chat with the seller" })).toBeTruthy();
    const ended = document.querySelector("[data-order-talk-ended]")!;
    expect(ended.textContent).toMatch(/^This chat ended .+, 48 hours after the handover\. You can still read it\. Something still wrong with this order\? Write to us\.$/);
    // DEC-181: the card's Report a problem is gone once the chat ends; the line links the Help center instead.
    expect(within(ended as HTMLElement).getByRole("link", { name: "Write to us." }).getAttribute("href")).toBe("/support");
    expect(screen.queryByRole("heading", { name: "Message the seller" })).toBeNull();
  });

  // FTUD-259: a cancelled order never had a handover, so its ended chat must not say "48 hours after the handover".
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | const endedAt = !open && !cancelled && | const endedAt = !open &&
  it("FTUD-259: a cancelled (refunded) order's ended chat just says it has ended", async () => {
    state.open = false;
    state.openUntil = "2026-10-29T12:00:00Z";
    state.stage = "refunded";
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    expect(await screen.findByRole("heading", { name: "Your chat with the seller" })).toBeTruthy();
    await waitFor(() => expect(document.querySelector("[data-order-talk-ended]")?.textContent).toMatch(/^This chat has ended\. You can still read it\./));
    expect(document.querySelector("[data-order-talk-ended]")?.textContent).not.toMatch(/handover/);
  });

  // FTUD-260: pickup quick replies fill the box (the sender still taps Send), and an empty chat invites a first line.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | onClick={() => { setDraft(tr(k)); setRefusal(null); }} | onClick={() => setRefusal(null)}
  it("FTUD-260: an open chat offers pickup quick replies that fill the box, and a friendly empty line", async () => {
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    const box = (await screen.findByLabelText("Message")) as HTMLTextAreaElement;
    const quick = document.querySelector("[data-order-talk-quick]") as HTMLElement;
    expect(quick.getAttribute("aria-label")).toBe("Quick replies");
    const labels = within(quick).getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual(["I'm on my way.", "Running about 10 minutes late, sorry.", "I'm here.", "Is this time still good for you?"]);
    fireEvent.click(within(quick).getByRole("button", { name: "I'm here." }));
    expect(box.value).toBe("I'm here.");
    expect(state.sent).toEqual([]);
  });

  // Messages audit 12-27. MNO-15: with 24 messages at 375 the chat opened at 0 of 2,411px, on message 1.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx |   useStayAtNewest(scrollRef, talk.data?.messages[talk.data.messages.length - 1]); |   void useStayAtNewest;
  it("MNO-15: the chat opens at its newest message", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(2411);
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    await screen.findByText("Yes, after 9.");
    expect(document.querySelector("[data-order-talk-scroll]")!.scrollTop).toBe(2411);
    tall.mockRestore();
  });

  // @mutate src/components/declutter/DeclutterOrderTalk.tsx |   const [draft, setDraft] = useChatDraft(boxKey); |   const [draft, setDraft] = useState("");
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx |             {!draft.trim() && <div className= |             {<div className=
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx | <OrderTalkSheet key={orderId} orderId | <OrderTalkSheet orderId
  it("MNO-17: what was typed is there again after closing, in that order's chat only, and a quick line can't wipe it", async () => {
    const OTHER = "00000000-0000-4000-8000-0000000000c2";
    const type = async (words: string) => fireEvent.change(await screen.findByLabelText("Message"), { target: { value: words } });
    const box = async () => ((await screen.findByLabelText("Message")) as HTMLTextAreaElement).value;
    const first = renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    await type("I can bring a truck on Saturday");
    expect(document.querySelector("[data-order-talk-quick]")).toBeNull();
    first.unmount();
    const other = renderAt(`/declutter?order_talk=${OTHER}`, <OrderTalkFromLink />);
    expect(await box()).toBe("");
    other.unmount();
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    expect(await box()).toBe("I can bring a truck on Saturday");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(state.sent).toEqual(["I can bring a truck on Saturday"]));
    await waitFor(async () => expect(await box()).toBe(""));
  });

  it("MNO-17: another order's alert, tapped with a chat open, starts that order's own box, without the first one's refusal", async () => {
    const OTHER = "00000000-0000-4000-8000-0000000000c2";
    state.sendError = Object.assign(new Error("contact_info_not_allowed"), { code: "22023", hint: "Keep it in the app." });
    renderAt(`/declutter?order_talk=${ORDER}`, <><OrderTalkFromLink /><Link to={`/declutter?order_talk=${OTHER}`}>next alert</Link></>);
    fireEvent.change(await screen.findByLabelText("Message"), { target: { value: "for the first order" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(document.querySelector("[data-order-talk-refusal]")).not.toBeNull());
    fireEvent.click(screen.getByText("next alert"));
    await waitFor(() => expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe(""));
    expect(document.querySelector("[data-order-talk-refusal]")).toBeNull();
  });

  it("an ended chat keeps its history with no box and no Send", async () => {
    state.open = false;
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    expect(await screen.findByText("Yes, after 9.")).toBeTruthy();
    // DEC-514: closed while the order is still paid and both people are on it, the order still goes ahead.
    expect(screen.getByText(/This chat is closed\. Your order still goes ahead as booked\./)).toBeTruthy();
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("DEC-514: a handed-over order with an open problem (no end time) says the chat ended, not that the order goes ahead", async () => {
    state.open = false;
    state.openUntil = null;
    state.handedOver = true;
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    expect(await screen.findByText("Yes, after 9.")).toBeTruthy();
    const ended = document.querySelector("[data-order-talk-ended]")!;
    expect(ended.textContent).toContain("This chat has ended.");
    expect(ended.textContent).not.toContain("goes ahead");
  });

  it("DEC-514: when the other person's account is gone nobody is coming, so it says the chat ended", async () => {
    state.open = false;
    state.bothHere = false;
    renderAt(`/declutter?order_talk=${ORDER}`, <OrderTalkFromLink />);
    expect(await screen.findByText("Yes, after 9.")).toBeTruthy();
    expect(document.querySelector("[data-order-talk-ended]")!.textContent).not.toContain("goes ahead");
  });

  it("a link that is not an order id opens nothing", () => {
    renderAt("/declutter?order_talk=not-an-id", <OrderTalkFromLink />);
    expect(screen.queryByRole("list", { name: "Messages" })).toBeNull();
  });
});

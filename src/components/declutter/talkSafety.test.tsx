/**
 * MNO-16 (messages audit 12-27): the order, pickup and delivery chats had no way to report a message or block who wrote
 * it. The server's half is proven in src/test/pglite/declutterChatsReportAndBlock.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | {!m.mine && <ReportTalkMessage | {m.mine && <ReportTalkMessage
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | const lastFromOther = open ? | const lastFromOther = !open ?
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | {!mine && <ReportTalkMessage | {mine && <ReportTalkMessage
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | const lastFromOther = ended \|\| shut ? undefined : | const lastFromOther = !ended \|\| shut ? undefined :
 * @mutate src/components/declutter/DeliveryTalk.tsx | {!m.mine && <ReportTalkMessage | {m.mine && <ReportTalkMessage
 * @mutate src/components/declutter/TalkSafety.tsx | onConfirm={() => { if (blocking) block.mutate(blocking); }} | onConfirm={() => {}}
 * @mutate src/components/declutter/TalkSafety.tsx | alsoBlock={{ name: tr("cp.ts.thisPerson"), onBlock: () => setBlocking(reporting) }} | alsoBlock={undefined}
 * Review of the messages batch:
 * @mutate src/components/declutter/TalkSafety.tsx |             <BlockSellerWaitingNotice rows={waiting} otherName={tr("cp.ts.thisPerson")} /> |
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx |   const shut = safety.blocked \|\| byMe.data === true; |   const shut = false;
 * @mutate src/components/declutter/DeliveryTalk.tsx |   const shut = safety.blocked \|\| t?.blocked === true; |   const shut = safety.blocked;
 * @mutate src/components/declutter/useSendOnce.ts |   const sending = useIsMutating({ mutationKey: sendKey }) > 0; |   const sending = false; void useIsMutating;
 * @mutate src/components/messages/chatView/useChatDraft.ts |       if (which === key) setDraft((now) => (now.trim() === sent ? "" : now)); |       void [which, sent];
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { OrderTalkFromLink } from "./DeclutterOrderTalk";
import { HandoverTalkFromLink } from "./DeclutterHandoverTalk";
import { DeliveryTalkFromLink } from "./DeliveryTalk";

const ID = "00000000-0000-4000-8000-0000000000c1";
const at = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

const blocked = vi.hoisted(() => ({ ids: [] as string[], waiting: [] as { title: string; my_side: string }[], sends: [] as string[], finish: null as null | (() => void), deliveryShut: false }));
const reported = vi.hoisted(() => ({ props: null as null | { reportedType: string; reportedId: string; alsoBlock?: { name: string; onBlock: () => void } } }));
/** A send on a slow line: it ends when the test says so. */
function slow(words: string): Promise<string> {
  blocked.sends.push(words);
  return new Promise((resolve) => { blocked.finish = () => resolve("sent"); });
}
vi.mock("@/integrations/supabase/client", () => {
  const none: Record<string, unknown> = { then: (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res) };
  for (const m of ["select", "eq", "limit"]) none[m] = () => none;
  return { supabase: { from: () => none, rpc: async (fn: string) => ({ data: fn === "declutter_block_preview" ? blocked.waiting : [], error: null }) } };
});
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" }, profile: null, isLoading: false }) }));
vi.mock("@/components/declutter/OrderTalkStep", () => ({ default: () => null }));
vi.mock("@/lib/declutter/talkRead", () => ({ markTalkRead: async () => undefined }));
vi.mock("@/lib/declutter/managerMode", () => ({ useManagerLabels: () => ({ data: new Map() }), useOrderTalkHelper: () => ({ data: null }) }));
vi.mock("@/lib/declutter/talkSafety", () => ({ blockTalkWriter: async (id: string) => { blocked.ids.push(id); } }));
vi.mock("@/components/ReportDialog", () => ({ default: (p: NonNullable<typeof reported.props>) => { reported.props = p; return <p>report dialog</p>; } }));
vi.mock("@/lib/declutter/orderTalk", () => ({
  MY_ORDER_TALKS_KEY: ["declutter", "my-order-talks"],
  fetchOrderTalk: async (id: string) => ({
    order_id: id, side: "buyer", open: true, open_until: null, handed_over: false, both_here: true,
    messages: [{ id: "o1", mine: false, body: "Pay me in cash", created_at: at(9) }, { id: "o2", mine: true, body: "No", created_at: at(8) }],
  }),
  fetchMyOrderTalks: async () => [],
  orderTalkPhotoUrl: () => null,
  sendOrderMessage: (_t: string, words: string) => slow(words),
}));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchMyCart: async () => [] }));
vi.mock("@/lib/declutter/handoverTalk", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handoverTalk")>()),
  fetchHandoverTalk: async (id: string) => ({
    talk: { id, buyer_id: "me", seller_id: "them", opened_by: "me", opened_at: at(20), expires_at: new Date(Date.now() + 3_600_000).toISOString(), closed_at: null },
    messages: [{ id: "h1", talk_id: id, sender_id: "them", body: "Rude words", created_at: at(9) }, { id: "h2", talk_id: id, sender_id: "me", body: "No", created_at: at(8) }],
  }),
  fetchTalkItems: async () => [],
  fetchTalkItemPhoto: async () => null,
  sendHandoverMessage: (_t: string, words: string) => slow(words),
}));
vi.mock("@/lib/helprTasks/talk", () => ({
  fetchDeliveryTalk: async (id: string) => ({
    task_id: id, side: "buyer", open: true, blocked: blocked.deliveryShut,
    messages: [{ id: "d1", side: "helpr", mine: false, body: "Tip me first", created_at: at(9) }, { id: "d2", side: "buyer", mine: true, body: "No", created_at: at(8) }],
  }),
  sendDeliveryMessage: (_t: string, words: string) => slow(words),
}));

const open = (path: string, ui: React.ReactNode, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => render(
  <QueryClientProvider client={qc}>
    <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => { Object.assign(blocked, { ids: [], waiting: [], sends: [], finish: null, deliveryShut: false }); reported.props = null; localStorage.clear(); });

/** Declutter's own "are you sure?" sheet, asking about the block. */
const blockSheet = () => waitFor(() => {
  const sheet = document.querySelector<HTMLElement>('[data-confirm-sheet="talk-block"]');
  if (!sheet) throw new Error("the block sheet is not open");
  return sheet;
});

describe("MNO-16: report and block in the Declutter chats", () => {
  for (const [name, path, ui, theirs, words] of [
    ["order", `/declutter?order_talk=${ID}`, <OrderTalkFromLink key="o" />, "o1", "Pay me in cash"],
    ["pickup", `/declutter?talk=${ID}`, <HandoverTalkFromLink key="h" />, "h1", "Rude words"],
    ["delivery", `/declutter?delivery_talk=${ID}`, <DeliveryTalkFromLink key="d" />, "d1", "Tip me first"],
  ] as const) {
    it(`${name} chat: only the other side's message has Report, and a report can go on to block them`, async () => {
      open(path, ui);
      const line = (await screen.findByText(words)).closest("li")!;
      const report = screen.getAllByRole("button", { name: "Report this message" });
      expect(report).toHaveLength(1);
      expect(line).toContainElement(report[0]);
      fireEvent.click(report[0]);
      await screen.findByText("report dialog");
      expect(reported.props).toMatchObject({ reportedType: "declutter_talk_message", reportedId: theirs });
      expect(blocked.ids).toEqual([]);
      reported.props!.alsoBlock!.onBlock();
      const ask = await blockSheet();
      expect(ask).toHaveTextContent("A sale between you that isn't paid yet ends now. If you're the seller, that counts as a Declutter strike for you.");
      fireEvent.click(within(ask).getByRole("button", { name: "Block" }));
      await waitFor(() => expect(blocked.ids).toEqual([theirs]));
    });
  }

  for (const [name, path, ui, theirs] of [
    ["order", `/declutter?order_talk=${ID}`, <OrderTalkFromLink key="o" />, "o1"],
    ["pickup", `/declutter?talk=${ID}`, <HandoverTalkFromLink key="h" />, "h1"],
  ] as const) {
    it(`${name} chat: Block this person is in the chat's menu, and asks first`, async () => {
      open(path, ui);
      fireEvent.keyDown(await screen.findByRole("button", { name: "Chat options" }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "Block this person" }));
      const ask = await blockSheet();
      expect(blocked.ids).toEqual([]);
      fireEvent.click(within(ask).getByRole("button", { name: "Block" }));
      await waitFor(() => expect(blocked.ids).toEqual([theirs]));
    });
  }

  // F1: the live block trigger cancels a sale still waiting to be paid and gives its seller a strike.
  it("pickup chat: Block names the unpaid sale it ends and the strike, before anything happens", async () => {
    blocked.waiting = [{ title: "Oak lamp", my_side: "seller" }];
    open(`/declutter?talk=${ID}`, <HandoverTalkFromLink />);
    fireEvent.keyDown(await screen.findByRole("button", { name: "Chat options" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Block this person" }));
    const notice = await screen.findByText(/"Oak lamp" is waiting for this person to pay\. Blocking cancels that sale, and it counts as a Declutter strike for you\./);
    expect(await blockSheet()).toContainElement(notice);
    expect((await blockSheet()).textContent).not.toMatch(/tell them/);
    expect(blocked.ids).toEqual([]);
  });

  // Seen in the pictures (12-28): opening at the newest message scrolled Block and the title out of reach.
  // @mutate src/components/declutter/DeclutterOrderTalk.tsx |             <span className="ml-auto"><TalkMenu lastFromOther={lastFromOther} onBlock={safety.block} /></span> |
  // @mutate src/components/declutter/DeclutterHandoverTalk.tsx |             <span className="ml-auto"><TalkMenu lastFromOther={lastFromOther} onBlock={safety.block} /></span> |
  it("the title and Block stay put above the scrolling messages, in both chats", async () => {
    for (const [path, ui, scroll] of [
      [`/declutter?order_talk=${ID}`, <OrderTalkFromLink key="o" />, "[data-order-talk-scroll]"],
      [`/declutter?talk=${ID}`, <HandoverTalkFromLink key="h" />, "[data-handover-talk-scroll]"],
    ] as const) {
      const sheet = open(path, ui);
      const menu = await screen.findByRole("button", { name: "Chat options" });
      expect(menu.closest(scroll)).toBeNull();
      expect(screen.getByRole("heading").closest(scroll)).toBeNull();
      expect(document.querySelector(scroll)).toContainElement(screen.getAllByRole("listitem")[0]);
      sheet.unmount();
    }
  });

  it("F5 pickup chat: after Block the message box goes, and our team is one tap away", async () => {
    open(`/declutter?talk=${ID}`, <HandoverTalkFromLink />);
    await screen.findByRole("textbox");
    fireEvent.keyDown(await screen.findByRole("button", { name: "Chat options" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Block this person" }));
    fireEvent.click(within(await blockSheet()).getByRole("button", { name: "Block" }));
    await waitFor(() => expect(document.querySelector("[data-talk-blocked]")).not.toBeNull());
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.querySelector("[data-talk-blocked-help]")!.getAttribute("href")).toBe("/support");
  });

  it("F5 delivery chat: Block says who can no longer write; a chat a block shut has no box, and a way to our team", async () => {
    const first = open(`/declutter?delivery_talk=${ID}`, <DeliveryTalkFromLink />);
    fireEvent.click(await screen.findByRole("button", { name: "Report this message" }));
    await screen.findByText("report dialog");
    reported.props!.alsoBlock!.onBlock();
    expect(await blockSheet()).toHaveTextContent("Neither of you will be able to write in this chat, not even to the third person in it. They still can.");
    first.unmount();
    blocked.deliveryShut = true;
    open(`/declutter?delivery_talk=${ID}`, <DeliveryTalkFromLink />);
    await screen.findByText("Tip me first");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.querySelector("[data-talk-blocked-help]")!.getAttribute("href")).toBe("/support");
  });

  for (const [name, path, ui] of [
    ["order", `/declutter?order_talk=${ID}`, <OrderTalkFromLink key="o" />],
    ["pickup", `/declutter?talk=${ID}`, <HandoverTalkFromLink key="h" />],
    ["delivery", `/declutter?delivery_talk=${ID}`, <DeliveryTalkFromLink key="d" />],
  ] as const) {
    it(`F7 ${name} chat: closed and opened again during a slow send, the same words cannot go twice`, async () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const first = open(path, ui, qc);
      fireEvent.change(await screen.findByRole("textbox"), { target: { value: "On my way" } });
      const form = () => document.querySelector("form")!;
      fireEvent.submit(form());
      await waitFor(() => expect(blocked.sends).toEqual(["On my way"]));
      first.unmount();
      open(path, ui, qc);
      const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
      expect(box.value).toBe("On my way");
      expect(document.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled).toBe(true);
      fireEvent.submit(form());
      expect(blocked.sends).toHaveLength(1);
      blocked.finish!();
      await waitFor(() => expect(box.value).toBe(""));
      expect(blocked.sends).toHaveLength(1);
    });
  }
});

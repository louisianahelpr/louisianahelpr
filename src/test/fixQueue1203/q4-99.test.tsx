/**
 * Fix queue 1203, Q4-99 (Declutter: notices, chats, badges).
 *
 * FTU-0821 (repeat FTU-1158): the chat a buyer opens when none of the seller's ways works for them. The review found
 * it half done: the body was still the old hand-made list and composer, and half its words were hard-coded English.
 * Now every word comes from enChatParts (cp.ht.*, Spanish in esChatParts), the word "handover" is gone from the
 * copy, and the body is the order chat's: day dividers, the shared chat bubble, who and when on a line under the
 * bubble, a composer pinned under the scrolling list with the SendHorizontal icon button, and the contact hint while
 * typing.
 *
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | {tr(who === "giver" ? "cp.ht.noWayGiver" : "cp.ht.noWaySeller")} | None of the ways this {who} offers works for you here.
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | <div className={`max-w-[85%] ${chatBubbleShape(mine)}`} style={chatBubbleStyle(mine)} | <div className="max-w-[85%] rounded-2xl px-3 py-2"
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | {leak && <p id= | {false && leak && <p id=
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | aria-label={tr("cp.ot.messages")} | aria-label="Messages"
 * @mutate src/components/declutter/SellerTalks.tsx | title={tr("cp.ht.listFailed")} | title="We couldn't load your handover chats."
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | {!iAmSeller && porchOpen && !shut && ( | {false && porchOpen && !shut && (
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | {sendError && <p id= | {false && sendError && <p id=
 * @mutate src/components/declutter/DeclutterHandoverTalk.tsx | Array.isArray(i.handovers) && i.handovers.includes("porch")); | Array.isArray(i.handovers) && i.handovers.includes("meetup"));

 *
 * FTU-1158: once the seller adds porch pickup, the buyer gets "Go to checkout" in the chat; a refused send is said
 * under the message box (the order chat's refusal line), not in a toast.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "../helpers/blankNonCode";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";

const BUYER = "00000000-0000-4000-8000-0000000000b1";
const SELLER = "00000000-0000-4000-8000-0000000000a1";
const state = { me: SELLER, listFails: false, talks: [] as unknown[], handovers: ["meetup"] as string[], sendRefusal: null as string | null };
const today = (h: number) => { const d = new Date(); d.setHours(h, 5, 0, 0); return d.toISOString(); };
const yesterday = (h: number) => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(h, 5, 0, 0); return d.toISOString(); };

vi.mock("@/lib/declutter/talkRead", () => ({ markTalkRead: async () => undefined }));
vi.mock("@/pages/user/useBlockedByMe", () => ({ useBlockedByMe: () => ({ data: false }) })); // F5: its proof is talkSafety.test.tsx
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: state.me } }) }));
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: async () => undefined }));
vi.mock("@/lib/declutter/handoverTalk", () => ({
  fetchHandoverTalk: async () => ({
    talk: {
      id: "t1", buyer_id: BUYER, seller_id: SELLER, opened_by: BUYER, opened_at: yesterday(9),
      expires_at: new Date(Date.now() + 2 * 86_400_000).toISOString(), closed_at: null,
    },
    messages: [
      { id: "m1", talk_id: "t1", sender_id: BUYER, body: "¿Porche?", created_at: yesterday(10) },
      { id: "m2", talk_id: "t1", sender_id: SELLER, body: "Sí, claro.", created_at: today(9) },
    ],
  }),
  fetchTalkItems: async () => [{ item_id: "i1", title: "Lámpara", handovers: state.handovers, price_cents: 1500 }],
  fetchTalkItemPhoto: async () => "/photos/lamp.jpg",
  fetchMyOpenHandoverTalks: async () => { if (state.listFails) throw new Error("offline"); return state.talks; },
  sendHandoverMessage: async () => { if (state.sendRefusal) throw new Error(state.sendRefusal); return "m3"; },
  openHandoverTalk: async () => "t1",
  addHandover: async () => undefined,
}));

import { HandoverTalkFromLink, NoWayWorks } from "@/components/declutter/DeclutterHandoverTalk";
import { SellerTalks } from "@/components/declutter/SellerTalks";

function show(node: React.ReactNode, entry = "/declutter?talk=t1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

// Every English sentence this screen can show (its own cp.ht.* words and the order chat's words it reuses).
const ENGLISH = Object.entries(enChatParts)
  .filter(([k]) => k.startsWith("cp.ht.") || k.startsWith("cp.ot."))
  .map(([, v]) => v.replace(/\{\w+\}/g, "").replace(/^ /, "").trim())
  .filter((v) => v.length >= 4);

/** Every word a member reads or hears: the text, the labels, the placeholders. */
function everyWord(root: HTMLElement): string {
  const attrs = [...root.querySelectorAll("[aria-label],[placeholder],[title]")].flatMap((el) =>
    ["aria-label", "placeholder", "title"].map((a) => el.getAttribute(a) ?? ""));
  return [root.textContent ?? "", ...attrs].join(" \n ");
}

function expectNoEnglish(words: string) {
  for (const en of ENGLISH) expect(words, `English left: ${en}`).not.toContain(en);
  for (const w of [/\bMessage\b/, /\bSend\b/, /\bClose\b/, /\bYou ·/, /\bThe (buyer|seller)\b/, /handover/i, /\bOpening/, /\bToday\b/, /\bYesterday\b/]) {
    expect(words, `English left: ${w}`).not.toMatch(w);
  }
}

beforeEach(async () => {
  state.me = SELLER;
  state.listFails = false;
  state.talks = [];
  state.handovers = ["meetup"];
  state.sendRefusal = null;
  const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
  await act(async () => { setLang("es"); await ensureLangLoaded(); });
});

afterEach(async () => {
  cleanup();
  const { __resetLangForTests } = await import("@/lib/i18n/language");
  __resetLangForTests();
});

describe("FTU-0821: the chat about getting an item, all in Spanish and built like the order chat", () => {
  it("FTU-0821: every new cp.ht.* word has Spanish, and none of the copy says handover", () => {
    const keys = Object.keys(enChatParts).filter((k) => k.startsWith("cp.ht."));
    expect(keys.length).toBeGreaterThan(15);
    for (const k of keys) {
      const es = (esChatParts as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enChatParts as Record<string, string>)[k]);
      expect((enChatParts as Record<string, string>)[k], k).not.toMatch(/handover|—/i);
    }
    expect(enChatParts["cp.ht.listFailed"]).toBe("We couldn't load your chats about getting items.");
  });

  it("FTU-0821: the seller's sheet in Spanish has no English left", async () => {
    show(<HandoverTalkFromLink />);
    const sheet = await waitFor(() => { const el = document.querySelector<HTMLElement>("[data-handover-talk]"); expect(el).not.toBeNull(); return el!; });
    await screen.findByText("Sí, claro.");
    await screen.findByText("Sobre “Lámpara”");
    await screen.findByRole("button", { name: "Agregar recogida en el porche a Lámpara" });
    expect(screen.getByText("Acuerden cómo recogerlo")).toBeTruthy();
    expect(screen.getByText(/Solo usted y el comprador pueden leer esto\./)).toBeTruthy();
    expect(screen.getByRole("list", { name: "Mensajes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enviar" })).toBeTruthy();
    expect(screen.getByPlaceholderText("Escríbale al comprador")).toBeTruthy();
    expectNoEnglish(everyWord(sheet));
  });

  it("FTU-0821: day dividers, the shared bubble, who and when under it, a pinned composer with the icon button", async () => {
    show(<HandoverTalkFromLink />);
    await screen.findByText("Sí, claro.");
    const list = screen.getByRole("list", { name: "Mensajes" });
    const days = within(list).getAllByRole("listitem").filter((li) => li.hasAttribute("data-handover-talk-day")).map((d) => d.textContent);
    expect(days).toEqual(["Ayer", "Hoy"]);
    const theirs = document.querySelector<HTMLElement>('[data-handover-talk-bubble="theirs"]')!;
    const mine = document.querySelector<HTMLElement>('[data-handover-talk-bubble="mine"]')!;
    expect(theirs.className).toContain("rounded-bl-md");
    expect(mine.className).toContain("rounded-br-md");
    expect(mine.getAttribute("style")).toContain("--bark");
    // Who and when sit on their own line under the bubble, never inside it.
    expect(theirs.textContent).toBe("¿Porche?");
    expect(theirs.nextElementSibling?.getAttribute("data-handover-talk-meta")).toBe("");
    expect(theirs.nextElementSibling?.textContent).toMatch(/^El comprador · /);
    expect(mine.nextElementSibling?.textContent).toMatch(/^Usted · /);
    // The composer is outside the scrolling part, so Send stays on screen; Send is the icon button.
    const scroll = document.querySelector("[data-handover-talk-scroll]")!;
    const composer = document.querySelector("[data-handover-talk-composer]")!;
    expect(scroll.contains(composer)).toBe(false);
    expect(composer.parentElement).toBe(scroll.parentElement);
    const send = within(composer as HTMLElement).getByRole("button", { name: "Enviar" });
    expect(send.getAttribute("type")).toBe("submit");
    expect(send.querySelector("svg.lucide-send-horizontal, svg.lucide-send-horizontal-icon")).not.toBeNull();
    // The old footer (Close + Send under the sheet) is gone: one way to close, the sheet's X.
    expect(screen.getAllByRole("button", { name: "Cerrar" })).toHaveLength(1);
  });

  it("FTU-0821: a phone number is flagged under the box while typing, in Spanish", async () => {
    show(<HandoverTalkFromLink />);
    const box = await screen.findByPlaceholderText("Escríbale al comprador");
    expect(document.querySelector("[data-handover-talk-leak]")).toBeNull();
    fireEvent.change(box, { target: { value: "llámeme al 225 555 0142" } });
    const hint = await waitFor(() => { const el = document.querySelector("[data-handover-talk-leak]"); expect(el).not.toBeNull(); return el!; });
    expect(hint.textContent).toMatch(/^Eso parece un dato de contacto o de pago \(“.+”\)\. Este mensaje no se enviará así\.$/);
    expect(box.getAttribute("aria-describedby")).toBe(hint.id);
  });

  it("FTU-0821: the checkout's no-way box and the seller's list are Spanish too", async () => {
    const seller = show(<NoWayWorks sellerId={SELLER} />);
    expect(screen.getByRole("button", { name: "Escribirle al vendedor" })).toBeTruthy();
    expectNoEnglish(everyWord(seller.container));
    seller.unmount();
    const giver = show(<NoWayWorks sellerId={SELLER} who="giver" />);
    expect(screen.getByRole("button", { name: "Escribirle a quien lo regala" })).toBeTruthy();
    expect(giver.container.textContent).toContain("Ninguna de las formas que ofrece quien lo regala");
    expectNoEnglish(everyWord(giver.container));
    giver.unmount();
    state.talks = [{ id: "t1", buyer_id: BUYER, seller_id: SELLER, opened_by: BUYER, opened_at: yesterday(9), expires_at: new Date(Date.now() + 2 * 86_400_000).toISOString(), closed_at: null }];
    const list = show(<SellerTalks />);
    expect(await screen.findByRole("button", { name: "Abrir chat" })).toBeTruthy();
    expect(list.container.textContent).toMatch(/Un comprador no puede usar ninguna de las formas que usted ofrece\. El chat está abierto hasta .+\./);
    expectNoEnglish(everyWord(list.container));
    list.unmount();
    state.listFails = true;
    const failed = show(<SellerTalks />);
    expect(await screen.findByText("No pudimos cargar sus chats sobre cómo recoger artículos.")).toBeTruthy();
    failed.unmount();
  });

  it("FTU-0821: no hard-coded English sentence is left in the file", () => {
    const src = blankComments(readFileSync(join(process.cwd(), "src/components/declutter/DeclutterHandoverTalk.tsx"), "utf8"));
    for (const old of [
      "Message the ${who}", "Opening…", "handover chats", "We couldn't load this chat.", "This chat has ended.", "It's open until",
      ">Close<", "\"Sending…\"", "We couldn't load the items.", "A buyer can't use any way you offer.", "aria-label=\"Messages\"",
      ">Message</label>", "None of the ways this", "Can the buyer pick it up", "Porch pickup added.", "Only you and the",
      "This chat isn't available", "Open chat",
    ]) expect(src, old).not.toContain(old);
  });
});

describe("FTU-1158: the buyer can check out from the chat, and a refused send stays under the box", () => {
  it("FTU-1158: after the seller adds porch pickup, the buyer sees Go to checkout to the Buying tab", async () => {
    state.me = BUYER;
    state.handovers = ["meetup", "porch"];
    show(<HandoverTalkFromLink />);
    const go = await screen.findByRole("link", { name: "Ir a pagar" });
    expect(go.getAttribute("href")).toBe("/declutter?tab=buying");
    expect(enChatParts["cp.ht.goCheckout"]).toBe("Go to checkout");
    expect(esChatParts["cp.ht.goCheckout"]).toBe("Ir a pagar");
  });

  it("FTU-1158: no checkout button before porch pickup, and never for the seller", async () => {
    state.me = BUYER;
    const before = show(<HandoverTalkFromLink />);
    await screen.findByText("Sí, claro.");
    await screen.findByText("Sobre “Lámpara”");
    expect(screen.queryByRole("link", { name: "Ir a pagar" })).toBeNull();
    before.unmount();
    state.me = SELLER;
    state.handovers = ["porch"];
    show(<HandoverTalkFromLink />);
    await screen.findByText("Sobre “Lámpara”");
    expect(screen.queryByRole("link", { name: "Ir a pagar" })).toBeNull();
  });

  it("FTU-1158: a refused send shows the server's words under the box, tied to it, with no toast", async () => {
    const { toast } = await import("sonner");
    state.sendRefusal = "Ese mensaje tiene un número de teléfono.";
    show(<HandoverTalkFromLink />);
    const box = await screen.findByPlaceholderText("Escríbale al comprador");
    fireEvent.change(box, { target: { value: "hola" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    const line = await waitFor(() => { const el = document.querySelector<HTMLElement>("[data-handover-talk-send-error]"); expect(el).not.toBeNull(); return el!; });
    expect(line.getAttribute("role")).toBe("alert");
    expect(line.textContent).toBeTruthy();
    expect(document.querySelector("[data-handover-talk-composer]")!.contains(line)).toBe(true);
    expect(box.getAttribute("aria-describedby")).toContain(line.id);
    expect(vi.mocked(toast.error)).not.toHaveBeenCalled();
  });
});

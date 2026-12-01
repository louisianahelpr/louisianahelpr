/**
 * A buyer's no-show report on the order card (owner 10-30): both sides see where it stands, since a toast for a
 * confirmation shows nothing (toastPolicy), and the seller's card has the answer.
 *
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |   if (!by) return null; |   if (!by && false) return null;
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |     onError: (err) => setFailed(declutterErrorMessage(err)), |     onError: () => {},
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx | disabled={answer.isPending \|\| !note.trim()} | disabled={answer.isPending}
 * Audit 12-1 #6: both cards and the "They didn't show" button were English in Spanish mode.
 * @mutate src/lib/i18n/esDeclPanels.ts |   "dns.answerBy": "Responda antes del {when}.", |   "dns.answerBy": "Answer by {when}.",
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |         {t(delivery ? "dns.toldNotDelivered" : "dns.toldNoShow", { when: when(by) })} |         You told us the seller didn't show. The seller has until {when(by)} to answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  handover: {} as Record<string, unknown>,
  answered: [] as string[][],
  refuse: null as Error | null,
}));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async () => state.handover,
  answerNoShow: async (orderId: string, note: string) => {
    if (state.refuse) throw state.refuse;
    state.answered.push([orderId, note]);
  },
}));

import { NoShowAnswer } from "./DeclutterNoShowAnswer";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const reported = { no_show_reported_at: "2026-10-30T10:00:00Z", no_show_answer_by: "2026-10-31T10:00:00Z" };
function show(side: "buyer" | "seller", delivery = false, free = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><NoShowAnswer orderId="o1" side={side} delivery={delivery} free={free} /></QueryClientProvider>);
}
beforeEach(() => {
  state.handover = {};
  state.answered = [];
  state.refuse = null;
});
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("a buyer's no-show report on the order card", () => {
  it("no report: nothing shows", async () => {
    const { container } = show("seller");
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });

  it("the buyer reads that nothing is refunded yet, and what happens next", async () => {
    state.handover = reported;
    show("buyer");
    const told = await screen.findByRole("status");
    expect(told.textContent).toMatch(/The seller has until .* to answer/);
    expect(told.textContent).toContain("If they don't, you get everything back and they get a strike.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a free pickup speaks of no money", async () => {
    state.handover = reported;
    show("seller", false, true);
    const card = await screen.findByText(/The buyer says you didn't show/);
    expect(card.parentElement?.textContent).not.toMatch(/refunded|money/i);
  });

  it("the seller answers in words; Send needs them, and the note goes up trimmed", async () => {
    state.handover = reported;
    show("seller");
    const send = await screen.findByRole("button", { name: "I was there" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "  On the porch from nine. " } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(state.answered).toEqual([["o1", "On the porch from nine."]]));
  });

  it("a delivery says so", async () => {
    state.handover = reported;
    show("seller", true);
    expect(await screen.findByRole("button", { name: "I delivered it" })).toBeTruthy();
    expect(screen.getByText(/The buyer says it wasn't delivered/)).toBeTruthy();
  });

  it("a refused answer is said on the card, beside the button", async () => {
    state.handover = reported;
    state.refuse = Object.assign(new Error("no_show_answer_late"), { userMessage: "The 24 hours to answer are over." });
    show("seller");
    await screen.findByRole("button", { name: "I was there" });
    fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Late" } });
    fireEvent.click(screen.getByRole("button", { name: "I was there" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The 24 hours to answer are over.");
  });
});

describe("audit 12-1 #6: the no-show cards in Spanish", () => {
  it("the buyer's status and the seller's answer read in Spanish, with no English left", async () => {
    setLang("es");
    await ensureLangLoaded();
    state.handover = reported;
    show("buyer");
    const told = await screen.findByRole("status");
    expect(told.textContent).toMatch(/^Nos dijo que el vendedor no se presentó\. El vendedor tiene hasta el .+ para responder\. Si el vendedor no responde, usted recibe todo de vuelta/);
    expect(told.textContent).not.toMatch(/You told|If they|decides/);
    cleanup();
    show("seller", true);
    const says = await screen.findByText("El comprador dice que no se entregó.");
    const card = says.parentElement!;
    expect(card.textContent).toMatch(/Responda antes del .+\. Si no responde, al comprador se le devuelve el dinero/);
    expect(card.textContent).toContain("¿Qué pasó?");
    expect(screen.getByRole("button", { name: "Lo entregué" })).toBeTruthy();
    expect(card.textContent).not.toMatch(/Answer by|If you|What happened|I delivered/);
  });
});

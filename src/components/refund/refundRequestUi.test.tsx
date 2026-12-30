/**
 * Board 141 (Q2272) client: what each side is offered and what is sent.
 *   - Ask: nothing is sendable until a choice, a valid amount and a reason;
 *     Part sends the amount in cents, All of it sends no amount (the server
 *     uses the whole price); the button names the Helpr by first name.
 *   - Answer: Agree shows the refund and the Helpr's take-home (money ink);
 *     Come back and finish is offered only on a booked job not started (the
 *     schedule-change rule), never as a greyed choice; the sent answer is the
 *     one picked.
 *   - The panel and the chip render nothing outside the job lists' switch
 *     provider (no session, no read), and the panel says where a request
 *     stands to each side.
 *
 * @mutate src/lib/refundRequests/index.ts |     p_amount_cents: (scope === "all" ? null : amountCents) as number, |     p_amount_cents: amountCents as number,
 * MOQ-05 (audit 12-27): an amount the payment can't give back is refused on the sheet, with the most it can.
 * @mutate src/components/refund/RefundRequestDialog.tsx | amountCents >= 100 && amountCents <= mostCents; | amountCents >= 100;
 * @mutate src/components/refund/RefundRequestDialog.tsx | (limit.giftCard \|\| limit.mostCents < 100) | limit.mostCents < -1
 * @mutate src/components/refund/RefundAnswerDialog.tsx |     ...(finishOffered |     ...(true
 * @mutate src/components/refund/RefundsSwitch.tsx | const RefundsOnContext = createContext(false); | const RefundsOnContext = createContext(true);
 *
 * A3-21 (audit 11-01): the panel used only its own sentence. Now the shared next-step line leads it: the asked side
 * "Next: answer Lexi L.'s refund request · by <answer_by>", the asker "Waiting on Jolie T. to answer · by <answer_by>".
 * @mutate src/components/refund/RefundRequestPanel.tsx |       <NextStep value={step} className="!text-ds-13" /> |
 * @mutate src/components/refund/RefundRequestPanel.tsx |       ? { who: "them", text: wordInLang(named ? "jw.refund.waitName" : "jw.refund.waitHelpr", `Waiting on ${named ?? "your Helpr"} to answer`, { name: named ?? "" }), by } |       ? null
 *
 * JWO-20 (12-29): the answer sheet and every state after the answer were English for a Spanish reader.
 * @mutate src/components/refund/RefundAnswerDialog.tsx | sub: wordInLang("jw.refund.declineSub", "Our team will decide") | sub: "Our team will decide"
 * @mutate src/components/refund/RefundRequestPanel.tsx | wordInLang("jw.refund.finishMine", "You offered | ((_k: string, w: string) => w)("jw.refund.finishMine", "You offered
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

const rpc = vi.fn();
let latestRow: Record<string, unknown> | null = null;
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq", "order", "limit"]) chain[m] = vi.fn(() => chain);
  chain.maybeSingle = vi.fn(() => Promise.resolve({ data: latestRow, error: null }));
  return { supabase: { ...chain, rpc: (...a: unknown[]) => rpc(...a) } };
});
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticSuccess: vi.fn(), hapticLight: vi.fn() }));
// The switch is on for this viewer; the provider is what reads it.
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));

import { RefundRequestDialog } from "./RefundRequestDialog";
import { RefundAnswerDialog } from "./RefundAnswerDialog";
import { RefundRequestPanel } from "./RefundRequestPanel";
import { RefundsOnContext, RefundsSwitchProvider } from "./RefundsSwitch";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import type { RefundRequest } from "@/lib/refundRequests";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const POSTER = "11111111-1111-4111-8111-111111111111";
const HELPR = "22222222-2222-4222-8222-222222222222";
const JOB = {
  id: "33333333-3333-4333-8333-333333333333", title: "Assemble a bookshelf", budget: 40, status: "in_progress",
  payment_status: "escrow", customer_id: POSTER, helper_id: HELPR, date_needed: jobLocalDateISO(3), start_time: "10:00",
  helper_fee_percent: null, helper_fee_flat_cents: null, urgent_fee: 0,
};
const REQUEST: RefundRequest = {
  id: "44444444-4444-4444-8444-444444444444", job_id: JOB.id, requester_id: POSTER, responder_id: HELPR,
  refund_scope: "part", amount_cents: 2000, budget_cents: 4000, reason: "Two shelves are still missing their back panel.",
  status: "open", answer_by: new Date(Date.now() + 86400e3).toISOString(), answered_at: null, dispute_id: null, created_at: new Date().toISOString(),
};

function wrap(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  rpc.mockReset();
  latestRow = null;
});

describe("Ask for a refund (the poster)", () => {
  const open = () =>
    wrap(<RefundRequestDialog open onOpenChange={() => {}} job={JOB} helperName="Jolie T." userId={POSTER} />);

  it("is not sendable until a choice, an amount and what happened; the button names the Helpr", () => {
    open();
    const send = screen.getByRole("button", { name: "Send to Jolie" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Part of it/ }));
    fireEvent.change(screen.getByLabelText("How much back?"), { target: { value: "20" } });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "Two shelves are still missing their back panel." } });
    expect(send).not.toBeDisabled();
  });

  it("Part of it sends the amount in cents", async () => {
    rpc.mockResolvedValue({ data: REQUEST.id, error: null });
    open();
    fireEvent.click(screen.getByRole("radio", { name: /Part of it/ }));
    fireEvent.change(screen.getByLabelText("How much back?"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "Two shelves are still missing their back panel." } });
    fireEvent.click(screen.getByRole("button", { name: "Send to Jolie" }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith("rpc_open_refund_request", expect.objectContaining({ p_job_id: JOB.id, p_scope: "part", p_amount_cents: 2000 }));
  });

  it("All of it sends no amount: the server uses the whole price", async () => {
    rpc.mockResolvedValue({ data: REQUEST.id, error: null });
    open();
    fireEvent.click(screen.getByRole("radio", { name: /All of it/ }));
    expect(screen.queryByLabelText("How much back?")).toBeNull();
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "They never came to do the job at all." } });
    fireEvent.click(screen.getByRole("button", { name: "Send to Jolie" }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith("rpc_open_refund_request", expect.objectContaining({ p_scope: "all", p_amount_cents: null }));
  });

  const WHY = "Two shelves are still missing their back panel.";
  const askPart = async (value: string, limit: { most_cents: number; gift_card: boolean; covers_card?: boolean }) => {
    rpc.mockImplementation((name: string) => Promise.resolve(name === "refund_request_part_limit" ? { data: limit, error: null } : { data: REQUEST.id, error: null }));
    open();
    fireEvent.click(screen.getByRole("radio", { name: /Part of it/ }));
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: WHY } });
    if (limit.gift_card) return;
    await screen.findByText(/The most you can ask for in part is/);
    fireEvent.change(screen.getByLabelText("How much back?"), { target: { value } });
  };

  it("MOQ-05: more than the payment can give back is not sendable, and the sheet says the most; that much is", async () => {
    await askPart("37.31", { most_cents: 3730, gift_card: false });
    expect(screen.getByText("The most you can ask for in part is $37.30. For more than that, pick All of it.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send to Jolie" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("How much back?"), { target: { value: "37.30" } });
    expect(screen.getByRole("button", { name: "Send to Jolie" })).not.toBeDisabled();
  });

  // @mutate src/lib/refundRequests/index.ts | coversCard: v.covers_card === true | coversCard: false
  it("MOQ-06: when the card cost set the most, the sheet says so in plain words; All of it stays possible", async () => {
    await askPart("30.03", { most_cents: 3002, gift_card: false, covers_card: true });
    expect(screen.getByText("The most you can ask for in part is $30.02. The rest has to cover the card cost. For more than that, pick All of it.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send to Jolie" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("How much back?"), { target: { value: "30.02" } });
    expect(screen.getByRole("button", { name: "Send to Jolie" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /All of it/ }));
    expect(screen.getByRole("button", { name: "Send to Jolie" })).not.toBeDisabled();
  });

  it("MOQ-05: a job a gift card helped pay for takes no part, and says who sorts it out; All of it still sends", async () => {
    await askPart("", { most_cents: 0, gift_card: true });
    expect(await screen.findByText(/A gift card helped pay for this job, so a part refund has to go through our team/)).toBeInTheDocument();
    expect(screen.queryByLabelText("How much back?")).toBeNull();
    expect(screen.getByRole("button", { name: "Send to Jolie" })).toBeDisabled();
    // Nothing in part can be sent, so no amount is promised back.
    expect(document.body.textContent).not.toMatch(/goes back to how you paid/);
    fireEvent.click(screen.getByRole("radio", { name: /All of it/ }));
    expect(screen.getByRole("button", { name: "Send to Jolie" })).not.toBeDisabled();
  });

  it("a refund is on the job already, so no part can be sent: it says so, never 'the most is $0.00'", async () => {
    rpc.mockResolvedValue({ data: { most_cents: 0, gift_card: false }, error: null });
    open();
    fireEvent.click(screen.getByRole("radio", { name: /Part of it/ }));
    expect(await screen.findByText(/Some of this payment already went back to you, so a part refund has to go through our team/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\$0\.00|\$0\b|goes back to how you paid/);
    expect(screen.queryByLabelText("How much back?")).toBeNull();
  });

  // @mutate src/components/refund/RefundRequestDialog.tsx | <DialogHero title={wordInLang("jw.refund.title", "Ask for a refund")} /> | <DialogHero title="Ask for a refund" />
  // @mutate src/components/refund/RefundRequestDialog.tsx | label: wordInLang("jw.refund.all", "All of it") | label: "All of it"
  it("the whole sheet is in the member's language: the words it points to are the words on its buttons", async () => {
    setLang("es");
    await ensureLangLoaded();
    try {
      rpc.mockResolvedValue({ data: { most_cents: 3730, gift_card: false }, error: null });
      open();
      fireEvent.click(screen.getByRole("radio", { name: /Una parte/ }));
      expect(await screen.findByText("Lo más que puede pedir como parte es $37.30. Si quiere más, elija Todo.")).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: /^Todo/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Enviar a Jolie" })).toBeDisabled();
      expect(document.body.textContent).not.toMatch(/Ask for|Part of it|All of it|How much|What happened|can agree|Cancel(?!ar)|Send to/);
    } finally {
      setLang("en");
    }
  });

  it("a part as big as the price is not sendable", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: /Part of it/ }));
    fireEvent.change(screen.getByLabelText("How much back?"), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "Two shelves are still missing their back panel." } });
    expect(screen.getByRole("button", { name: "Send to Jolie" })).toBeDisabled();
  });
});

describe("Refund request (the Helpr)", () => {
  const answer = (job = JOB) =>
    wrap(<RefundAnswerDialog open onOpenChange={() => {}} job={job} request={REQUEST} posterName="Lexi L." feeFallbackPercent={12} userId={HELPR} />);

  it("Agree shows the refund and the take-home in money ink; Come back and finish offered on a job under way (Q2326)", () => {
    answer();
    const agree = screen.getByRole("radio", { name: /Agree · refund \$20/ });
    // $40 - $20 = $20, less the free tier's 12% = $17.60, paid as $17.
    expect(agree.textContent).toContain("You take home the rest: $17");
    for (const money of agree.querySelectorAll(".text-\\[hsl\\(var\\(--burnt-sienna\\)\\)\\]")) {
      expect(money.textContent).toMatch(/^\$\d/);
    }
    expect(screen.getByRole("radio", { name: /Come back and finish/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /I don't agree/ })).toBeTruthy();
    expect(screen.getByText(/Lexi asked for/)).toBeTruthy();
  });

  it("on a booked job not started yet, Come back and finish is offered and sends a time", async () => {
    rpc.mockResolvedValue({ data: { status: "finish_offered" }, error: null });
    const ahead = jobLocalDateISO(5);
    answer({ ...JOB, status: "accepted", date_needed: ahead });
    fireEvent.click(screen.getByRole("radio", { name: /Come back and finish/ }));
    const date = document.querySelector('input[type="date"]') as HTMLInputElement;
    const later = jobLocalDateISO(6);
    fireEvent.change(date, { target: { value: later } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith("rpc_answer_refund_request", expect.objectContaining({ p_answer: "finish", p_date: later, p_request_id: REQUEST.id }));
  });

  it("no Come back and finish where the date/time request would refuse it (a job in revision), never a greyed choice", () => {
    answer({ ...JOB, status: "revision_requested" });
    expect(screen.queryByRole("radio", { name: /Come back and finish/ })).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("I don't agree sends that answer", async () => {
    rpc.mockResolvedValue({ data: { status: "declined" }, error: null });
    answer();
    fireEvent.click(screen.getByRole("radio", { name: /I don't agree/ }));
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith("rpc_answer_refund_request", expect.objectContaining({ p_answer: "decline", p_date: null }));
  });
});

describe("the panel on the job card", () => {
  it("renders nothing outside the job lists' switch provider (no read made)", async () => {
    latestRow = REQUEST as unknown as Record<string, unknown>;
    const { container } = wrap(<RefundRequestPanel job={JOB} userId={HELPR} otherName="Lexi Lombas" feeFallbackPercent={12} expanded />);
    // Long enough for a read that WAS made to have answered and rendered.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.textContent).toBe("");
  });

  it("the Helpr asked sees who asked, how much, by when, and Answer", async () => {
    latestRow = REQUEST as unknown as Record<string, unknown>;
    wrap(
      <RefundsSwitchProvider>
        <RefundRequestPanel job={JOB} userId={HELPR} otherName="Lexi Lombas" feeFallbackPercent={12} expanded />
      </RefundsSwitchProvider>,
    );
    expect(await screen.findByText(/Lexi L\. asked for/)).toBeTruthy();
    const step = document.querySelector("[data-next-step]");
    expect(step?.getAttribute("data-next-step")).toBe("you");
    expect(step?.textContent).toMatch(/^Next: answer Lexi L\.'s refund request · by \w{3}, /);
    expect(screen.getByText("$20").className).toContain("burnt-sienna");
    expect(screen.getByRole("button", { name: "Answer" })).toBeTruthy();
  });

  it("the poster sees what they asked and who answers", async () => {
    latestRow = REQUEST as unknown as Record<string, unknown>;
    // The context's value as the provider sets it (the switch read once by the lists).
    wrap(
      <RefundsOnContext.Provider value>
        <RefundRequestPanel job={JOB} userId={POSTER} otherName="Jolie Thibodeaux" feeFallbackPercent={null} expanded />
      </RefundsOnContext.Provider>,
    );
    expect(await screen.findByText(/You asked Jolie T\. for/)).toBeTruthy();
    const step = document.querySelector("[data-next-step]");
    expect(step?.getAttribute("data-next-step")).toBe("them");
    expect(step?.textContent).toMatch(/^Waiting on Jolie T\. to answer · by \w{3}, /);
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
    // The poster can take a waiting request back.
    rpc.mockResolvedValue({ data: { status: "closed" }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Withdraw request" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("rpc_withdraw_refund_request", { p_request_id: REQUEST.id }));
  });
});

describe("JWO-20: a Spanish reader's refund request", () => {
  const ENGLISH = /\b(You|Your|Our|The|refund|agreed|answer|Answer|Agree|pay|paid|back|team|closed|rest|and|of)\b/;
  const inSpanish = async (run: () => Promise<void> | void) => {
    setLang("es");
    await ensureLangLoaded();
    try { await run(); } finally { setLang("en"); }
  };
  const job = { ...JOB, urgent_fee: 10 };

  it("the answer sheet, with the amounts still in the money ink", () => inSpanish(() => {
    wrap(<RefundAnswerDialog open onOpenChange={() => {}} job={{ ...job, title: "Repisa" }} request={{ ...REQUEST, reason: "Falta el fondo." }} posterName="Lexi L." feeFallbackPercent={10} userId={HELPR} />);
    expect(screen.getByRole("radio", { name: /No estoy de acuerdo/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enviar respuesta" })).toBeDisabled();
    expect(document.body.textContent).toContain("Lexi pidió que le devuelva $20: “Falta el fondo.”");
    expect(document.body.textContent).toMatch(/Son \$20 del precio y \$5 del cargo por urgencia/);
    expect(document.querySelector("[data-refund-ask] span")?.textContent).toBe("$20");
    expect(document.querySelector("[role=dialog]")?.textContent).not.toMatch(ENGLISH);
  }));

  const states: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ["agreed", { status: "agreed" }, {}],
    ["agreed, all of it", { status: "agreed", refund_scope: "all" }, {}],
    ["agreed and settled", { status: "agreed" }, { payment_status: "released" }],
    ["declined", { status: "declined" }, {}],
    ["offered to finish", { status: "finish_offered" }, {}],
    ["coming back", { status: "coming_back" }, {}],
    ["closed, the Helpr changed", { status: "closed", closed_reason: "helpr_changed" }, {}],
    ["closed, a dispute", { status: "closed", closed_reason: "dispute_open" }, {}],
    ["closed, the job ended", { status: "closed", closed_reason: "job_not_active" }, {}],
    ["closed, the payment", { status: "closed", closed_reason: "not_held" }, {}],
    ["closed, other", { status: "closed", closed_reason: "x" }, {}],
  ];
  for (const viewer of [POSTER, HELPR]) {
    it.each(states)(`${viewer === POSTER ? "the poster" : "the Helpr"} reads "%s" in Spanish`, (_n, row, jobOver) => inSpanish(async () => {
      latestRow = { ...REQUEST, ...row };
      wrap(
        <RefundsOnContext.Provider value={true}>
          <RefundRequestPanel job={{ ...job, title: "Repisa", ...jobOver }} userId={viewer} otherName="Ana Paz" feeFallbackPercent={viewer === HELPR ? 10 : null} expanded />
        </RefundsOnContext.Provider>,
      );
      if (viewer === HELPR && row.status === "closed") {
        await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
        expect(document.querySelector("[data-refund-request]")).toBeNull();
        return;
      }
      await waitFor(() => expect(document.querySelector("[data-refund-request]")).not.toBeNull());
      const words = document.querySelector("[data-refund-request]")!.textContent!;
      expect(words.length).toBeGreaterThan(30);
      expect(words).not.toMatch(ENGLISH);
      expect(words).not.toMatch(/\{\w+\}/);
    }));
  }
});

// @mutate src/pages/quotes/QuoteRequestPage.tsx | disabled={cancel.isPending} onClick={() => setConfirmCancel(true)}> | disabled={cancel.isPending} onClick={() => cancel.mutate()}>
// @mutate src/components/quotes/quotesUi.tsx |   return r.status === "open" && !!r.quotes_close_at && new Date(r.quotes_close_at).getTime() <= now; |   return false;
// @mutate src/pages/quotes/QuoteRequestPage.tsx |       {agreed && accepted && !request.job_id && !tooLate && ( |       {agreed && accepted && !request.job_id && (
// @mutate src/pages/quotes/QuoteRequestPage.tsx |       {open && !tooLate && <SetMyOwnPrice |       {open && <SetMyOwnPrice
// @mutate src/pages/quotes/QuoteRequestPage.tsx |           declineOnly={tooLate}\n | 
// @mutate src/pages/quotes/QuoteRequestPage.tsx |   const jobDay = paid.data?.day ?? request.date_needed; |   const jobDay = request.date_needed;
/**
 * The poster's quote page (audit 12-27).
 * JPO-21: "Cancel this request" closed every quote on one tap; it asks first and names whose quotes go.
 * JPO-22: once the time for quotes is over, or the day itself is too close or gone, the page says so and leads on.
 * JPO-24: in Spanish, the money lines first.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const state = { rpc: {} as Record<string, unknown>, calls: [] as string[], job: null as unknown, cardHold: false };

vi.mock("@/hooks/useFeature", async (orig) => ({ ...(await orig<object>()), useFeature: (k: string) => k === "quotes" || (k === "card_hold_at_post" && state.cardHold), useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("@/components/TrustLine", () => ({ ApplicantNewTag: () => null, ApplicantTrustLine: () => null }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (fn: string) => { state.calls.push(fn); return { data: state.rpc[fn] ?? null, error: null }; },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.job, error: null }) }) }) }),
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: p } }) }) },
  },
}));

import QuoteRequestPage from "@/pages/quotes/QuoteRequestPage";
import { JobListQuotes } from "@/components/quotes/JobListQuotes";

// Monday Dec 28, noon in Louisiana.
const NOW = new Date("2037-12-28T18:00:00Z");
const inHours = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();
const REQ = { id: "r1", title: "Paint the back fence", category: "painting", date_needed: "2037-12-30", start_time: "09:00:00", parish: null, window_hours: 48, quotes_close_at: inHours(20), status: "open", job_id: null, quote_count: 2, created_at: inHours(-20) };
const QUOTE = { id: "q1", quoter_id: "u2", quoter_name: "Eli Badeaux", quoter_avatar_url: null, price_cents: 9000, note: "Two coats", available_note: "", available_date: null as string | null, available_start_time: null as string | null, photo_paths: [], last_offer_side: "quoter", respond_until: inHours(30), status: "pending", offers: [], created_at: inHours(-5) };
const TWO = [QUOTE, { ...QUOTE, id: "q2", quoter_id: "u3", quoter_name: "Maya Cormier", price_cents: 12000 }];

function show(req: Record<string, unknown> = {}, quotes: unknown[] = TWO, el: React.ReactNode = <QuoteRequestPage />) {
  state.rpc = { get_my_quote_requests: [{ ...REQ, ...req }], get_quotes_for_request: quotes, cancel_quote_request: true };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/quotes/request/r1"]}><Routes><Route path="/quotes/request/:id" element={el} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}
const button = (name: string | RegExp) => screen.queryByRole("button", { name });

beforeEach(() => { state.calls = []; state.job = null; state.cardHold = false; setLang("en"); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); __resetLangForTests(); });

describe("JPO-21: cancelling a request asks first", () => {
  it("names whose quotes close; Keep it sends nothing, Cancel request sends it", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel this request" }));
    const ask = await screen.findByRole("alertdialog", { name: "Cancel this request?" });
    expect(ask.textContent).toContain("Eli's and Maya's quotes will be closed. You can't undo this.");
    expect(state.calls).not.toContain("cancel_quote_request");
    fireEvent.click(within(ask).getByRole("button", { name: "Keep it" }));
    expect(state.calls).not.toContain("cancel_quote_request");
    fireEvent.click(screen.getByRole("button", { name: "Cancel this request" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel request" }));
    await waitFor(() => expect(state.calls).toContain("cancel_quote_request"));
  });

  it("with no quotes it says what is lost instead", async () => {
    show({}, []);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel this request" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("Helprs won't be able to send you a price for it.");
  });
});

describe("JPO-22: the page reads the clock", () => {
  it("time for quotes over, none came in: closed, set your own price first, or ask again", async () => {
    const { container } = show({ quotes_close_at: inHours(-3) }, []);
    expect(await screen.findByText(/No quotes came in\. Set your own price/)).toBeInTheDocument();
    expect(container.textContent).toContain("Quotes are closed · Needed Wed, Dec 30 at 9:00 AM");
    expect(container.textContent).not.toMatch(/Taking quotes|We'll let you know when one arrives|No quotes yet/);
    expect(button("Set your own price")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask again" })).toHaveAttribute("href", "/post-job?price=quotes");
  });

  it("time over with quotes in: they can still be answered", async () => {
    show({ quotes_close_at: inHours(-3) });
    expect(await screen.findByText(/You can still answer the ones below/)).toBeInTheDocument();
    expect(button("Accept $90")).toBeInTheDocument();
  });

  it("still open: unchanged", async () => {
    const { container } = show({}, []);
    expect(await screen.findByText("No quotes yet")).toBeInTheDocument();
    expect(container.textContent).toContain("Taking quotes · Needed");
    expect(screen.queryByRole("link", { name: "Ask again" })).toBeNull();
  });

  it("an agreed quote for a day that has gone by offers no Book and pay", async () => {
    const { container } = show({ status: "agreed", date_needed: "2037-12-26" }, [{ ...QUOTE, status: "accepted" }]);
    expect(await screen.findByText("It's too late to book this day")).toBeInTheDocument();
    expect(container.textContent).toContain("This job was for Sat, Dec 26 at 9:00 AM. Ask again and pick a new day.");
    expect(button("Book and pay")).toBeNull();
    expect(button("Cancel this request")).toBeInTheDocument();
  });

  it("an unpaid job whose start has gone by offers no Pay now; one still ahead does", async () => {
    state.job = { payment_status: "unpaid", status: "open" };
    const past = show({ status: "agreed", job_id: "j1", date_needed: "2037-12-28", start_time: "08:00:00" }, [{ ...QUOTE, status: "accepted" }]);
    expect(await screen.findByText("It's too late to book this day")).toBeInTheDocument();
    expect(button("Pay now")).toBeNull();
    past.unmount();
    // An hour from now: too soon for a new job, but this one exists, so it can still be paid.
    show({ status: "agreed", job_id: "j1", date_needed: "2037-12-28", start_time: "13:00:00" }, [{ ...QUOTE, status: "accepted" }]);
    expect(await screen.findByRole("button", { name: "Pay now" })).toBeInTheDocument();
  });

  it("Review F9: the job's own day decides, not the request's: moved later it can be paid, moved to a day gone it can't", async () => {
    state.job = { payment_status: "unpaid", status: "open", date_needed: "2038-01-02", start_time: "10:00:00" };
    const later = show({ status: "agreed", job_id: "j1", date_needed: "2037-12-26" }, [{ ...QUOTE, status: "accepted" }]);
    expect(await screen.findByRole("button", { name: "Pay now" })).toBeInTheDocument();
    expect(later.container.textContent).toContain("Pay to book it for Sat, Jan 2 at 10:00 AM");
    later.unmount();
    state.job = { payment_status: "unpaid", status: "open", date_needed: "2037-12-27", start_time: null };
    show({ status: "agreed", job_id: "j1", date_needed: "2037-12-30" }, [{ ...QUOTE, status: "accepted" }]);
    expect(await screen.findByText(/This job was for Sun, Dec 27/)).toBeInTheDocument();
    expect(button("Pay now")).toBeNull();
  });

  it("open but the day is under 2 hours away: no own price, and a quote for that day can't be accepted; one for a later day can", async () => {
    show({ date_needed: "2037-12-28", start_time: "13:00:00", quotes_close_at: inHours(-1) }, [QUOTE, { ...TWO[1], available_date: "2037-12-31", available_start_time: "09:00:00" }]);
    expect(await screen.findByText("It's too late to book this day")).toBeInTheDocument();
    expect(button(/own price/)).toBeNull();
    expect(button("Accept $90")).toBeNull();
    // Review F9: they can still say no to it. Two cards: Decline on both, Counter only on the one that can be booked.
    expect(screen.getAllByRole("button", { name: "Decline" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Counter" })).toHaveLength(1);
    expect(screen.getByText(/It's too late to book Mon, Dec 28 at 1:00 PM, so this quote can't be accepted\./)).toBeInTheDocument();
    expect(button("Accept $120")).toBeInTheDocument();
  });

  it("the list on Posts says closed too", async () => {
    const { container } = show({ quotes_close_at: inHours(-3) }, [], <JobListQuotes tab="posted" focus />);
    await screen.findByText("Paint the back fence");
    expect(container.textContent).toContain("Quotes are closed · 2 quotes");
    expect(container.textContent).not.toContain("Taking quotes");
  });
});

describe("JPO-24: the quote page in Spanish", () => {
  const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });

  it("two quotes: every line, the day and the money", async () => {
    await spanish();
    const { container } = show();
    await screen.findByText("Lado a lado");
    const text = container.textContent ?? "";
    for (const words of ["Recibiendo cotizaciones", "quedan 20 horas", "Lado a lado", "Válida hasta", "use la tarjeta de Eli o de Maya de abajo", "Puede hacerlo:", "Le toca responder", "Aceptar $90", "Contraoferta", "Rechazar", "Mejor poner mi propio precio", "Cancelar esta solicitud"]) {
      expect(text, words).toContain(words);
    }
    expect(text).toMatch(/mié, 30 (de )?dic(\.)? a las 9:00 AM/);
    expect(text).not.toMatch(/Taking|Needed|Can do it|Your turn|Accept |Each amount|Set my own|Cancel this| left/);
  });

  it("Book and pay says when the money is held", async () => {
    await spanish();
    const { container } = show({ status: "agreed" }, [{ ...QUOTE, status: "accepted" }]);
    expect(await screen.findByRole("button", { name: "Reservar y pagar" })).toBeInTheDocument();
    expect(container.textContent).toContain("El dinero se retiene hasta que el trabajo esté hecho. Verá su total antes de pagar.");
  });
});

// Owner 2026-12-30 (question 28): a job posted at the poster's own price holds the card until the hire, like other jobs.
// @mutate src/pages/quotes/QuoteRequestPage.tsx |     cardHoldOn ? postPromiseInLang( |     !cardHoldOn ? postPromiseInLang(
// @mutate src/lib/quotes/api.ts |   if (s === "held") return jobStatus === "cancelled" ? "cancelled" : "unknown"; |   if (s === "held") return "paid";
describe("JPO-23: the poster's own price says when the card is charged", () => {
  const openForm = async (day: string) => {
    const page = show({ date_needed: day });
    fireEvent.click(await screen.findByRole("button", { name: "Set my own price instead" }));
    return page;
  };

  it("card held: only charged at the hire, never 'You pay now'; a far day under $300 is a saved card, from $300 bank is offered", async () => {
    state.cardHold = true;
    const { container } = await openForm("2037-12-30");
    expect(container.textContent).toContain("open to everyone. You're only charged when you hire a Helpr. The money is held until you approve the work. Checkout shows your total before you pay.");
    expect(container.textContent).not.toContain("You pay now");
    cleanup();
    const far = await openForm("2038-01-20");
    expect(far.container.textContent).not.toContain("Pay by bank");
    fireEvent.change(screen.getByLabelText("Your price (whole dollars)"), { target: { value: "450" } });
    expect(far.container.textContent).toContain("Pay by bank and it's charged when you post");
  });

  it("card holds off: charged when it posts, as before", async () => {
    const { container } = await openForm("2037-12-30");
    expect(container.textContent).toContain("You pay now and the money is held until the job is done.");
  });

  it("an unpaid one says the same before Pay now; a held one is Posted, never paid; a quote you agreed on still says pay to book", async () => {
    state.cardHold = true;
    state.job = { payment_status: "unpaid", status: "open", date_needed: "2037-12-30", start_time: "09:00:00", budget: 90 };
    const unpaid = show({ status: "closed", job_id: "j1" }, []);
    expect(await screen.findByRole("button", { name: "Pay now" })).toBeInTheDocument();
    expect(unpaid.container.textContent).toContain("Pay to post your job. You're only charged when you hire a Helpr.");
    unpaid.unmount();
    const agreed = show({ status: "agreed", job_id: "j1" }, [{ ...QUOTE, status: "accepted" }]);
    expect(await screen.findByRole("button", { name: "Pay now" })).toBeInTheDocument();
    expect(agreed.container.textContent).toContain("The money is held until the job is done.");
    expect(agreed.container.textContent).not.toContain("only charged when you hire");
    agreed.unmount();
    state.job = { payment_status: "held", status: "open", date_needed: "2037-12-30", start_time: "09:00:00", budget: 90 };
    show({ status: "closed", job_id: "j1" }, []);
    expect(await screen.findByText("Posted")).toBeInTheDocument();
    expect(button("Pay now")).toBeNull();
    expect(screen.queryByText("Posted and paid")).toBeNull();
    cleanup();
    state.job = { payment_status: "held", status: "cancelled", date_needed: "2037-12-30", start_time: "09:00:00", budget: 90 };
    show({ status: "closed", job_id: "j1" }, []);
    expect(await screen.findByText("This job was cancelled.")).toBeInTheDocument();
  });

  it("in Spanish too", async () => {
    state.cardHold = true;
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    const { container } = show();
    fireEvent.click(await screen.findByRole("button", { name: "Mejor poner mi propio precio" }));
    expect(container.textContent).toContain("abierto a todos. Solo se le cobra cuando contrata a un Helpr. El dinero se retiene hasta que usted apruebe el trabajo. Verá su total antes de pagar.");
  });
});

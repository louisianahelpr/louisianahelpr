/**
 * Fix queue 12-03, packet Q4-112: DEC-182 (Declutter small call S6, the recommendation built). The seller's one move
 * of a booked pickup opens their OWN pickup times as chips, with the buyer's 7-day deadline, stays open until the
 * server answers, and a refused time gets the seller's sentence, not the buyer's.
 *
 * @mutate src/components/declutter/DeclutterBookingPanel.tsx |           own={order.side === "seller"} free={isFreeClaim(order)} chatMeet={meetsFromChat(order)} current={order.side === "seller" ? booked ?? null : null} |           own={false} free={isFreeClaim(order)} chatMeet={meetsFromChat(order)} current={null}
 * @mutate src/components/declutter/DeclutterBookingPanel.tsx |       if (order.side === "seller" && (err as { message?: unknown } \| null)?.message === "invalid_slot") { |       if (false) {
 * @mutate src/components/declutter/DeclutterPickupWindows.tsx |         {own && !taskId && q.data?.latestPickupAt ? | {false && q.data?.latestPickupAt ?
 * @mutate src/components/declutter/DeclutterPickupWindows.tsx |         {actions}\n      </div>\n    );\n  } |         {fallback}{actions}\n      </div>\n    );\n  }
 * @mutate src/components/declutter/SellerMoveHelprPickup.tsx | onPick={setPick} own helpr current={current} | onPick={setPick} own current={current}
 * @mutate src/components/declutter/DeclutterPickupWindows.tsx |   return orderWhen(iso); |   return new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
 *
 * Reviewer 12-03: a seller with none of their times open before the deadline (or none set) gets the deadline, "Add
 * pickup times" and the message-the-buyer line, never the free date-and-time box; the deadline reads in Spanish too.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

const st = vi.hoisted(() => ({
  windows: [] as Array<{ weekday: number; starts: string; ends: string }>,
  latest: null as string | null,
  book: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/declutter/handover", () => ({
  fetchOrderPickupWindows: async () => ({ windows: st.windows, latestPickupAt: st.latest }),
  bookPickup: (...a: unknown[]) => st.book(...a),
}));
vi.mock("@/lib/helprTasks/api", () => ({ fetchSamePickupSlot: async () => null, fetchTaskPickupWindows: async () => null, moveHelprPickup: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (m: string) => st.toastError(m), success: vi.fn() }) }));
vi.mock("@/components/declutter/DeclutterBookedTimeLine", () => ({
  BookedTimeLine: ({ label }: { label: string }) => <p>{label}</p>,
  usePorchWindowWords: () => null,
}));
vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ id, label }: { id: string; label: string }) => <input id={id} aria-label={label} data-free-picker="" />,
}));
vi.mock("@/components/declutter/paidOrders", async (orig) => ({
  ...(await orig<typeof import("@/components/declutter/paidOrders")>()),
  invalidate: () => {},
}));

import { BookingPanel } from "@/components/declutter/DeclutterBookingPanel";
import { SellerMoveHelprPickup } from "@/components/declutter/SellerMoveHelprPickup";
import type { PaidOrder } from "@/components/declutter/paidOrders";
import type { MyBooking } from "@/lib/declutter/handover";
import { formatDeadline } from "@/components/declutter/DeclutterPickupWindows";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const DAY = 24 * 60 * 60 * 1000;
const booked = new Date(Date.now() + 2 * DAY).toISOString();
const order: PaidOrder = { orderId: "o1", side: "seller", handover: "pickup_home", status: "paid", lines: [], deliveryTaskId: null };
const booking: MyBooking = { order_id: "o1", slot_start: booked, slot_end: null, porch_mode: null, porch_until: null, buyer_reschedules: 0, seller_reschedules: 0 };

function show(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{ui}</QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  // Every day, 9 AM to 9 PM: the next days always have chips.
  st.windows = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00:00", ends: "21:00:00" }));
  st.latest = new Date(Date.now() + 5 * DAY).toISOString();
  st.book.mockReset();
  st.toastError.mockReset();
});

describe("DEC-182: the seller's move of a booked pickup", () => {
  it("DEC-182: opens the seller's own times as chips with the buyer's deadline, never a free date-and-time box", async () => {
    show(<BookingPanel order={order} booking={booking} />);
    fireEvent.click(await screen.findByRole("button", { name: "Move the pickup" }));
    const picker = await screen.findByTestId("declutter-slot-picker");
    expect(picker.textContent).toMatch(/Your pickup times: .* · before /);
    expect(screen.getByRole("group", { name: "Pickup day" })).toBeTruthy();
    expect(document.querySelector("[data-free-picker]")).toBeNull();
  });

  it("DEC-182: stays open while the server answers, and a refused time gets the seller's sentence", async () => {
    let refuse: (e: unknown) => void = () => {};
    st.book.mockImplementation(() => new Promise((_res, rej) => { refuse = rej; }));
    show(<BookingPanel order={order} booking={booking} />);
    fireEvent.click(await screen.findByRole("button", { name: "Move the pickup" }));
    await screen.findByTestId("declutter-slot-picker");
    const times = screen.getAllByRole("group").find((g) => g.getAttribute("aria-label")?.startsWith("Pickup time on"))!;
    fireEvent.click(times.querySelectorAll("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    await waitFor(() => expect(st.book).toHaveBeenCalledOnce());
    // Still open: the seller does not lose the picker before the answer.
    expect(screen.getByTestId("declutter-slot-picker")).toBeTruthy();
    refuse(Object.assign(new Error("invalid_slot"), { code: "P0001" }));
    await waitFor(() => expect(st.toastError).toHaveBeenCalledOnce());
    expect(st.toastError.mock.calls[0][0]).toMatch(/^Pick a time before the buyer's 7-day pickup deadline \(.+\)\.$/);
    expect(st.toastError.mock.calls[0][0]).not.toMatch(/seller's pickup times/);
    expect(screen.getByTestId("declutter-slot-picker")).toBeTruthy();
  });

  it("DEC-182: with none of their own times open (or none set), no free box: the deadline, Add pickup times, message the buyer", async () => {
    const every = st.windows;
    // No times set at all; and times set, but none open before a deadline a minute away.
    for (const [windows, latest] of [[[], st.latest!], [every, new Date(Date.now() + 60_000).toISOString()]] as const) {
      st.windows = [...windows];
      st.latest = latest;
      const { unmount } = show(<BookingPanel order={order} booking={booking} />);
      fireEvent.click(await screen.findByRole("button", { name: "Move the pickup" }));
      const line = await screen.findByTestId("declutter-no-own-slots");
      expect(line.textContent).toContain(`(${formatDeadline(st.latest!)})`);
      expect(line.textContent).toMatch(/Add pickup times, or message the buyer/);
      expect(screen.getByRole("link", { name: "Add pickup times" }).getAttribute("href")).toBe("/declutter/settings");
      expect(document.querySelector("[data-free-picker]"), "no unchecked free date-and-time box").toBeNull();
      // The move cannot be sent with nothing picked; "Keep the current time" (dbk.cancel, Q5-142) is the way out.
      expect((screen.getByRole("button", { name: "Move" }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByRole("button", { name: "Keep the current time" })).toBeTruthy();
      unmount();
    }
  });

  it("DEC-182 reviewer nit: moving a Helpr's pickup with no own times open says to message the Helpr, not the buyer", async () => {
    st.windows = [];
    show(<SellerMoveHelprPickup taskId="t1" orderId="o1" who="Dana" current={booked} />);
    fireEvent.click(screen.getByRole("button", { name: "Move pickup time" }));
    const line = await screen.findByTestId("declutter-no-own-slots");
    expect(line.textContent).toContain(`(${formatDeadline(st.latest!)})`);
    expect(line.textContent).toMatch(/Add pickup times, or message the Helpr to agree on a new time\./);
    expect(line.textContent).not.toMatch(/buyer to agree/);
    expect(document.querySelector("[data-free-picker]")).toBeNull();
  });

  it("DEC-182: the deadline reads in the member's language", async () => {
    const iso = "2026-12-08T21:00:00.000Z";
    expect(formatDeadline(iso)).toMatch(/^Tue, Dec 8, \d{1,2}:00\s?[AP]M$/);
    try {
      setLang("es");
      await ensureLangLoaded();
      const es = formatDeadline(iso);
      expect(es).not.toMatch(/Tue|Dec/);
      expect(es).toMatch(/mar/i);
      expect(es).toMatch(/dic/i);
    } finally {
      __resetLangForTests();
    }
  });
});

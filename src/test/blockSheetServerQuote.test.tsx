/**
 * JOB-414 (Jobs deep audit 12-03): the block sheet promised "jobs will be cancelled" for work already started, crew
 * spots and offers nobody had accepted, and nothing said afterwards what really happened. The server now says what the
 * block does to each shared job, the sheet shows it, and one line per job follows the block.
 * @mutate src/components/BlockUserDialog.tsx | {others.length > 0 && ( | {false && (
 * @mutate src/components/BlockUserDialog.tsx | {doneLine(s, blockedUserName)} | {null}
 * @mutate src/lib/blockQuote.ts | if (isMissingRpcNamed(error, "block_quote")) return null; | return null;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

const state = vi.hoisted(() => ({ quote: { data: null as unknown, error: null as unknown }, settled: [] as unknown[], tables: [] as string[] }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/userBlocks", () => ({
  blockUser: vi.fn(async () => ({ ok: true, cancelledJobIds: [], settled: state.settled })),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(async (fn: string) => (fn === "block_quote" ? state.quote : { data: null, error: null })),
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    from: (table: string) => { state.tables.push(table); throw new Error("the sheet must not price jobs itself"); },
  },
}));

import { toast } from "sonner";
import { BlockUserDialog } from "@/components/BlockUserDialog";

const REVIEW = { job_id: "a", title: "Fence repair", action: "admin_review", poster: true, strike: false };
const open = () => render(<BlockUserDialog open onClose={vi.fn()} blockedUserId="h" blockedUserName="Marie" />);

beforeEach(() => {
  state.quote = { data: { settled: [] }, error: null };
  state.settled = [];
  state.tables = [];
  vi.mocked(toast).mockClear();
});

describe("the block sheet says what the server will do (JOB-414)", () => {
  it("started work is not promised as cancelled", async () => {
    state.quote = { data: { settled: [REVIEW] }, error: null };
    open();
    expect(await screen.findByText("“Fence repair” won't be cancelled because work has started. Our team will sort out the payment.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/will be cancelled/);
  });

  it("an offer closes, and a crew spot is a spot: neither is a cancelled job", async () => {
    state.quote = { data: { settled: [
      { job_id: "b", title: "Move a couch", action: "offer_closed", poster: true, strike: false },
      { job_id: "c", title: "Clear a yard", crew: true, action: "member_left", poster: true, strike: true, block_fee: 50 },
    ] }, error: null };
    open();
    expect(await screen.findByText("Your offer for “Move a couch” closes and the job opens to everyone again.")).toBeTruthy();
    expect(screen.getByText("Marie comes off the crew for “Clear a yard”. About $50 of that spot's share is for their time. It counts as a strike against you.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/will be cancelled/);
  });

  it("a Helpr's own block before the start gives the booking up: the job reopens, no fee (JOB-415)", async () => {
    state.quote = { data: { settled: [{ job_id: "e", title: "Wash a truck", action: "reopened", poster: false, strike: true, cancellation_fee: 0, fee_percent: 0 }] }, error: null };
    open();
    expect(await screen.findByText("You come off “Wash a truck” and it opens to everyone again. It counts as a strike against you.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/will be cancelled|\$/);
  });

  it("a cancelled job still shows with its amount", async () => {
    state.quote = { data: { settled: [{ job_id: "d", title: "Paint a room", action: "cancelled", poster: true, strike: true, cancellation_fee: 40, fee_percent: 50 }] }, error: null };
    open();
    expect((await screen.findAllByText(/Paint a room/)).length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain("$40");
  });

  it("a failed quote says it does not know, never zero", async () => {
    state.quote = { data: null, error: { code: "57014", message: "statement timeout" } };
    open();
    expect(await screen.findByText(/couldn.t check whether you share a job/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("after the block, one line per job says what happened", async () => {
    state.quote = { data: { settled: [REVIEW] }, error: null };
    state.settled = [REVIEW, { job_id: "d", title: "Paint a room", action: "cancelled", poster: true }];
    open();
    await screen.findByText(/Fence repair/);
    fireEvent.click(screen.getByRole("button", { name: "Block" }));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    const [title, opts] = vi.mocked(toast).mock.calls[0];
    expect(title).toBe("You blocked Marie");
    const { container } = render((opts as { description: ReactElement }).description);
    expect([...container.querySelectorAll("span")].map((e) => e.textContent)).toEqual([
      "“Fence repair” wasn't cancelled because work had started. Our team will sort out the payment.",
      "“Paint a room” was cancelled.",
    ]);
  });
});

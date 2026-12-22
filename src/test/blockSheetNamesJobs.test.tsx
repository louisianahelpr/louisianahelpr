/**
 * Q2675 + Q2676 (audit 1102e rows 8 and 9): the block sheet counted "2 active jobs between you will be cancelled" and
 * never named them, and told everyone "They won't be able to apply to your jobs", the poster's seat only (a Helpr
 * blocking a poster read words about their own jobs). Now the jobs are named and the line covers both seats.
 * The strike words follow the server (migration 20261102131745, lead 11-02): a poster's block is a strike only inside
 * 24 hours; a hired Helpr's block is their strike only inside 24 hours, the same as cancelling, and costs the poster
 * nothing.
 * @mutate src/lib/i18n/enMessages.ts | and it isn’t a strike. | and a cancellation strike is still recorded.
 * @mutate src/components/BlockUserDialog.tsx |       setIsHelprOnAny(rows.some((r) => r.helper_id === user.id)); |       setIsHelprOnAny(false);
 *
 * @mutate src/components/BlockUserDialog.tsx | {hasJobs && jobs.length > 0 && ( | {false && (
 * @mutate src/lib/i18n/enMessages.ts | They can't apply to your jobs, offer you a job, or message you. | They won't be able to apply to your jobs or message you.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const rows: Array<Record<string, unknown>> = [];
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/userBlocks", () => ({ blockUser: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // This database has no block_quote (JOB-414), so the sheet uses its own read, which these tests are about.
    rpc: vi.fn(() => Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function public.block_quote(p_blocked) in the schema cache" } })),
    auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: { id: "poster-1" } } })) },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        or: vi.fn(() => ({
          // Awaitable as is (all rows) AND narrowable by .is(col, null), so
          // dropping the server's helper_completed_at filter is visible.
          in: vi.fn(() => ({
            then: (res: (v: unknown) => unknown) => res({ data: rows, error: null }),
            is: vi.fn((col: string, val: null) =>
              Promise.resolve({ data: rows.filter((r) => (r[col] ?? null) === val), error: null }),
            ),
          })),
        })),
      })),
    })),
  },
}));

import { BlockUserDialog } from "@/components/BlockUserDialog";

// "Now" is pinned to 2026-09-27 12:00Z (07:00 Chicago). A job dated 09-26
// started yesterday: the 50% top tier for a committed Helpr.
// Job days are derived from NOW, never typed (jobDayFixtureTimezone).
const NOW = new Date("2026-09-27T12:00:00Z");
function job(overrides: Record<string, unknown>) {
  return {
    id: "job-1",
    budget: 100,
    date_needed: jobLocalDateISO(-1, NOW),
    start_time: null,
    customer_id: "poster-1",
    helper_id: "helper-1",
    helper_confirmed_at: null,
    ...overrides,
  };
}
function open() {
  render(<BlockUserDialog open onClose={vi.fn()} blockedUserId="helper-1" blockedUserName="Marie" />);
}
const liText = async (re: RegExp) =>
  // F260i: the summary line is a <p> above the bullets; the details stay <li>.
  (await screen.findByText((_, el) => (el?.tagName === "LI" || el?.tagName === "P") && re.test(el.textContent ?? ""))).textContent ?? "";

beforeEach(() => {
  rows.length = 0;
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

describe("the block sheet names the jobs and speaks to both seats (Q2675, Q2676)", () => {
  it("names every job that will be cancelled", async () => {
    rows.push(job({ id: "a", title: "Rake the front yard" }), job({ id: "b", title: "Haul off a couch", helper_confirmed_at: "2026-09-20T12:00:00Z" }));
    open();
    const text = await liText(/also cancels/);
    // F428 + F260i: the count in the summary line, the titles as a nested list (the late one first, marked).
    expect(text).toMatch(/^Blocking Marie also cancels 2 jobs\./);
    const titles = within(screen.getByRole("list", { name: "Jobs that will be cancelled" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(titles).toEqual(["\u201cHaul off a couch\u201d (starts within 24 hours)", "\u201cRake the front yard\u201d"]);
  });

  it("the poster's strike words follow the 24-hour rule (Q2675)", async () => {
    // Committed, 3 days out: no fee, no strike.
    rows.push(job({ title: "Mow", date_needed: jobLocalDateISO(3, NOW), start_time: "12:00:00", helper_confirmed_at: "2026-09-20T12:00:00Z" }));
    open();
    expect(await liText(/a strike/)).toBe("Blocking Marie also cancels 1 job. Nothing is kept for the Helpr\u2019s time and it isn\u2019t a strike.");
    expect(screen.queryByText(/strike is still recorded/)).toBeNull();
  });

  it("inside 24 hours the poster reads the amount and the strike", async () => {
    rows.push(job({ title: "Mow", helper_confirmed_at: "2026-09-20T12:00:00Z" }));
    open();
    // F428 + F260i: the summary carries the amount and the strike; the detail names the job. "The Helpr's time".
    expect(await liText(/You will pay/)).toMatch(/You will pay about \$\d[\d.,]* for the Helpr.s time and it counts as a strike against you\.$/);
    expect(await liText(/the rest back/)).toBe("That covers \u201cMow\u201d, which starts within 24 hours. You get most of the rest back.");
    expect(screen.queryByText(/your Helpr/)).toBeNull();
  });

  it("the hired Helpr reads their own rule, never the poster's (Q2676)", async () => {
    rows.push(job({ customer_id: "helper-1", helper_id: "poster-1", title: "Mow", helper_confirmed_at: "2026-09-20T12:00:00Z" }));
    open();
    // JOB-415: their block takes them off the job; it goes back to the poster, nothing is cancelled.
    expect(await liText(/hired for/)).toBe("Blocking Marie also takes you off 1 job you were hired for. A job you were hired for that starts within 24 hours counts as a strike, the same as cancelling.");
    expect(screen.queryByText(/Helpr.s time/)).toBeNull();
  });

  it("the who-can-reach-you line is true from either seat", async () => {
    rows.push(job({ customer_id: "helper-1", helper_id: "poster-1", title: "Mow" }));
    open();
    const line = await liText(/message you/);
    expect(line).toBe("They can't apply to your jobs, offer you a job, or message you.");
  });
});

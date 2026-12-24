/**
 * JOB-503: taking an accepted Helpr off a crew in the last 24 hours is a late cancel. The poster sees the amount
 * before they confirm, the amount they saw goes back with the removal, and both notices read in Spanish.
 * The money rule on a real database (applied 3x, and red without it): src/test/pglite/removeCrewMemberLateCancel.pglite.mjs.
 *
 * @mutate src/components/CrewRemoveDialog.tsx |       primaryDisabled={!known} |       primaryDisabled={false}
 * @mutate src/components/CrewRemoveDialog.tsx | onConfirm(quote ? quote.feeCents : null) | onConfirm(null)
 * @mutate src/lib/crewLifecycle.ts | { _expected_fee_cents: expectedFeeCents } | {}
 * @mutate supabase/functions/_shared/noticeEs.ts | ["No spots left on your job", | ["No spots left on this job",
 * @mutate src/components/GroupJobHelpers.tsx | Math.max(0, slotTotal - filledSlots - closedSpots) | Math.max(0, slotTotal - filledSlots)
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { CrewRemoveDialog } from "@/components/CrewRemoveDialog";
import { posterRemoveCrewMember } from "@/lib/crewLifecycle";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const open = (onConfirm = vi.fn()) => {
  render(<CrewRemoveDialog jobId="j1" slotId="s1" name="Dana R." accepted onClose={() => {}} onConfirm={onConfirm} />);
  return onConfirm;
};
const answer = (fee_cents: number, strike: boolean) => ({ data: { fee_cents, strike }, error: null });

describe("JOB-503: a late crew removal shows its cost first", () => {
  beforeEach(() => mocks.rpc.mockReset());
  afterEach(() => __resetLangForTests());

  it("shows the server's amount and sends that same amount back", async () => {
    mocks.rpc.mockResolvedValue(answer(1250, true));
    const onConfirm = open();
    fireEvent.click(await screen.findByRole("button", { name: "Remove and pay $12.50" }));
    expect(document.querySelector("[data-crew-remove-fee]")?.textContent).toMatch(/\$12\.50 of their share is theirs.*late cancel on your account/);
    expect(onConfirm).toHaveBeenCalledWith(1250);
  });

  it("a free removal says so", async () => {
    mocks.rpc.mockResolvedValue(answer(0, false));
    const onConfirm = open();
    await screen.findByText(/It costs you nothing/);
    fireEvent.click(screen.getByRole("button", { name: "Remove Helpr" }));
    expect(onConfirm).toHaveBeenCalledWith(0);
  });

  it("an amount we could not read never lets them remove", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "boom", code: "XX000" } });
    const onConfirm = open();
    await screen.findByRole("alert");
    const go = screen.getByRole("button", { name: "Remove Helpr" });
    expect(go).toBeDisabled();
    mocks.rpc.mockResolvedValue(answer(0, false));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(go).toBeEnabled());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("reads in Spanish", async () => {
    act(() => setLang("es"));
    await ensureLangLoaded();
    mocks.rpc.mockResolvedValue(answer(1250, true));
    open();
    await waitFor(() => expect(document.querySelector("[data-crew-remove-fee]")).not.toBeNull());
    expect(document.body.textContent).not.toMatch(/Remove|Keep them|The job starts soon|late cancel/);
  });

  it("the removal carries the amount that was on screen", async () => {
    mocks.rpc.mockResolvedValue({ data: { removed: true, slot_id: "s1" }, error: null });
    await posterRemoveCrewMember("j1", "s1", 1250);
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_poster_remove_crew_member", { _job_id: "j1", _slot_id: "s1", _expected_fee_cents: 1250 });
  });

  it("a spot closed by a late removal is not counted as open", () => {
    expect(readFileSync("src/components/GroupJobHelpers.tsx", "utf8")).toContain("Math.max(0, slotTotal - filledSlots - closedSpots)");
  });

  it("every notice the removal sends reads in Spanish", () => {
    const sent = [
      "Crew spot closed",
      "You took a crew member off \"Move a couch\" close to the start. $12.50 of that spot's $50.00 share is for their time, and the spot stays closed. The rest of that share comes back to you when the job is done.",
      "You're no longer on this group job",
      "Ana B. is still putting the crew together for \"Move a couch\" and took you off it close to the start, so you still get paid part of your share for your time. We send it when the job is settled.",
      "Ana B. is still putting the crew together for \"Move a couch\" and took you off it. You haven't been charged and nothing is owed.",
      "Cancellation warning (1 of 2)",
      "A Helpr who had committed to your job was taken off it. This is a warning; a second one is a final warning.",
      "Final warning",
      "That is your second cancellation after a Helpr committed. One more and your account is restricted for 7 days while an admin reviews it.",
      "Account restricted for 7 days",
      "Third cancellation after a Helpr committed. Your account is restricted for 7 days and an admin is reviewing it. If you think this is wrong, email admin@louisianahelpr.com.",
      "No spots left on your job",
      "Every spot on \"Move a couch\" is closed, so nobody can take it now. Cancel the job to get the rest of your money back.",
    ];
    expect(sent.length).toBeGreaterThan(10);
    for (const text of sent) {
      const es = noticeInSpanish(text);
      expect(es, text).toBeTruthy();
      expect(es).not.toBe(text);
      for (const money of text.match(/\$[\d.]+\d/g) ?? []) expect(es).toContain(money);
    }
  });
});

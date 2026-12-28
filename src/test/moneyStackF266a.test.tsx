/**
 * F266a (owner 11-11 ~2:10 PM): the Money page shows ONE stack for the Helpr: "On its way / Waiting for approval /
 * Held in a dispute". "On its way" is the approved pay not sent yet (comingToYou, unchanged); the other two come from
 * earningsTabHelpers.moneyStack over the same earnings read, priced as the Helpr's take-home. Home's strip keeps
 * "Coming to you" alone (the hook half: homeMoneyGating.test.tsx). Definitions: DECISIONS-FOR-OWNER-1111.md "## Builder 3".
 *
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts |   j.payment_status === "escrow" && (j.status === "disputed" \|\| (j.has_active_dispute === true && !j.dispute_resolved_at)); |   j.payment_status === "escrow" && j.status === "disputed";
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts |   !isHeldInDispute(j) &&\n | \n
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts |   !j.poster_completed_at &&\n | \n
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts |   (j.status === "revision_requested" ? fixIsSent(j) : | (j.status === "revision_requested" ? true :
 * @mutate src/components/profile/earningsTab/earningsTabHelpers.ts |   && (j.status === "revision_requested" ? !fixIsSent(j) : | && (j.status === "revision_requested" ? false :
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |       {stack && stack.disputeCents > 0 && ( |       {false && (
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |   const comingLabel = placement === "money" && !waitsOnHandover ? t("mt.headingToBank") : t("mt.comingToYou"); |   const comingLabel = t("mt.comingToYou");
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { isHeldInDispute, isHeldInProgress, isWaitingForApproval, moneyStack } from "@/components/profile/earningsTab/earningsTabHelpers";
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
import { HomeMoneyTiles } from "@/pages/home/homeDashboard/HomeMoneyTiles";

// A $100 job at a 10% fee (no flat stamp): take-home $90.00.
const job = (over: Record<string, unknown> = {}) => ({
  id: "j", status: "in_progress", payment_status: "escrow", budget: 100, helper_fee_percent: 10,
  helper_fee_flat_cents: null, helper_completed_at: "2026-11-10T18:00:00Z", poster_completed_at: null,
  has_active_dispute: false, dispute_resolved_at: null, is_group_job: false, ...over,
});

describe("F266a: what each row of the stack counts", () => {
  it("waiting for approval: held, marked done by the Helpr, not approved by the poster, no dispute", () => {
    expect(isWaitingForApproval(job())).toBe(true);
    expect(isWaitingForApproval(job({ status: "pending_approval" }))).toBe(true);
    expect(isWaitingForApproval(job({ helper_completed_at: null }))).toBe(false); // not done yet
    expect(isWaitingForApproval(job({ poster_completed_at: "2026-11-11T00:00:00Z" }))).toBe(false); // approved
    expect(isWaitingForApproval(job({ payment_status: "payout_pending", status: "completed" }))).toBe(false); // On its way
    expect(isWaitingForApproval(job({ status: "revision_requested" }))).toBe(false); // back with the Helpr
    expect(isWaitingForApproval(job({ has_active_dispute: true }))).toBe(false); // in a dispute instead
  });

  it("held in a dispute: held and disputed, until the dispute is resolved", () => {
    expect(isHeldInDispute(job({ status: "disputed" }))).toBe(true);
    expect(isHeldInDispute(job({ has_active_dispute: true }))).toBe(true);
    expect(isHeldInDispute(job({ has_active_dispute: true, dispute_resolved_at: "2026-11-11T00:00:00Z" }))).toBe(false);
    expect(isHeldInDispute(job({ status: "disputed", payment_status: "refunded" }))).toBe(false); // money gone back
  });

  it("each row is the Helpr's take-home, in cents", () => {
    const s = moneyStack([job(), job({ budget: 50 }), job({ status: "disputed", budget: 200 }), job({ helper_completed_at: null })] as never, 10);
    expect(s).toEqual({ waitingCents: 9000 + 4500, disputeCents: 18000, inProgressCents: 9000 });
  });
});

// FTU-1736 (audit 12-16): mid-job, Money read "$0.00 · Nothing on its way yet" while the card said the $35 was held.
// @mutate src/components/profile/earningsTab/earningsTabHelpers.ts | : !j.helper_completed_at && AWAITING | : AWAITING
describe("FTU-1736: pay held for a job in progress", () => {
  it("counts a booked or working job before Mark done, never one marked done, disputed, approved or refunded", () => {
    expect(isHeldInProgress(job({ helper_completed_at: null }))).toBe(true);
    expect(isHeldInProgress(job({ helper_completed_at: null, status: "accepted" }))).toBe(true);
    expect(isHeldInProgress(job())).toBe(false); // marked done: Waiting for approval
    expect(isHeldInProgress(job({ helper_completed_at: null, status: "disputed" }))).toBe(false);
    expect(isHeldInProgress(job({ helper_completed_at: null, payment_status: "refunded" }))).toBe(false);
    expect(isHeldInProgress(job({ helper_completed_at: null, status: "completed", payment_status: "payout_pending" }))).toBe(false);
  });

  it("MOQ-02: a change the poster asked for keeps the pay on the page: in progress, then waiting once the fix is sent", () => {
    const asked = { status: "revision_requested", revision_requested_at: "2026-11-10T20:00:00Z", revision_completed_at: null };
    expect(moneyStack([job(asked)] as never, 10)).toEqual({ waitingCents: 0, disputeCents: 0, inProgressCents: 9000 });
    expect(moneyStack([job({ ...asked, revision_completed_at: "2026-11-11T09:00:00Z" })] as never, 10)).toEqual({ waitingCents: 9000, disputeCents: 0, inProgressCents: 0 });
    // Asked again after the first fix: back with the Helpr.
    expect(isHeldInProgress(job({ ...asked, revision_requested_at: "2026-11-12T00:00:00Z", revision_completed_at: "2026-11-11T09:00:00Z" }))).toBe(true);
    expect(isHeldInProgress(job({ ...asked, payment_status: "refunded" }))).toBe(false);
  });

  it("MOQ-02: every held job a Helpr is on sits in exactly one line", () => {
    let n = 0;
    for (const status of ["accepted", "in_progress", "pending_approval", "revision_requested", "disputed"])
      for (const helper_completed_at of [null, "2026-11-10T18:00:00Z"])
        for (const revision_completed_at of [null, "2026-11-11T18:00:00Z"])
          for (const has_active_dispute of [false, true]) {
            const j = job({ status, helper_completed_at, revision_completed_at, revision_requested_at: "2026-11-10T20:00:00Z", has_active_dispute });
            expect([isWaitingForApproval(j), isHeldInProgress(j), isHeldInDispute(j)].filter(Boolean), JSON.stringify(j)).toHaveLength(1);
            n++;
          }
    expect(n).toBeGreaterThan(30);
  });

  it("You > Money draws it as its own row, so the tile never reads only $0.00 mid-job", () => {
    render(<MemoryRouter><HomeMoneyTiles money={{ coming: null, held: null, stack: { waitingCents: 0, disputeCents: 0, inProgressCents: 3500 } } as never} placement="money" /></MemoryRouter>);
    const tile = screen.getByRole("button", { name: /^Heading to your bank/ });
    expect(tile.querySelector('[data-money-stack="in-progress"]')?.textContent).toBe("Held for jobs in progress$35.00");
    cleanup();
  });
});

describe("F266a: You > Money draws one stack; Home does not", () => {
  const COMING = { cents: 12500, at: null, overdue: false, severalDates: false, hasPayoutAccount: true };
  const draw = (money: Record<string, unknown>, placement: "money" | "main") =>
    render(<MemoryRouter><HomeMoneyTiles money={money as never} placement={placement} /></MemoryRouter>);

  it("On its way, then Waiting for approval and Held in a dispute, in one tile", () => {
    draw({ coming: COMING, held: null, stack: { waitingCents: 13500, disputeCents: 18000 } }, "money");
    const tile = screen.getByRole("button", { name: /^Heading to your bank/ });
    expect(tile.textContent).toContain("$125.00");
    expect(tile.querySelector('[data-money-stack="waiting"]')?.textContent).toBe("Waiting for approval$135.00");
    expect(tile.querySelector('[data-money-stack="dispute"]')?.textContent).toBe("Held in a dispute$180.00");
  });

  it("a row with no money is not drawn; nothing approved yet still shows the stack", () => {
    draw({ coming: null, held: null, stack: { waitingCents: 9000, disputeCents: 0 } }, "money");
    const tile = screen.getByRole("button", { name: /^Heading to your bank/ });
    expect(tile.textContent).toContain("$0.00");
    expect(tile.querySelector('[data-money-stack="waiting"]')).not.toBeNull();
    expect(tile.querySelector('[data-money-stack="dispute"]')).toBeNull();
  });

  it("Home's strip keeps Coming to you alone", () => {
    draw({ coming: COMING, held: null, stack: { waitingCents: 13500, disputeCents: 18000 } }, "main");
    expect(screen.getByRole("button", { name: /^Coming to you/ }).querySelector("[data-money-stack]")).toBeNull();
    cleanup();
  });
});

/**
 * Profile audit 12-27, money pages. The database half is src/test/pglite/giftsAndCharges1227.pglite.mjs.
 *   PRO-07  a receipt says "Paid on" only for the day the card was charged.
 *   PRO-08  a gift nobody has paid for is not a gift: hidden from the person it is for, and from the sender who backed out.
 *   PRO-09  one card pays for one job or order: several cards are never added up into one spendable figure.
 *
 * @mutate src/components/profile/earningsTab/SpentSection.tsx | r.job.card_charged_at ? new Date(r.job.card_charged_at).getTime() : completedAtMs(r.job); | completedAtMs(r.job);
 * @mutate src/components/profile/earningsTab/SpentSection.tsx |   if (r.job.status === "cancelled") return r.job.cancelled_at ? "cancelledOn" : "postedOn"; |
 * @mutate src/lib/receiptDocument.ts | label(asciiForPdf(input.dayLabel ?? "Paid on"), MARGIN, y); | label("Paid on", MARGIN, y);
 * @mutate src/pages/profile/giftCards/unpaidCheckout.ts |   return row.payment_status === "pending"; |   return false;
 * @mutate src/pages/profile/GiftCard.tsx | (justPaid \|\| !isAwaitingPayment(c)) | true
 * @mutate src/pages/profile/giftCards/ReceivedGiftHero.tsx | navigate(`/post-job?gift_card=${picked.id}`) | navigate(`/post-job?gift_card=${cards[0].id}`)
 * @mutate supabase/migrations/20261228095619_unpaid_gifts_stay_hidden.sql |     payment_status IS DISTINCT FROM 'pending'\n    AND |     true AND
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => ({ ...(await vi.importActual<typeof import("react-router-dom")>("react-router-dom")), useNavigate: () => navigateMock }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_: string, fn: () => void) => fn, gatedProps: () => ({}) }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}), rpc: async () => ({ data: null, error: null }) } }));

import { rowDay, rowMs } from "@/components/profile/earningsTab/SpentSection";
import type { SpentJobRow } from "@/components/profile/earningsTab/usePosterSpendData";
import type { SpentRow } from "@/lib/posterSpend";
import { ReceivedGiftHero } from "@/pages/profile/giftCards/ReceivedGiftHero";
import { isAwaitingPayment } from "@/pages/profile/giftCards/unpaidCheckout";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";
import { blankComments } from "./helpers/blankNonCode";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const spent = (job: Partial<SpentJobRow> | null, tip: { created_at: string } | null = null) => ({ job, tip }) as unknown as SpentRow<SpentJobRow>;
const gift = (over: Partial<GiftCardRow>): GiftCardRow => ({
  id: "g1", donor_id: "d", recipient_id: "me", recipient_email: null, amount: 25, status: "sent", payment_status: "paid",
  message: null, category: null, parish: null, claim_token: null, job_id: null, expires_at: null, created_at: "", redeemed_at: null, ...over,
});

beforeEach(() => navigateMock.mockReset());

describe("PRO-07: the day on a receipt", () => {
  const paid = "2026-10-27T15:00:00Z", done = "2026-11-13T18:00:00Z";
  it("is the day the card was charged, not the day the job was finished", () => {
    const row = spent({ status: "completed", card_charged_at: paid, poster_completed_at: done, created_at: "2026-10-20T00:00:00Z" });
    expect(new Date(rowMs(row)).toISOString()).toBe(new Date(paid).toISOString());
    expect(rowDay(row)).toBe("paidOn");
  });
  it("an older job, with no charge day stored, says which day it shows", () => {
    expect(rowDay(spent({ status: "completed", poster_completed_at: done }))).toBe("finishedOn");
    expect(rowDay(spent({ status: "completed", helper_completed_at: done }))).toBe("finishedOn");
    expect(rowDay(spent({ status: "cancelled", cancelled_at: done }))).toBe("cancelledOn");
    expect(rowDay(spent({ status: "in_progress", created_at: paid }))).toBe("postedOn");
    expect(rowDay(spent(null, { created_at: paid }))).toBe("paidOn");
  });
  it("the page and the saved receipt print the same words", () => {
    expect(src("src/pages/profile/Receipts.tsx").match(/t\(`mny\.rc\.\$\{r\.day \?\? "paidOn"\}`\)/g)).toHaveLength(2);
    expect(src("src/lib/receiptDocument.ts")).toContain('label(asciiForPdf(input.dayLabel ?? "Paid on"), MARGIN, y);');
  });
});

/** A gift card's own word for "not paid yet" (gift_cards.payment_status), not a job's. */
const GIFT_UNPAID = "pending";

describe("PRO-08: a gift nobody has paid for", () => {
  it("is not in the sender's list unless they just came back from paying", () => {
    expect(isAwaitingPayment(gift({ payment_status: GIFT_UNPAID }))).toBe(true);
    expect(isAwaitingPayment(gift({}))).toBe(false);
    expect(src("src/pages/profile/GiftCard.tsx")).toContain('c.payment_status !== "abandoned" && (justPaid || !isAwaitingPayment(c))');
  });
  it("the database keeps it from the person it is for", () => {
    expect(readFileSync("supabase/migrations/20261228095619_unpaid_gifts_stay_hidden.sql", "utf8")).toContain("payment_status IS DISTINCT FROM 'pending'\n    AND payment_status IS DISTINCT FROM 'abandoned'");
  });
});

describe("PRO-09: two gift cards", () => {
  it("are never added up; the member picks the one to use, the biggest to start with", () => {
    render(<MemoryRouter><ReceivedGiftHero cards={[gift({}), gift({ id: "g2", amount: 40 })]} /></MemoryRouter>);
    expect(screen.getByText("You have 2 gift cards to spend on Louisiana Helpr")).toBeTruthy();
    expect(document.body.textContent).not.toContain("$65");
    expect(screen.getByText(/You can use one card per job or order/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hire help with it" }));
    expect(navigateMock).toHaveBeenLastCalledWith("/post-job?gift_card=g2");
    fireEvent.click(screen.getByRole("button", { name: "$25" }));
    fireEvent.click(screen.getByRole("button", { name: "Hire help with it" }));
    expect(navigateMock).toHaveBeenLastCalledWith("/post-job?gift_card=g1");
  });
});

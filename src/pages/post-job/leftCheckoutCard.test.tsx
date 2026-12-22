/**
 * FTU-1707: back from the payment page, the first Post a job screen names the job, says whether money moved, and goes
 * straight to Review (box ticked); a paid or bank-pending job is never offered to pay again.
 *
 * @mutate src/pages/post-job/EntryChoice.tsx | if (draftCheckout === "bank") return navigate("/posts"); |
 * @mutate src/pages/post-job/useDraftCheckoutState.ts | if (jobAwaitsBankPayment(row)) return "bank"; |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { readFileSync } from "node:fs";
import type { ComponentProps } from "react";

const h = vi.hoisted(() => ({ checkout: {} as Record<string, unknown> }));
vi.mock("@/hooks/useSpendableGiftCards", () => ({ useSpendableGiftCards: () => ({ userId: "u1", ids: [], settled: true }) }));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ useRecentPostedJobs: () => [], usePostedBefore: () => false }));
vi.mock("./useDraftCheckoutState", async (real) => ({ ...(await real<object>()), useDraftCheckout: () => ({ settled: true, ...h.checkout }) }));
vi.mock("./OfferToSavedHelpr", () => ({
  useSavedHelpersLite: () => ({ data: [], fetchStatus: "idle", status: "success" }),
  OfferToSavedHelpr: () => null,
}));
vi.mock("@/components/postjob/AiJobBuilder", () => ({ AiJobBuilder: () => null }));
vi.mock("@/components/SuggestCategory", () => ({ SuggestCategory: () => null }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

import { EntryChoice } from "./EntryChoice";
import { classifyDraftCheckout } from "./useDraftCheckoutState";

type Form = ComponentProps<typeof EntryChoice>["form"];
const openUnpaidPost = vi.fn();
const loadDraftAndContinue = vi.fn(() => true);
const Where = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>;
function mount(over: Record<string, unknown>, checkout: Record<string, unknown>) {
  h.checkout = checkout;
  const form = {
    hasDraft: true, draftLoaded: true, isGuest: false, openJobCount: 0, checkoutCancelled: false,
    draft: { title: "Rake leaves", budget: "45" }, openUnpaidPost, loadDraftAndContinue,
    setFormPage: vi.fn(), setStep: vi.fn(), setCategory: vi.fn(), discardDraft: vi.fn(), ...over,
  } as unknown as Form;
  render(<MemoryRouter initialEntries={["/post-job"]}><EntryChoice form={form} /><Where /></MemoryRouter>);
}
beforeEach(() => { cleanup(); vi.clearAllMocks(); });

describe("the card for a post whose payment page was left", () => {
  it("not paid: names it, says so, and goes back to paying", () => {
    mount({ checkoutCancelled: true }, { state: "open", job: { id: "j1", title: "Rake leaves", posted: false } });
    screen.getByText("You weren't charged. Tap to review it and pay.");
    fireEvent.click(screen.getByText("“Rake leaves” isn't posted yet"));
    expect(openUnpaidPost).toHaveBeenCalledWith("j1");
    expect(loadDraftAndContinue).not.toHaveBeenCalled();
  });

  it("not known to be closed: never claims nothing was charged", () => {
    mount({}, { state: "open", job: { id: "j1", title: "Rake leaves", posted: false } });
    screen.getByText("We haven't received a payment for it. Tap to review it and pay.");
    expect(screen.queryByText(/weren't charged/)).toBeNull();
  });

  it("paid: says it is posted, opens it in Posts, and has no draft to pay for", () => {
    mount({}, { state: "paid", job: { id: "j1", title: "Rake leaves", posted: true } });
    expect(screen.queryByTestId("discard-draft")).toBeNull();
    fireEvent.click(screen.getByText("“Rake leaves” is posted"));
    expect(screen.getByTestId("where").textContent).toBe("/posts?job=j1");
    expect(openUnpaidPost).not.toHaveBeenCalled();
  });

  it("a bank payment on its way opens Posts and is not payable again", () => {
    expect(classifyDraftCheckout({ payment_status: "unpaid", stripe_session_id: "cs", stripe_payment_intent_id: "pi", status: "open" })).toBe("bank");
    mount({}, { state: "bank", job: { id: "j1", title: "Rake leaves", posted: false } });
    fireEvent.click(screen.getByText("“Rake leaves” is almost posted"));
    expect(screen.getByTestId("where").textContent).toBe("/posts");
    expect(openUnpaidPost).not.toHaveBeenCalled();
  });

  it("finishing opens Review ticked, after closing the old payment page", () => {
    const src = readFileSync("src/pages/post-job/usePostJobForm.ts", "utf8");
    const body = src.slice(src.indexOf("const openUnpaidPost = useCallback"), src.indexOf("[navigate, loadDraftAndContinue]"));
    expect(body.indexOf("expireCancelledCheckout(left)")).toBeGreaterThan(-1);
    expect(body.indexOf("expireCancelledCheckout(left)")).toBeLessThan(body.indexOf('setStep("checkout")'));
    expect(body).toMatch(/setConfirmed\(true\);\s*setStep\("checkout"\);/);
    expect(body).toContain("/payment-success?job_id=");
  });
});

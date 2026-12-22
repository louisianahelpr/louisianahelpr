/**
 * Payout setup after the hire (owner decision 2026-10-25, switch
 * payout_after_hire): the screens. Each "shows" case has a twin that must NOT
 * show, so a notice that always renders (or never does) fails.
 *
 *   - "You're hired. Set up payouts to get paid." opens Stripe's one-step setup
 *     (stripe-connect onboard) from "Finish payout setup"; while setup is not
 *     offered it says the pay is held and starts nothing.
 *   - The job card's "Finish payout setup to get paid" shows only on a hired
 *     job whose payment is held, with the switch on and payouts not ready.
 *   - The prompt is offered after an accept only when all of that holds, and
 *     never to a fixture test seat.
 *
 * @mutate src/components/payouts/PayoutSetupJobNotice.tsx |   if (!on \|\| !profile \|\| payoutAccountReady(profile)) return null; |   if (!profile) return null;
 * @mutate src/pages/jobs/appliedJobCard/HelperMoneyNotices.tsx | && payoutAfterHire && hired && PAY_HELD.has(job.payment_status ?? "") | && payoutAfterHire && PAY_HELD.has(job.payment_status ?? "")
 * @mutate src/pages/jobs/appliedJobCard/HelperMoneyNotices.tsx |   const setupOwed = only !== "problem" && payoutAfterHire |   const setupOwed = payoutAfterHire
 * @mutate src/components/payouts/useHiredPayoutPrompt.ts | && !payoutAccountReady(profile) && !seedSeat; | && !payoutAccountReady(profile);
 * @mutate src/components/payouts/useHiredPayoutPrompt.ts | let payouts = payoutAfterHireOn() && | let payouts = 
 * @mutate src/components/payouts/useHiredPayoutPrompt.ts |         if (payoutCheckingOf(status)) payouts = false; | 
 * @mutate src/hooks/useStartPayoutSetup.ts |     if (setupPaused \|\| loading) return; |     if (loading) return;
 * A3-29 (audit 11-01): the job card's notice is the shared next-step line with one button.
 * @mutate src/lib/payoutAfterHire.ts | by: `your ${amountLabel ?? "pay"} is paid after the job, once your bank is added` }; | by: "" };
 * @mutate src/components/payouts/PayoutSetupJobNotice.tsx |         <NextStep value={shown} /> |
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx |           {!setupPaused && (\n            <DialogPrimaryAction |           {(\n            <DialogPrimaryAction
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, cleanup, render, screen, fireEvent, renderHook, waitFor, within } from "@testing-library/react";
import { closeIdentityCheck, useIdentityCheckSheet } from "@/lib/identityCheck";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";

let switchOn = true;
let paused = false;
let profile: Record<string, unknown> | null = { stripe_account_id: null, stripe_payouts_enabled: false, is_seed: false };
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => switchOn, payoutAfterHireOn: () => switchOn }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile, isLoading: false }) }));
const checking = vi.hoisted(() => ({ on: false }));
vi.mock("@/hooks/usePayoutChecking", async (orig) => ({ ...(await orig<object>()), usePayoutChecking: (enabled = true) => enabled && checking.on }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({
  usePayoutSetupPaused: () => paused,
  usePayoutSetupBlock: () => (paused ? "paused" : null),
}));
const invokeMock = vi.fn();
// The prompt's call-time read (useHiredPayoutPrompt): the member's own profile row.
let profileAnswer: { data: unknown; error: unknown } = { data: null, error: null };
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: (...a: unknown[]) => invokeMock(...a) },
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => profileAnswer }) }) }),
  },
}));
const openExternal = vi.fn(async () => undefined);
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: (...a: unknown[]) => openExternal(...(a as [])) }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: { PayoutSetupStarted: "payout_setup_started" } }));
vi.mock("@/lib/authRedirects", () => ({ getPublicReturnUrl: () => "https://louisianahelpr.com/jobs", getMoneyReturnUrl: () => "https://louisianahelpr.com/profile?tab=earnings" }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { PayoutSetupJobNotice } from "@/components/payouts/PayoutSetupJobNotice";
import { HelperMoneyNotices } from "@/pages/jobs/appliedJobCard/HelperMoneyNotices";
import { useHiredPayoutPrompt } from "@/components/payouts/useHiredPayoutPrompt";
import { useStartPayoutSetup } from "@/hooks/useStartPayoutSetup";
import {
  SET_UP_PAYOUTS_LABEL,
  HIRED_PAYOUT_BODY,
  HIRED_PAYOUT_PAUSED_TITLE,
  HIRED_PAYOUT_TITLE,
} from "@/lib/payoutAfterHire";
import { queryClient } from "@/lib/queryClient";
import { PAYOUT_SETUP_PAUSED_COPY } from "@/lib/payoutSetupPaused";

const onboardCalls = () => invokeMock.mock.calls.filter(([fn, o]) => fn === "stripe-connect" && (o as { body?: { action?: string } })?.body?.action === "onboard");

beforeEach(() => {
  checking.on = false;
  queryClient.clear();
  switchOn = true;
  paused = false;
  profile = { stripe_account_id: null, stripe_payouts_enabled: false, is_seed: false };
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { url: "https://connect.stripe.test/onboard" }, error: null });
  openExternal.mockClear();
});

describe("You're hired: set up payouts", () => {
  it("says the job is theirs and the pay is held, and Finish payout setup opens Stripe's one-step setup", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    expect(screen.getByText(HIRED_PAYOUT_TITLE)).toBeTruthy();
    expect(screen.getByText(HIRED_PAYOUT_BODY)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(SET_UP_PAYOUTS_LABEL, "i") }));
    });
    expect(onboardCalls()).toHaveLength(1);
    expect(openExternal).toHaveBeenCalledWith("https://connect.stripe.test/onboard");
  });

  // FTU-0317 / FTU-0509: the ID check is a separate step; the dialog says so only to a Helpr who still needs it.
  // @mutate src/components/payouts/HiredPayoutSetupDialog.tsx |   if (idNeeded) idStepShown.current = true; |
  it("JOB-176: a Helpr who still needs the ID check gets two steps, each with its button; a verified one does not", async () => {
    setIdentityCheckOn(true);
    try {
      profileAnswer = { data: { idv_status: null, is_seed: false }, error: null };
      render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
      await waitFor(() => expect(screen.getByText("You're hired. Two quick steps before the job.")).toBeTruthy());
      const step = (n: string) => document.querySelector<HTMLElement>(`[data-hired-step="${n}"]`)!;
      expect(step("id").textContent).toContain("You can't tap I'm on my way until it's done.");
      expect(within(step("payouts")).getByRole("button", { name: SET_UP_PAYOUTS_LABEL })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Later" })).toBeTruthy();
      const { result } = renderHook(() => useIdentityCheckSheet());
      // The check is done in the sheet: closing it re-reads the profile, and the row gets its check.
      profileAnswer = { data: { idv_status: "verified", is_seed: false }, error: null };
      act(() => { fireEvent.click(within(step("id")).getByRole("button", { name: "Verify your ID" })); });
      expect(result.current).toMatchObject({ open: true, reason: "accept" });
      act(() => closeIdentityCheck());
      await waitFor(() => expect(step("id").hasAttribute("data-done")).toBe(true));
      expect(step("payouts").hasAttribute("data-done")).toBe(false);
      cleanup();
      profileAnswer = { data: { idv_status: "verified", is_seed: false }, error: null };
      render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      expect(document.querySelector("[data-hired-step]")).toBeNull();
    } finally {
      setIdentityCheckOn(false);
      profileAnswer = { data: null, error: null };
    }
  });

  it("while setup is not offered: the pay is held, no paused notice, no setup button, nothing started", async () => {
    paused = true;
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    expect(screen.getByText(HIRED_PAYOUT_PAUSED_TITLE)).toBeTruthy();
    expect(screen.queryByText(PAYOUT_SETUP_PAUSED_COPY)).toBeNull(); // no "paused" notice (owner 2026-10-25)
    expect(screen.queryByRole("button", { name: new RegExp(SET_UP_PAYOUTS_LABEL, "i") })).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();
  });
});

describe("useStartPayoutSetup: the one call that opens Stripe", () => {
  it("while setup is not offered it starts nothing, even when called directly", async () => {
    paused = true;
    const { result } = renderHook(() => useStartPayoutSetup("test"));
    await act(async () => {
      await result.current.start();
    });
    expect(invokeMock).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
  });
  it("while setup is offered it asks stripe-connect for the onboard link and opens it", async () => {
    const { result } = renderHook(() => useStartPayoutSetup("test"));
    await act(async () => {
      await result.current.start();
    });
    expect(onboardCalls()).toHaveLength(1);
    expect(openExternal).toHaveBeenCalledWith("https://connect.stripe.test/onboard");
  });
});

describe("the job card: Finish payout setup to get paid", () => {
  it("switch on, payouts not ready: the headline, the held amount and the button", async () => {
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    // A3-29: the shared next-step line, no deadline (the money waits), and one button.
    const line = document.querySelector("[data-next-step]");
    expect(line?.textContent).toBe("Next: set up payouts · your $40 is paid after the job, once your bank is added");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Set up payouts/ }));
    });
    expect(onboardCalls()).toHaveLength(1);
  });

  it("payouts ready: nothing", () => {
    profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: true };
    const { container } = render(<PayoutSetupJobNotice amountLabel="$40" />);
    expect(container.textContent).toBe("");
  });

  it("FTU-1437: Stripe is checking the bank: says so and that the pay is held, with no button to start setup again", () => {
    checking.on = true;
    profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: false };
    const { container } = render(<PayoutSetupJobNotice amountLabel="$40" />);
    expect(container.textContent).toContain("Stripe is checking your bank. There's nothing you need to do.");
    expect(container.textContent).toContain("Your $40 is held safely until it's done.");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("switch off: nothing", () => {
    switchOn = false;
    const { container } = render(<PayoutSetupJobNotice amountLabel="$40" />);
    expect(container.textContent).toBe("");
  });

  it("setup not offered: the held line, no paused notice, no button", () => {
    paused = true;
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    expect(screen.queryByText(PAYOUT_SETUP_PAUSED_COPY)).toBeNull(); // no "paused" notice (owner 2026-10-25)
    expect(screen.queryByRole("button", { name: /Set up payouts/ })).toBeNull();
  });

  it("the card's money band: only a HIRED job whose payment is held", () => {
    const hired = render(<HelperMoneyNotices job={{ payment_status: "escrow", status: "in_progress" }} hired amountLabel="$40" />);
    expect(hired.container.textContent).toContain("Next: set up payouts");
    hired.unmount();
    const applicant = render(<HelperMoneyNotices job={{ payment_status: "escrow", status: "accepted" }} hired={false} amountLabel="$40" />);
    expect(applicant.container.textContent).toBe("");
    applicant.unmount();
    const paidOut = render(<HelperMoneyNotices job={{ payment_status: "released", status: "completed" }} hired amountLabel="$40" />);
    expect(paidOut.container.textContent).toBe("");
    paidOut.unmount();
    const waiting = render(<HelperMoneyNotices job={{ payment_status: "payout_pending", status: "completed" }} hired amountLabel="$40" />);
    expect(waiting.container.textContent).toContain("Next: set up payouts");
  });

  // JOBS2-44 (Jobs audit 10-30): the card draws the problem part above the step and the setup part under it.
  it("only='problem' never draws the setup note; only='setup' draws it", () => {
    const top = render(<HelperMoneyNotices job={{ payment_status: "escrow", status: "in_progress" }} hired amountLabel="$40" only="problem" />);
    expect(top.container.textContent).toBe("");
    top.unmount();
    const under = render(<HelperMoneyNotices job={{ payment_status: "escrow", status: "in_progress" }} hired amountLabel="$40" only="setup" />);
    expect(under.container.textContent).toContain("Next: set up payouts");
  });
});

describe("the prompt is offered after an accept only when it applies", () => {
  const offer = async () => {
    profileAnswer = { data: profile, error: null };
    const { result } = renderHook(() => useHiredPayoutPrompt());
    let answered = false;
    await act(async () => {
      answered = await result.current.offer("member-1");
    });
    return { answered, open: result.current.open };
  };

  it("switch on, payouts not ready: offered and open", async () => {
    expect(await offer()).toEqual({ answered: true, open: true });
  });
  it("FTU-1437: account set up and Stripe still checking the bank: not offered; something due: offered", async () => {
    profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: false };
    const answer = (requirements: string[]) => ({ data: { connected: true, details_submitted: true, payouts_enabled: false, requirements }, error: null });
    invokeMock.mockResolvedValue(answer([]));
    expect(await offer()).toEqual({ answered: false, open: false });
    queryClient.clear();
    invokeMock.mockResolvedValue(answer(["external_account"]));
    expect(await offer()).toEqual({ answered: true, open: true });
  });
  it("payouts ready: not offered", async () => {
    profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: true };
    expect(await offer()).toEqual({ answered: false, open: false });
  });
  // @mutate src/components/payouts/useHiredPayoutPrompt.ts | if (!payouts && !identity) return false; | if (!payouts) return false;
  it("JOB-176: payouts ready but the ID check still to do: offered for a job, not for a delivery", async () => {
    setIdentityCheckOn(true);
    try {
      profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: true, idv_status: null };
      expect(await offer()).toEqual({ answered: true, open: true });
      const { result } = renderHook(() => useHiredPayoutPrompt("delivery"));
      let answered = true;
      await act(async () => { answered = await result.current.offer("member-1"); });
      expect(answered).toBe(false);
    } finally {
      setIdentityCheckOn(false);
    }
  });
  it("switch off: not offered (the payment-held notice shows as before)", async () => {
    switchOn = false;
    expect(await offer()).toEqual({ answered: false, open: false });
  });
  it("a failed profile read: not offered", async () => {
    const { result } = renderHook(() => useHiredPayoutPrompt());
    profileAnswer = { data: null, error: { message: "boom" } };
    let answered = true;
    await act(async () => {
      answered = await result.current.offer("member-1");
    });
    expect({ answered, open: result.current.open }).toEqual({ answered: false, open: false });
  });
  it("a fixture test seat (is_seed, no account): never offered", async () => {
    profile = { stripe_account_id: null, stripe_payouts_enabled: false, is_seed: true };
    expect(await offer()).toEqual({ answered: false, open: false });
  });
});

// FTU-0339: "Finish payout setup" only once a Stripe account exists.
describe("FTU-0339: the payout step's verb follows whether setup started", () => {
  it("Set up payouts before an account exists, Finish payout setup after", async () => {
    const { jobPayoutNextStep, payoutSetupLabel } = await import("@/lib/payoutAfterHire");
    expect(jobPayoutNextStep("$40").text).toBe("Set up payouts");
    expect(jobPayoutNextStep("$40", true).text).toBe("Finish payout setup");
    expect(payoutSetupLabel(false)).toBe("Set up payouts");
    expect(jobPayoutNextStep("$40").by).toBe("your $40 is paid after the job, once your bank is added");
  });
});

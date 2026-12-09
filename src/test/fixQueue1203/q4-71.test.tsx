/**
 * Fix queue 1203, packet Q4-71 (Jobs: Payouts and earnings). The edge half (JOB-338) is q4-71.edge.test.ts.
 *
 * JOB-343: the tax export had no "last year" choice; from Jan 1 to Apr 15 the year a Helpr files for was only
 * reachable through two calendar pickers. It now opens on "Last year (YYYY)" in tax season.
 * JOB-341: payout timing said "the regular payout schedule", "run automatically" and "Reaches your wallet". Each now
 * says the real two steps: 3 days after approval to the Stripe balance, then the bank within 2 business days.
 * JOB-340 / FTU-0683: the hire prompt and the job card's "Set up payouts" created every account as an individual, with
 * no Face ID check. Both now offer the LLC choice (while no account exists) and ask Face ID first, as the Money page does.
 * JOB-345: the hire prompt, the job card step and the payout errors were English for Spanish members.
 *
 * @mutate src/components/EarningsExport.tsx |   return m < 3 \|\| (m === 3 && now.getDate() <= 15) ? "lastYear" : "ytd"; |   return "ytd";
 * @mutate src/components/EarningsExport.tsx |       return { start: `${y}-01-01`, end: `${y}-12-31`, label: `${y}`, shown: `${y}` }; |       return { start: `${y}-01-01`, end: `${y}-04-15`, label: `${y}`, shown: `${y}` };
 * @mutate src/hooks/useStartPayoutSetup.ts |     if (!ok) return;\n    setLoading(true); |     setLoading(true);
 * @mutate src/hooks/useStartPayoutSetup.ts | collect: "eventually_due", ...business }, | collect: "eventually_due" },
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx | {offerBusiness && business && <BusinessChoiceBeforeAccount | {false && business && <BusinessChoiceBeforeAccount
 * @mutate src/components/payouts/PayoutBusinessFields.tsx |   if (!profile \|\| profile.stripe_account_id) return null; |   if (!profile) return null;
 * @mutate src/components/payouts/PayoutSetupJobNotice.tsx | {business && !profile.stripe_account_id && <PayoutBusinessFields | {false && <PayoutBusinessFields
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx | wordInLang("mny.hp.later", "Later") | "Later"
 * @mutate src/components/payouts/PayoutSetupJobNotice.tsx | text: wordInLang("mny.hp.finish", step.text), | text: step.text,
 * @mutate src/lib/i18n/enMoneyTiles.ts | "mt.reaches": "In your Stripe balance {day}, then your bank within 2 business days" | "mt.reaches": "Reaches your wallet {day}"
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  profile: { stripe_account_id: null, stripe_payouts_enabled: false, is_seed: false } as Record<string, unknown> | null,
  bio: true,
  order: [] as string[],
  invoke: null as unknown as ReturnType<typeof vi.fn>,
  rpc: null as unknown as ReturnType<typeof vi.fn>,
  toast: null as unknown as ReturnType<typeof vi.fn>,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: h.profile, isLoading: false }) }));
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => true, payoutAfterHireOn: () => true }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({ usePayoutSetupHireStatus: () => ({ settled: true, allowed: true }) }));
vi.mock("@/lib/biometricGate", () => ({
  requireBiometric: async (reason: string) => {
    h.order.push(`bio:${reason}`);
    return h.bio;
  },
}));
vi.mock("@/integrations/supabase/client", () => {
  h.invoke = vi.fn(async (fn: string) => {
    h.order.push(`invoke:${fn}`);
    return { data: { url: "https://connect.stripe.test/onboard" }, error: null };
  });
  h.rpc = vi.fn(async () => ({ data: [], error: null }));
  return { supabase: { functions: { invoke: h.invoke }, rpc: h.rpc } };
});
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => undefined) }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: { PayoutSetupStarted: "payout_setup_started" } }));
vi.mock("@/lib/authRedirects", () => ({ getMoneyReturnUrl: () => "https://louisianahelpr.com/profile?tab=earnings", getPublicReturnUrl: () => "https://louisianahelpr.com/profile" }));
vi.mock("sonner", () => {
  h.toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast: h.toast };
});

import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { enMoneyTiles } from "@/lib/i18n/enMoneyTiles";
import { esMoneyTiles } from "@/lib/i18n/esMoneyTiles";
import { PAYOUT_START_POINTS } from "@/components/payouts/payoutSourcesLine";
import { STANDARD_PAYOUT_WINDOW, STANDARD_PAYOUT_WINDOW_DAYS } from "@/lib/payoutTiming";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";
import { EarningsExport } from "@/components/EarningsExport";
import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { PayoutSetupJobNotice } from "@/components/payouts/PayoutSetupJobNotice";
import { FINISH_PAYOUT_SETUP_LABEL, HIRED_PAYOUT_BODY, HIRED_PAYOUT_TITLE, SET_UP_PAYOUTS_LABEL } from "@/lib/payoutAfterHire";

const onboardBodies = () =>
  h.invoke.mock.calls
    .filter(([fn]) => fn === "stripe-connect")
    .map(([, o]) => (o as { body: Record<string, unknown> }).body);

beforeEach(() => {
  h.profile = { stripe_account_id: null, stripe_payouts_enabled: false, is_seed: false };
  h.bio = true;
  h.order.length = 0;
  h.invoke.mockClear();
  h.rpc.mockClear();
  h.toast.mockClear();
  h.toast.error.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  __resetLangForTests();
});

describe("JOB-343: the tax export offers last year, and opens on it in tax season", () => {
  const showAt = (iso: string) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    render(<EarningsExport helperId="h1" helperName="Pat Helpr" open onOpenChange={() => {}} hideTrigger />);
  };

  it("JOB-343: on Feb 10 it opens on Last year (2026) and the CSV asks for Jan 1 to Dec 31, 2026", async () => {
    showAt("2027-02-10T15:00:00");
    expect(screen.getByRole("combobox", { name: "Date range" }).textContent).toBe("Last year (2026)");
    fireEvent.click(screen.getByRole("button", { name: /Download CSV/ }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(h.rpc).toHaveBeenCalledWith("get_helper_earnings_export", { _helper_id: "h1", _start_date: "2026-01-01", _end_date: "2026-12-31" });
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("No earnings found for 2026."));
  });

  it("JOB-343: Apr 15 is still tax season; Apr 16 and later open on this year so far", () => {
    showAt("2027-04-15T20:00:00");
    expect(screen.getByRole("combobox", { name: "Date range" }).textContent).toBe("Last year (2026)");
    cleanup();
    showAt("2027-04-16T09:00:00");
    expect(screen.getByRole("combobox", { name: "Date range" }).textContent).toBe("This year so far");
  });
});

describe("JOB-341: payout timing says the real two steps, from the timing constants", () => {
  const days = `${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days`;
  it("JOB-341: the setup bullet, the payout card line and the tile name the 3 days and the bank's 2 business days", () => {
    expect(STANDARD_PAYOUT_DAYS_AFTER_APPROVAL).toBe(3);
    expect(enMoneyPages["mny.ps.pt3"]).toBe(`Paid ${days} after the job is approved. Your bank shows it ${STANDARD_PAYOUT_WINDOW}.`);
    expect(PAYOUT_START_POINTS.find(([k]) => k === "mny.ps.pt3")?.[1]).toBe(enMoneyPages["mny.ps.pt3"]);
    expect(enMoneyPages["mny.ps.autoRun"]).toContain(`${days} after it's approved`);
    expect(enMoneyPages["mny.ps.autoRun"]).toContain(`default bank ${STANDARD_PAYOUT_WINDOW}`);
    expect(enMoneyTiles["mt.reaches"]).toBe(`In your Stripe balance {day}, then your bank ${STANDARD_PAYOUT_WINDOW}`);
    for (const k of ["mny.ps.pt3", "mny.ps.autoRun"] as const) {
      expect(esMoneyPages[k]).toContain(`${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días`);
      expect(esMoneyPages[k]).toContain(`${STANDARD_PAYOUT_WINDOW_DAYS} días hábiles`);
    }
    expect(esMoneyTiles["mt.reaches"]).toContain(`${STANDARD_PAYOUT_WINDOW_DAYS} días hábiles`);
    const all = [enMoneyPages["mny.ps.pt3"], enMoneyPages["mny.ps.autoRun"], enMoneyTiles["mt.reaches"]].join(" ");
    expect(all).not.toMatch(/regular payout schedule|run automatically|Reaches your wallet|—/);
  });
});

describe("JOB-340 / FTU-0683: the hire prompt and the job card can make a business account, after Face ID", () => {
  it("JOB-340: the hire prompt offers the LLC choice and sends business_type company with the legal name", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /registered business/ }));
    fireEvent.change(screen.getByLabelText("Business legal name"), { target: { value: "  Bayou Lawns LLC " } });
    fireEvent.click(screen.getByRole("button", { name: FINISH_PAYOUT_SETUP_LABEL }));
    await waitFor(() => expect(onboardBodies()).toHaveLength(1));
    expect(onboardBodies()[0]).toMatchObject({ action: "onboard", business_type: "company", company_name: "Bayou Lawns LLC" });
  });

  it("JOB-340: Face ID is asked before Stripe is called, and a failed check calls nothing", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: FINISH_PAYOUT_SETUP_LABEL }));
    await waitFor(() => expect(onboardBodies()).toHaveLength(1));
    expect(h.order).toEqual(["bio:Confirm changes to your payout account", "invoke:stripe-connect"]);
    expect(onboardBodies()[0]).not.toHaveProperty("business_type");
    cleanup();
    h.bio = false;
    h.order.length = 0;
    h.invoke.mockClear();
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: FINISH_PAYOUT_SETUP_LABEL }));
    await waitFor(() => expect(h.order).toEqual(["bio:Confirm changes to your payout account"]));
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it("FTU-0683: a business with no name is stopped before Face ID and Stripe", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /registered business/ }));
    fireEvent.click(screen.getByRole("button", { name: FINISH_PAYOUT_SETUP_LABEL }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Enter your business's legal name, as it appears on its tax papers."));
    expect(h.order).toEqual([]);
  });

  it("FTU-0683: the job card's Set up payouts offers the same choice; an account already on file hides it", async () => {
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    fireEvent.click(screen.getByRole("checkbox", { name: /registered business/ }));
    fireEvent.change(screen.getByLabelText("Business legal name"), { target: { value: "Acadiana Movers Inc" } });
    fireEvent.click(screen.getByRole("button", { name: SET_UP_PAYOUTS_LABEL }));
    await waitFor(() => expect(onboardBodies()).toHaveLength(1));
    expect(onboardBodies()[0]).toMatchObject({ business_type: "company", company_name: "Acadiana Movers Inc" });
    expect(h.order[0]).toBe("bio:Confirm changes to your payout account");
    cleanup();
    h.profile = { stripe_account_id: "acct_on_file", stripe_payouts_enabled: false, is_seed: false };
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    expect(screen.queryByRole("checkbox", { name: /registered business/ })).toBeNull();
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    expect(screen.queryByRole("checkbox", { name: /registered business/ })).toBeNull();
  });
});

describe("JOB-345: the hire prompt, the job card step and the payout errors in Spanish", () => {
  it("JOB-345: every new money word has its Spanish twin in es.ts with the same blanks", () => {
    const keys = Object.keys(enMoneyPages).filter((k) => k.startsWith("mny.hp.") || k === "mny.x.exLastYear" || /^mny\.ps\.(bio|bizNameNeeded|startFailed|noSetupLink|dashFailed|noDashLink|keepOne|removeFailed|resetFailed|cantOpenStripe)/.test(k));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) {
      const en = (enMoneyPages as Record<string, string>)[k];
      const esw = (esMoneyPages as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(esw);
      if (en !== "OK") expect(esw, `${k} still English`).not.toBe(en);
      expect([...esw.matchAll(/\{\w+\}/g)].map((m) => m[0]), k).toEqual([...en.matchAll(/\{\w+\}/g)].map((m) => m[0]));
    }
    // The English constants stay the server's words (payoutAfterHire.test.ts); the dictionary repeats them exactly.
    expect(enMoneyPages["mny.hp.title"]).toBe(HIRED_PAYOUT_TITLE);
    expect(enMoneyPages["mny.hp.body"]).toBe(HIRED_PAYOUT_BODY);
    expect(enMoneyPages["mny.hp.finish"]).toBe(FINISH_PAYOUT_SETUP_LABEL);
  });

  it("JOB-345: a Spanish member reads the hire prompt and the job card step in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    expect(screen.getByText(esMoneyPages["mny.hp.title"])).toBeTruthy();
    expect(screen.getByText(esMoneyPages["mny.hp.body"])).toBeTruthy();
    expect(screen.getByRole("button", { name: "Después" })).toBeTruthy();
    expect(screen.getByRole("button", { name: esMoneyPages["mny.hp.finish"] })).toBeTruthy();
    cleanup();
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    expect(document.body.textContent).toContain("se guarda $40 hasta entonces");
    expect(screen.getByRole("button", { name: esMoneyPages["mny.hp.setUp"] })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/You're hired|Finish payout setup|Set up payouts|is held until then/);
  });
});

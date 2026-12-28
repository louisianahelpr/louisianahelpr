/**
 * Fix queue 1203, packet Q4-71 (Jobs: Payouts and earnings). The edge half (JOB-338) is q4-71.edge.test.ts.
 *
 * JOB-343: the tax export had no "last year" choice; from Jan 1 to Apr 15 the year a Helpr files for was only
 * reachable through two calendar pickers. It now opens on "Last year (YYYY)" in tax season.
 * JOB-341: payout timing said "the regular payout schedule", "run automatically" and "Reaches your wallet". Each now
 * says the real two steps: 3 days after approval to the Stripe balance, then the bank within 2 business days.
 * JOB-340 / FTU-0683: the hire prompt and the job card's "Add your bank" created every account as an individual, with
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
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx | : wordInLang("mny.hp.later", "Later")} | : "Later"}
 * @mutate src/components/payouts/PayoutSetupJobNotice.tsx | text: wordInLang(started ? "mny.hp.finish" : "mny.hp.setUp", step.text), | text: step.text,
 * @mutate src/lib/i18n/enMoneyTiles.ts | "mt.reaches": "In your Stripe balance {day}, then your bank within 2 business days" | "mt.reaches": "Reaches your wallet {day}"
 * @mutate src/lib/i18n/enMoneyTiles.ts | "mt.firstReaches": "First pay in your Stripe balance {day}, then your bank within 2 business days" | "mt.firstReaches": "First reaches your wallet {day}"
 * @mutate src/lib/i18n/esMoneyTiles.ts | "mt.firstReaches": "El primer pago en su saldo de Stripe el {day}, luego en su banco en un plazo de 2 días hábiles" | "mt.firstReaches": "El primero llega a su billetera el {day}"
 * @mutate src/components/EarningsExport.tsx |       t("mny.x.csvDate"), t("mny.x.csvJobTitle"), t("mny.x.csvCategory"), t("mny.x.csvParish"), t("mny.x.csvTaxStatus"), |       "Date", "Job Title", "Category", "Parish", "Tax Status",
 * @mutate src/components/EarningsExport.tsx | doc.text(t("mny.x.pdfTitle"), 40, 50); | doc.text("Louisiana Helpr earnings statement", 40, 50);
 * @mutate src/components/EarningsExport.tsx | new Date().toLocaleDateString(locale, { dateStyle: "long" }) | new Date().toLocaleDateString("en-US", { dateStyle: "long" })
 *
 * Q4-71 review: JOB-345 also covers the export FILES (the CSV and PDF words, the Generated date in the member's
 * locale) and the reset cap's 429 (PayoutSetupForm.test.tsx); EarningsExport and PayoutSetupForm joined
 * spanishScreensUseDictionary. JOB-341: the several-dates tile line and the payout card's autoRun line say the
 * same two steps. FTU-0689 (MembershipStillBilled, HelperAnalytics, gifts, referrals, PayoutCelebration) is not
 * claimed here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  profile: { stripe_account_id: null, stripe_payouts_enabled: false, is_seed: false } as Record<string, unknown> | null,
  bio: true,
  order: [] as string[],
  invoke: null as unknown as ReturnType<typeof vi.fn>,
  rpc: null as unknown as ReturnType<typeof vi.fn>,
  toast: null as unknown as ReturnType<typeof vi.fn> & { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> },
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: h.profile, isLoading: false }) }));
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => true, payoutAfterHireOn: () => true }));
vi.mock("@/hooks/usePayoutChecking", async (orig) => ({ ...(await orig<object>()), usePayoutChecking: () => false }));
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
  // The statement's Tip column (JOB-394) reads this member's paid tips; none here.
  const tips = { select: () => tips, eq: () => tips, order: () => tips, range: () => tips, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) };
  return { supabase: { functions: { invoke: h.invoke }, rpc: h.rpc, from: () => tips } };
});
const saved = vi.hoisted(() => ({ files: [] as { blob: Blob; filename: string; label: string }[] }));
vi.mock("@/lib/fileExport", () => ({
  saveOrShareFile: vi.fn(async (f: { blob: Blob; filename: string; label: string }) => { saved.files.push(f); }),
}));
const pdfText = vi.hoisted(() => ({ lines: [] as string[], head: [] as string[][] }));
vi.mock("jspdf", () => ({
  default: class {
    setFontSize() {}
    setFont() {}
    setTextColor() {}
    text(s: string) { pdfText.lines.push(s); }
    output() { return new Blob(["%PDF"]); }
  },
}));
vi.mock("jspdf-autotable", () => ({ default: (_d: unknown, o: { head: string[][] }) => { pdfText.head = o.head; } }));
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
    expect(enMoneyPages["mny.ps.autoRun"]).toBe(`Job pay goes to your Stripe balance ${days} after the job is approved. Declutter sales and deliveries go there once they're done. Stripe then sends it to your default bank ${STANDARD_PAYOUT_WINDOW}. Nothing to press.`);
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

  it("JOB-341: the several-dates tile says the same two steps, and no timing line on the tiles says wallet", () => {
    expect(enMoneyTiles["mt.firstReaches"]).toBe(`First pay in your Stripe balance {day}, then your bank ${STANDARD_PAYOUT_WINDOW}`);
    expect(esMoneyTiles["mt.firstReaches"]).toBe(`El primer pago en su saldo de Stripe el {day}, luego en su banco en un plazo de ${STANDARD_PAYOUT_WINDOW_DAYS} días hábiles`);
    // Every mt.* line that carries a day is a timing line; none says wallet (billetera), in either language.
    const timing = Object.keys(enMoneyTiles).filter((k) => /\{day\}/.test((enMoneyTiles as Record<string, string>)[k]));
    expect(timing.length).toBeGreaterThan(1);
    for (const k of timing) {
      expect((enMoneyTiles as Record<string, string>)[k], k).not.toMatch(/wallet/i);
      expect((esMoneyTiles as Record<string, string>)[k], k).not.toMatch(/billetera/i);
    }
    // The payout card's autoRun says it plainly: job pay 3 days after approval, sales and deliveries when done.
    expect(enMoneyPages["mny.ps.autoRun"]).not.toMatch(/For a job that's/);
    expect(esMoneyPages["mny.ps.autoRun"]).toBe(`El pago de un trabajo va a su saldo de Stripe ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después de que se aprueba. Las ventas de Declutter y las entregas van ahí cuando se terminan. Luego Stripe lo manda a su banco predeterminado en un plazo de ${STANDARD_PAYOUT_WINDOW_DAYS} días hábiles. No tiene que hacer nada.`);
  });
});

describe("JOB-340 / FTU-0683: the hire prompt and the job card can make a business account, after Face ID", () => {
  it("JOB-340: the hire prompt offers the LLC choice and sends business_type company with the legal name", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /registered business/ }));
    fireEvent.change(screen.getByLabelText("Business legal name"), { target: { value: "  Bayou Lawns LLC " } });
    fireEvent.click(screen.getByRole("button", { name: SET_UP_PAYOUTS_LABEL }));
    await waitFor(() => expect(onboardBodies()).toHaveLength(1));
    expect(onboardBodies()[0]).toMatchObject({ action: "onboard", business_type: "company", company_name: "Bayou Lawns LLC" });
  });

  it("JOB-340: Face ID is asked before Stripe is called, and a failed check calls nothing", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: SET_UP_PAYOUTS_LABEL }));
    await waitFor(() => expect(onboardBodies()).toHaveLength(1));
    expect(h.order).toEqual(["bio:Confirm it's you to add your bank", "invoke:stripe-connect"]);
    expect(onboardBodies()[0]).not.toHaveProperty("business_type");
    cleanup();
    h.bio = false;
    h.order.length = 0;
    h.invoke.mockClear();
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: SET_UP_PAYOUTS_LABEL }));
    await waitFor(() => expect(h.order).toEqual(["bio:Confirm it's you to add your bank"]));
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it("FTU-0683: a business with no name is stopped before Face ID and Stripe", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /registered business/ }));
    fireEvent.click(screen.getByRole("button", { name: SET_UP_PAYOUTS_LABEL }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Enter your business’s legal name, as it appears on its tax papers."));
    expect(h.order).toEqual([]);
  });

  it("FTU-0683: the job card's Add your bank offers the same choice; an account already on file hides it", async () => {
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    fireEvent.click(screen.getByRole("checkbox", { name: /registered business/ }));
    fireEvent.change(screen.getByLabelText("Business legal name"), { target: { value: "Acadiana Movers Inc" } });
    fireEvent.click(screen.getByRole("button", { name: SET_UP_PAYOUTS_LABEL }));
    await waitFor(() => expect(onboardBodies()).toHaveLength(1));
    expect(onboardBodies()[0]).toMatchObject({ business_type: "company", company_name: "Acadiana Movers Inc" });
    expect(h.order[0]).toBe("bio:Confirm it's you to add your bank");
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
    expect(screen.getByRole("button", { name: esMoneyPages["mny.hp.setUp"] })).toBeTruthy();
    cleanup();
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    expect(document.body.textContent).toContain("$40 se paga después del trabajo, una vez que agregue su banco");
    expect(screen.getByRole("button", { name: esMoneyPages["mny.hp.setUp"] })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/You're hired|Finish with Stripe|Add your bank|is held until then|paid after the job/);
  });
});

describe("JOB-345 (Q4-71 review): the tax export's files read in the member's language", () => {
  const row = { job_id: "j1", date_completed: "2026-03-04", job_title: "Mow the yard", category: "yard_work", parish: "Lafayette", tax_status: "exempt", gross_budget: 50, platform_fee: 0, parish_tax_collected: 0, net_payout: 45 };
  beforeEach(() => {
    saved.files.length = 0;
    pdfText.lines.length = 0;
    pdfText.head = [];
    h.rpc.mockImplementation(async (fn: string) => ({ data: fn === "get_other_earnings_export" ? [] : [row], error: null }));
  });
  afterEach(() => { h.rpc.mockImplementation(async () => ({ data: [], error: null })); });

  const exportAs = async (button: RegExp) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-02-10T15:00:00"));
    render(<EarningsExport helperId="h1" helperName="Pat Helpr" open onOpenChange={() => {}} hideTrigger />);
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(saved.files).toHaveLength(1));
    return saved.files[0];
  };
  const csvWords = ["mny.x.csvDate", "mny.x.csvJobTitle", "mny.x.csvCategory", "mny.x.csvParish", "mny.x.csvTaxStatus", "mny.x.csvGross", "mny.x.csvTax", "mny.x.csvNet", "mny.x.csvTip"] as const;

  it("JOB-345: a Spanish member's CSV has a Spanish header row and Spanish name, period and note labels", async () => {
    setLang("es");
    await ensureLangLoaded();
    const f = await exportAs(new RegExp(esMoneyPages["mny.x.exCsv"]));
    const lines = (await f.blob.text()).split("\n");
    expect(lines[0]).toBe(csvWords.map((k) => esMoneyPages[k]).join(","));
    expect(lines[0]).toBe("Fecha de pago,Título del trabajo,Categoría,Parroquia,Impuesto,Ganancias brutas (USD),Impuesto de la parroquia cobrado (USD),Pago neto (USD),Propina (USD)");
    const text = lines.join("\n");
    expect(text).toContain("Miembro,Pat Helpr");
    expect(text).toContain("Período,2026");
    expect(text).toContain(esMoneyPages["mny.x.tipsListed"]);
    expect(text).not.toMatch(/Job Title|Gross Earnings|\nMember,|\nPeriod,|\nGenerated,|does not include tips/);
    expect(f.label).toBe("Ganancias de 2026 en CSV");
  });

  it("JOB-345: a Spanish member's PDF has a Spanish title, labels, table head, note and a Spanish Generated date", async () => {
    setLang("es");
    await ensureLangLoaded();
    await exportAs(new RegExp(esMoneyPages["mny.x.exPdf"]));
    expect(pdfText.lines[0]).toBe("Louisiana Helpr: Resumen de ganancias");
    expect(pdfText.lines).toContain("Miembro: Pat Helpr");
    expect(pdfText.lines).toContain("Período: 2026");
    expect(pdfText.lines).toContain("Generado: 10 de febrero de 2027");
    expect(pdfText.head[0]).toEqual(["Fecha de pago", "Trabajo", "Categoría", "Parroquia", "Impuesto", "Bruto", "Impuesto de la parroquia", "Pago neto", "Propina"]);
    expect(pdfText.lines.slice(-1)[0]).toContain(esMoneyPages["mny.x.pdfKeepAll"]);
    expect(pdfText.lines.join("\n")).not.toMatch(/earnings statement|Member:|Period:|Generated:|Keep this statement/);
  });

  it("JOB-345: an English member's files keep their English words", async () => {
    const f = await exportAs(/Download CSV/);
    const text = await f.blob.text();
    expect(text.split("\n")[0]).toBe("Date paid,Job Title,Category,Parish,Tax Status,Gross Earnings (USD),Parish Tax Collected (USD),Net Payout (USD),Tip (USD)");
    expect(text).toContain("\nTOTAL,,,,,50.00,0.00,45.00,0.00");
    expect(text).toContain("Member,Pat Helpr");
    expect(text).toContain("Period,2026");
    expect(text).toContain(enMoneyPages["mny.x.tipsListed"]);
    expect(f.label).toBe("2026 earnings CSV");
  });

  it("JOB-345: every new export word has its Spanish twin with the same blanks", () => {
    const keys = Object.keys(enMoneyPages).filter((k) => /^mny\.x\.(csv|pdf)/.test(k) || k === "mny.ps.resetLimit");
    expect(keys.length).toBeGreaterThan(25);
    for (const k of keys) {
      const en = (enMoneyPages as Record<string, string>)[k];
      const esw = (esMoneyPages as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(esw);
      expect(esw, `${k} still English`).not.toBe(en);
      expect([...esw.matchAll(/\{\w+\}/g)].map((m) => m[0]), k).toEqual([...en.matchAll(/\{\w+\}/g)].map((m) => m[0]));
    }
  });
});

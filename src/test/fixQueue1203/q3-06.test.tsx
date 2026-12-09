/**
 * Fix queue 12-03, packet Q3-06 (Jobs: tips and reviews; payouts after the hire; payout pages).
 *
 * JOB-176 (+FTU-0317, FTU-1435): "You're hired" and the payout reminders said Stripe checks your ID in the payout
 *   step. Payout setup (Stripe Connect) is not the app's ID check, so the words are about the bank only.
 * JOB-381 (+FTU-0418): Reviews' empty state spoke only to Helprs and said reviews show "within minutes"; reviews are
 *   two-way and stay private until both have reviewed, or 14 days.
 * JOB-113 (+FTU-0281): the card-hold sentence under Stripe's button was a three-colon run-on and the button said
 *   "Pay"; short sentences now, the setup fee in its own sentence, and the hold's button says "Book".
 * V-333 / FTU-0431: "Instant release" said instant and "paid 3 days later" in one breath and never said what the
 *   Helpr Guarantee is. The switch is "Approve finished jobs for me", and the line says what the 48 hours are for.
 * FTU-0419: a tapped tip pill was not saved while the switch line already stated it. A pill now saves at once, the
 *   line reads what is SAVED, and a typed amount shows "Not saved yet" with a Save that names it.
 * JOB-335 (+FTU-1339): the tax CSV, the 1099-K figure and Payout history only saw Stripe's newest 20 payouts. The
 *   CSV and the 1099-K figure read the whole year (every page), the menu offers last year too, and Payout history
 *   has "Show older payouts".
 *
 * @mutate src/lib/payoutAfterHire.ts | "The job is yours. Add your bank with Stripe so you can get paid. | "The job is yours. Stripe checks your ID and adds your bank. Add your bank with Stripe so you can get paid.
 * @mutate src/lib/i18n/enJobsHelpr.ts | Reviews stay private until you've both reviewed, or for 14 days. Then they show here and on your profile. | Everything shows up here within minutes.
 * @mutate supabase/functions/_shared/cardHoldCopy.ts | : ""} You're only charged when you hire someone. Paying by bank? | : ""}: you're only charged when you hire someone. Paying by bank?
 * @mutate supabase/functions/create-payment/index.ts |         ...(holdPlan ? { submit_type: "book" as const } : {}), |
 * @mutate src/pages/profile/AutoTip.tsx | const INSTANT_RELEASE_TITLE = "Approve finished jobs for me"; | const INSTANT_RELEASE_TITLE = "Instant release";
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx | "Approve finished jobs for me is on, so we approve it for you once your Helpr sends photo proof. Something wrong? Tap Something's not right now.", | "Instant Release is on — the work is approved for you within minutes. Request a revision now if something's wrong.",
 * @mutate supabase/functions/auto-release-payment/index.ts | was approved for you (Approve finished jobs for me is on). | was approved by your Instant Release setting.
 * @mutate supabase/functions/_shared/payoutSetupReminder.ts | Add your bank with Stripe so your pay can reach you. It takes a few minutes." | Add your bank with Stripe, a few minutes once, so your pay can reach you."
 * @mutate src/lib/i18n/enJobsHelpr.ts | both sides can leave one overall rating. | both sides leave one overall rating.
 * @mutate src/pages/profile/AutoTip.tsx |     const ok = await writeNow(\n      c.mode === "fixed" | const ok = true; void (\n      c.mode === "fixed"
 * @mutate src/pages/profile/AutoTip.tsx | {saved.mode !== "off" && savedTip.example != null && saved.value != null ? (saved.mode === "percent" ? `Tips ${saved.value}% | {mode !== "off" && example != null && saved.value != null ? (saved.mode === "percent" ? `Tips ${numericValue}%
 * @mutate supabase/functions/stripe-payouts/payoutPages.ts |     .autoPagingToArray({ limit: YEAR_PAGE_LIMIT }); |     .autoPagingToArray({ limit: 20 });
 * @mutate src/components/profile/earningsTab/usePayoutsCsvExport.ts |       yearRows = await fetchPayoutsForYear(year); |       yearRows = payouts ?? [];
 * @mutate src/components/profile/earningsTab/payoutPagesRead.ts |   return new Date(oldest * 1000).getFullYear() >= year; |   return false;
 * @mutate src/pages/profile/PayoutHistory.tsx |   const hasOlder = older ? older.hasMore : stripeData?.has_more === true; |   const hasOlder = false;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, fireEvent, waitFor, act, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const updates: Record<string, unknown>[] = [];
let failNext = false;
let profileRow: Record<string, unknown> = {};
const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      update: (patch: Record<string, unknown>) => {
        updates.push(patch);
        return { eq: () => ({ select: async () => (failNext ? { data: null, error: { message: "boom" } } : { data: [{ user_id: "u1" }], error: null }) }) };
      },
    }),
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
  },
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: profileRow, refresh: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(async () => {}), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
const saved: { csv: string; filename: string }[] = [];
vi.mock("@/lib/fileExport", () => ({
  saveOrShareFile: vi.fn(async (o: { blob: Blob; filename: string }) => { saved.push({ csv: await o.blob.text(), filename: o.filename }); }),
  canPrintDocument: () => false,
}));

import * as appCopy from "@/lib/payoutAfterHire";
import { payoutSetupReminderCopy } from "../../../supabase/functions/_shared/payoutSetupReminder";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { CARD_HOLD_COPY } from "../../../supabase/functions/_shared/cardHoldCopy";
import { payoutsForYear, yearArrivalWindow, isPayoutYear } from "../../../supabase/functions/stripe-payouts/payoutPages";
import { pageMayMissYear } from "@/components/profile/earningsTab/payoutPagesRead";
import { usePayoutsCsvExport } from "@/components/profile/earningsTab/usePayoutsCsvExport";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

const { default: AutoTip } = await import("@/pages/profile/AutoTip");
const code = (p: string) => blankComments(readFileSync(p, "utf8"));

beforeEach(() => {
  updates.length = 0;
  failNext = false;
  invoke.mockReset();
  saved.length = 0;
  profileRow = { user_id: "u1", auto_tip_mode: "percent", auto_tip_value: 15, auto_tip_cap: null, auto_release_on_complete: false };
});

describe("Q3-06", () => {
  it("JOB-176 / FTU-0317 / FTU-1435: the hired prompt and the payout reminders are about the bank, never an ID check", () => {
    const all = [
      appCopy.HIRED_PAYOUT_BODY,
      ...(["hired", "day1", "day3", "day7", "money"] as const).flatMap((s) => Object.values(payoutSetupReminderCopy(s, "Mow"))),
    ];
    expect(all.length).toBeGreaterThan(8);
    for (const s of all) expect(s, s).not.toMatch(/\bID\b/);
    expect(appCopy.HIRED_PAYOUT_BODY).toContain("Add your bank with Stripe");
    expect(payoutSetupReminderCopy("hired", null).message).toBe(appCopy.HIRED_PAYOUT_BODY);
    expect(payoutSetupReminderCopy("money", "Mow").message).toMatch(/^Your pay from "Mow" /);
    expect(payoutSetupReminderCopy("day1", null).message).toMatch(/^You have a job on Helpr\./);
    // Plain sentences: no "a few minutes once".
    expect(payoutSetupReminderCopy("day3", null).message).toBe("You have a job on Helpr. Add your bank with Stripe so your pay can reach you. It takes a few minutes.");
    expect(payoutSetupReminderCopy("money", "Mow").message).toBe('Your pay from "Mow" is held until your payout account is ready. Add your bank with Stripe so it can reach you. It takes a few minutes.');
    for (const s of all) expect(s, s).not.toMatch(/a few minutes once/);
    expect(readFileSync("src/test/pglite/jobReminderChoices.pglite.mjs", "utf8")).not.toMatch(/a few minutes once/);
  });

  it("JOB-381 / FTU-0418: Reviews speak to both sides and say when a review shows (English and Spanish)", () => {
    expect(enJobsHelpr["jh.r.noneBody"]).toBe("After a job or a Declutter sale, the other person can rate you. Reviews show here once you've both reviewed, or after 14 days.");
    expect(enJobsHelpr["jh.r.howTitle"]).toBe("After every job, both sides can leave one overall rating.");
    expect(esJobsHelpr["jh.r.howTitle"]).toBe("Después de cada trabajo, las dos partes pueden dejar una calificación general.");
    // Q3-06 review 3: the popover moved to reviewsTab/HowReviewsWork.tsx (shown with and without reviews).
    const how = code("src/components/profile/reviewsTab/HowReviewsWork.tsx");
    expect(how).toContain('wordInLang("jh.r.howTitle", "After every job, both sides can leave one overall rating.")');
    expect(enJobsHelpr["jh.r.written"]).toBe("Reviews stay private until you've both reviewed, or for 14 days. Then they show here and on your profile.");
    expect(esJobsHelpr["jh.r.written"]).toContain("14 días");
    expect(esJobsHelpr["jh.r.written"]).not.toMatch(/en minutos/);
    const src = code("src/components/profile/ReviewsTab.tsx") + how;
    expect(how).toContain('wordInLang("jh.r.written", "Reviews stay private until you\'ve both reviewed, or for 14 days. Then they show here and on your profile.")');
    expect(src).not.toMatch(/within minutes|People you work for|Everyone who hires you/);
  });

  it("JOB-113 / FTU-0281: the hold sentence is short, gives the fee its own sentence, and the button says Book", () => {
    const line = CARD_HOLD_COPY.checkout(5200, 200);
    expect(line).toBe("Paying by card? Your card is held for $52, not charged. That includes a one-time $2 setup fee. You only ever pay it once. You're only charged when you hire someone. Paying by bank? It's charged now. Either way, the money is held until the job is done.");
    expect(line).not.toContain(":");
    expect(line).not.toMatch(/once per account\)?, not charged/);
    expect(CARD_HOLD_COPY.held(5200, 200)).not.toMatch(/already paid by then|:/);
    expect(code("supabase/functions/create-payment/index.ts")).toContain('...(holdPlan ? { submit_type: "book" as const } : {}),');
  });

  it("V-333 / FTU-0431: the approval switch says what it does and what the Helpr Guarantee is, with no 'instant'", async () => {
    render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);
    const sw = await screen.findByRole("switch", { name: "Approve finished jobs for me" });
    const desc = document.getElementById(sw.getAttribute("aria-describedby") ?? "")?.textContent ?? "";
    expect(desc).toContain("we approve it for you right away");
    // Q3-06 review 2: scoped the way the terms scope the guarantee (one-Helpr jobs), window from GUARANTEE_RULES.
    expect(desc).toContain("On a one-Helpr job, you still have 48 hours to tell us if something wasn't done right. That's the Helpr Guarantee.");
    expect(desc).not.toMatch(/instant|24-hour/i);
    expect(screen.queryByText(/Instant release/i)).toBeNull();
    const toast = code("src/components/job-card/activityActions/useLifecycleHandlers.ts");
    expect(toast).toContain('wordInLang("mny.at.toastAction", "Turn it on")');
    expect(toast).not.toMatch(/Turn It On|Instant Release/);
  });

  it("V-333 / FTU-0431: the job card and the approval notice use the setting's one name, never 'Instant Release'", () => {
    const LINE = "Approve finished jobs for me is on, so we approve it for you once your Helpr sends photo proof. Something wrong? Tap Something's not right now.";
    const card = code("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    expect(card).toContain(`"jp.instantReleaseOn",\n                  "${LINE}",`);
    expect(enJobPoster["jp.instantReleaseOn"]).toBe(LINE);
    expect(esJobPoster["jp.instantReleaseOn"]).toContain("Aprobar por mí los trabajos terminados");
    // Q3-06 review 3: the line names the button that is on this card while it waits for approval.
    expect(enJobPoster["jp.instantReleaseOn"]).toContain(`Tap ${enJobPoster["jp.notRight"]} now.`);
    expect(esJobPoster["jp.instantReleaseOn"]).toContain(`Toque ${esJobPoster["jp.notRight"]} ahora.`);
    expect(card).toContain(`wordInLang("jp.notRight", "${enJobPoster["jp.notRight"]}")`);
    expect(LINE).not.toMatch(/Ask for a fix|You turned on/);
    const notice = code("supabase/functions/auto-release-payment/index.ts");
    expect(notice).toContain('was approved for you (Approve finished jobs for me is on).');
    // Every poster-facing place that names the setting (comments blanked).
    const posterFacing = [
      card,
      notice,
      code("src/pages/profile/AutoTip.tsx"),
      code("src/components/job-card/activityActions/useLifecycleHandlers.ts"),
      JSON.stringify(enJobPoster),
      JSON.stringify(enMoneyPages),
    ];
    expect(posterFacing.length).toBeGreaterThan(5);
    for (const s of posterFacing) {
      // Capital I: the setting's old name. Server logs say "instant release" for the code path, never to a poster.
      expect(s).not.toMatch(/Instant [Rr]elease/);
      expect(s).not.toMatch(/approved for you within minutes/);
    }
    expect(LINE).not.toMatch(/\u2014|within minutes|instant/i);
  });

  it("FTU-0419: a tapped tip pill saves at once, and the switch line reads what is saved", async () => {
    render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);
    const tip = await screen.findByRole("switch", { name: /Tip automatically/ });
    const line = () => document.getElementById(tip.getAttribute("aria-describedby") ?? "")?.textContent ?? "";
    expect(line()).toMatch(/^Tips 15%/);
    fireEvent.click(screen.getByRole("radio", { name: "20%" }));
    await waitFor(() => expect(updates).toEqual([{ auto_tip_mode: "percent", auto_tip_value: 20 }]));
    await waitFor(() => expect(line()).toMatch(/^Tips 20% \(\$30 on a \$150 job\)/));
    expect(screen.queryByText("Not saved yet")).toBeNull();
  });

  it("FTU-0419: a failed pill save puts the pill back and the line keeps the saved amount", async () => {
    failNext = true;
    render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);
    const tip = await screen.findByRole("switch", { name: /Tip automatically/ });
    fireEvent.click(screen.getByRole("radio", { name: "20%" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "15%" })).toHaveAttribute("aria-checked", "true"));
    expect(document.getElementById(tip.getAttribute("aria-describedby") ?? "")?.textContent).toMatch(/^Tips 15%/);
  });

  it("FTU-0419: a typed Other amount says Not saved yet, keeps the saved line, and Save names the amount", async () => {
    render(<MemoryRouter><AutoTip onBack={() => {}} /></MemoryRouter>);
    const tip = await screen.findByRole("switch", { name: /Tip automatically/ });
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Other" }));
    fireEvent.change(screen.getByLabelText("Your percent"), { target: { value: "18" } });
    expect(screen.getByText("Not saved yet")).toBeTruthy();
    expect(document.getElementById(tip.getAttribute("aria-describedby") ?? "")?.textContent).toMatch(/^Tips 15%/);
    const save = screen.getByRole("button", { name: "Save 18% tip" });
    await act(async () => { fireEvent.click(save); });
    await waitFor(() => expect(updates.slice(-1)[0]).toEqual({ auto_tip_mode: "percent", auto_tip_value: 18, auto_tip_cap: null }));
    await waitFor(() => expect(document.getElementById(tip.getAttribute("aria-describedby") ?? "")?.textContent).toMatch(/^Tips 18%/));
  });

  it("JOB-335 / FTU-1339: the year read pages to the end over that year's arrival dates", async () => {
    const pagedTo: number[] = [];
    const calls: unknown[] = [];
    const rows = Array.from({ length: 250 }, (_, i) => ({ id: `po_${i}abcdef`, amount: 100, currency: "usd", status: "paid", arrival_date: 1_767_300_000 + i, method: "standard", created: 1, description: null }));
    const list = (params: unknown, opts: unknown) => {
      calls.push([params, opts]);
      return { autoPagingToArray: async ({ limit }: { limit: number }) => { pagedTo.push(limit); return rows.slice(0, limit); } };
    };
    const got = await payoutsForYear(list, "acct_1", 2026);
    expect(got).toHaveLength(250);
    expect(pagedTo[0]).toBeGreaterThan(1000);
    expect(calls[0]).toEqual([{ arrival_date: yearArrivalWindow(2026), limit: 100 }, { stripeAccount: "acct_1" }]);
    expect(yearArrivalWindow(2026).gte).toBeLessThan(Date.UTC(2026, 0, 1) / 1000);
    expect(yearArrivalWindow(2026).lt).toBeGreaterThan(Date.UTC(2027, 0, 1) / 1000);
    expect(isPayoutYear(2025, new Date("2026-12-07T00:00:00Z"))).toBe(true);
    expect(isPayoutYear(2030, new Date("2026-12-07T00:00:00Z"))).toBe(false);
    expect(isPayoutYear("2025")).toBe(false);
    const edge = code("supabase/functions/stripe-payouts/index.ts");
    expect(edge).toContain("has_more: payoutsList.has_more,");
    expect(edge).toMatch(/starting_after: body\.starting_after as string/);
  });

  it("JOB-335: the 1099-K figure reads the whole year only when the newest-20 page may stop inside it", () => {
    const at = (iso: string) => ({ arrival_date: Date.parse(iso) / 1000 });
    expect(pageMayMissYear([at("2026-12-01T12:00:00Z"), at("2026-11-12T12:00:00Z")], true, 2026)).toBe(true);
    expect(pageMayMissYear([at("2026-12-01T12:00:00Z"), at("2025-12-20T12:00:00Z")], true, 2026)).toBe(false);
    expect(pageMayMissYear([at("2026-12-01T12:00:00Z")], false, 2026)).toBe(false);
  });

  it("JOB-335: the CSV is built from the chosen year's full read, not the newest 20", async () => {
    const yearRows = Array.from({ length: 30 }, (_, i) => ({ id: `po_${i}abcdef`, amount: 1000, currency: "usd", status: "paid", arrival_date: Date.parse("2026-03-01T12:00:00Z") / 1000 + i * 86_400, method: "standard", created: 1, description: null }));
    invoke.mockResolvedValue({ data: { year: 2026, payouts: yearRows }, error: null });
    const { result } = renderHook(() => usePayoutsCsvExport([]));
    await act(async () => { await result.current.handleExportCSV(2026); });
    expect(invoke).toHaveBeenCalledWith("stripe-payouts", { body: { year: 2026 } });
    expect(saved[0]?.filename).toBe("helpr-payouts-2026.csv");
    expect(saved[0]?.csv.split("\n").filter((l) => l.includes("po_")).length).toBe(30);
    expect(enMoneyPages["mny.tools.csvYear"]).toBe("Download {year} payouts (CSV)");
    expect(esMoneyPages["mny.tools.csvYear"]).toContain("{year}");
    expect(esMoneyPages["mny.ph.older"]).toBeTruthy();
  });

  it("JOB-335: a failed year read downloads nothing", async () => {
    invoke.mockResolvedValue({ data: null, error: { message: "boom" } });
    const { result } = renderHook(() => usePayoutsCsvExport([]));
    await act(async () => { await result.current.handleExportCSV(2026); });
    expect(saved).toEqual([]);
  });
});

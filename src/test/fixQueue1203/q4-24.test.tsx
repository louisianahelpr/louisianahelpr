/**
 * Fix queue 1203, Q4-24 (You, profiles, settings: Receipts, ScheduleCard, Wrapped and the rest).
 * Wrapped's figure is in q4-24-wrapped.test.tsx and Host automation in q4-24-str.test.tsx.
 *
 * @mutate src/components/profile/schedule/ScheduleCard.tsx |   return `/jobs/${job.id}`; |   return `/posts?filter=open`;
 * @mutate src/pages/profile/Receipts.tsx |     if (gift <= 0 \|\| have.has(key) \|\| | if (gift >= 0 \|\| have.has(key) \|\|
 * @mutate src/pages/profile/useProfileTabNav.ts |     if (e.length >= 2 && e[e.length - 1] === tab && e[e.length - 2] === target) navigate(-1); |     if (false) navigate(-1);
 * @mutate src/components/SectionBoundary.tsx |               {this.props.alone | {false
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";
import type { ReadableJobRow } from "@/lib/jobColumns";
import type { SpentJobRow } from "@/components/profile/earningsTab/usePosterSpendData";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0 }));
vi.mock("@/hooks/useFeature", () => ({ useFeatureStatus: () => ({ settled: true, on: true }), useFeature: () => true }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const { ScheduleCard } = await import("@/components/profile/schedule/ScheduleCard");
const { giftPaidJobReceipts } = await import("@/pages/profile/Receipts");
const { useProfileTabNav } = await import("@/pages/profile/useProfileTabNav");
const { SectionBoundary } = await import("@/components/SectionBoundary");
const { enAccount } = await import("@/lib/i18n/enAccount");
const { esAccount } = await import("@/lib/i18n/esAccount");
const { enMoneyPages } = await import("@/lib/i18n/enMoneyPages");
const { esMoneyPages } = await import("@/lib/i18n/esMoneyPages");

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

describe("Q4-24", () => {
  it("FTU-0650: tapping a Schedule card opens that job's own page, posted or assigned, and says so", () => {
    const jobs = [
      { id: "posted-1", title: "Mow the lawn", status: "open", category: "lawn_care", budget: 80 },
      { id: "helping-2", title: "Move a couch", status: "completed", category: "moving", budget: 120 },
    ] as unknown as ReadableJobRow[];
    for (const [i, job] of jobs.entries()) {
      const qc = new QueryClient();
      const { unmount } = render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/profile?tab=schedule"]}>
            <Routes><Route path="*" element={<><ScheduleCard job={job} isPosted={i === 0} viewerFeePercent={10} /><Where /></>} /></Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      const nav = screen.getByRole("button", { name: new RegExp(`^${job.title} — .*\\. Opens this job\\.$`) });
      fireEvent.click(nav);
      expect(screen.getByTestId("where").textContent).toBe(`/jobs/${job.id}`);
      unmount();
    }
  });

  it("FTU-0634: the Saved Helprs load error offers only Try again", () => {
    const src = read("src/components/profile/SavedHelpersTab.tsx");
    const err = src.slice(src.indexOf("<ErrorState"), src.indexOf("<EmptyState"));
    expect(err.length).toBeGreaterThan(200);
    expect(err).toContain("onRetry={loadSavedHelpers}");
    expect(err).not.toContain("secondaryAction");
    expect(src).not.toContain("Post a job instead");
  });

  it("FTU-0640 FTU-1432: My pets says only the hired Helpr sees the vet and care details (page and form, en and es)", () => {
    const page = read("src/pages/profile/PetProfiles.tsx");
    expect(page.split('wordInLang("acct.pets.emptyBody"').length - 1).toBe(2); // phone and desktop empty states
    expect(page).not.toContain("Helprs know their needs");
    expect(page).not.toContain("Add your first pet to get started.");
    expect(read("src/pages/profile/petProfiles/PetForm.tsx")).toContain('wordInLang("acct.pets.whoSees"');
    // PRO-18 (12-27): the job page shows everyone signed in the kind, breed and weight, so the form says that too.
    expect(enAccount["acct.pets.whoSees"]).toBe("People looking at the job see the kind of pet, breed and weight. Only the Helpr you hire sees the rest.");
    expect(enAccount["acct.pets.emptyBody"]).toContain("Only the Helpr you hire");
    expect(esAccount["acct.pets.whoSees"]).toMatch(/la raza y el peso\. Solo el Helpr que contrate ve lo demás\.$/);
    expect(esAccount["acct.pets.emptyBody"]).toContain("Solo el Helpr");
  });

  it("FTU-1611: a Profile tab's error names the screen, and a boundary alone on screen never says the rest is fine", () => {
    const Boom = () => { throw new Error("boom"); };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<SectionBoundary label="Money" alone><Boom /></SectionBoundary>);
    spy.mockRestore();
    expect(screen.getByText("Couldn’t load Money.")).toBeTruthy();
    expect(screen.queryByText(/rest of the page/)).toBeNull();
    expect(screen.getByText("Try again to load it.")).toBeTruthy();
    const profile = read("src/pages/profile/Profile.tsx");
    expect(profile).toContain("<SectionBoundary key={tab} label={profileTabTitle(tab, currentSearch())} alone>");
    expect(profile).not.toContain('tab.replace(/_/g, " ")');
    expect(read("src/pages/messages/Messages.tsx")).toContain('<SectionBoundary label={wordInLang("sys.sect.thisConversation", "this conversation")} alone>');
    expect(read("src/pages/messages/MessagesTwoPane.tsx")).not.toContain('label="chat"');
    expect(esAccount["sect.err.aloneBody"]).toBeTruthy();
  });

  it("FTU-1364: a job a gift card paid in full gets a receipt at $0.00 on the card, opening to the gift's part", () => {
    const job = (over: Partial<SpentJobRow>): SpentJobRow => ({
      id: "j1", title: "PAINT THE FENCE", status: "completed", payment_status: "released", budget: 50, customer_fee_amount: 5,
      urgent_fee: 0, sales_tax_amount: 0, stripe_payment_intent_id: null, helper_id: "h1", dispute_status: null,
      platform_fee_percent: 10, cancelled_at: null, poster_completed_at: "2026-11-02T15:00:00Z", helper_completed_at: null,
      created_at: "2026-11-01T15:00:00Z", ...over,
    } as SpentJobRow);
    const out = giftPaidJobReceipts(
      [job({}), job({ id: "j2", payment_status: "pending" }), job({ id: "j3" })],
      [{ job_id: "j1", amount: 100 }, { job_id: "j2", amount: 20 }, { job_id: "j3", amount: 30 }],
      new Set(["job-j3"]), // j3 already has a card receipt
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ key: "job-j1", title: "Paint the fence", cents: 0, amountCaption: "On your card" });
    // The gift's part is capped at what the job cost ($55), as redeem_gift_card caps it.
    expect(out[0].lines).toEqual([{ label: "Paid with gift card", cents: 5500 }]);
    expect(out[0].detailLink?.to).toBe("/jobs/j1");
    // The words the screen looks up (moneyWord) exist in both languages; the missing-receipt line no longer blames the card.
    for (const k of ["mny.rc.paidWithGift", "mny.rc.onYourCard", "mny.rc.noJobUnpaid"] as const) {
      expect(enMoneyPages[k]).toBeTruthy();
      expect(esMoneyPages[k]).toBeTruthy();
    }
    expect(enMoneyPages["mny.rc.paidWithGift"]).toBe("Paid with gift card");
    expect(enMoneyPages["mny.rc.onYourCard"]).toBe("On your card");
    expect(read("src/pages/profile/Receipts.tsx")).toContain('t("mny.rc.noJobUnpaid")');
  });

  it("V-380: every receipt that opens carries a chevron after its price, turned down while open", () => {
    const src = read("src/pages/profile/Receipts.tsx");
    const toggle = src.slice(src.indexOf("data-receipt-toggle"), src.indexOf("{row}", src.indexOf("data-receipt-toggle")));
    expect(toggle).toContain("trailing={<ChevronRight");
    expect(toggle).toContain('shown ? "rotate-90" : ""');
    expect(toggle).toContain("aria-hidden");
  });

  it("FTU-0591: You > Settings > Security, then Back three times, ends on the page before /profile with no repeats", async () => {
    let nav: ReturnType<typeof useProfileTabNav> | null = null;
    let go: ((n: number) => void) | null = null;
    function Harness() {
      nav = useProfileTabNav();
      const n = useNavigate();
      go = (d) => n(d);
      return <Where />;
    }
    render(
      <MemoryRouter initialEntries={["/before", "/profile"]} initialIndex={1}>
        <Routes><Route path="*" element={<Harness />} /></Routes>
      </MemoryRouter>,
    );
    const where = () => screen.getByTestId("where").textContent;
    expect(where()).toBe("/profile");
    act(() => nav!.setTab("settings"));
    expect(where()).toBe("/profile?tab=settings");
    act(() => nav!.openFromSettings("security"));
    expect(where()).toBe("/profile?tab=security");
    act(() => nav!.backFromTab()); // in-app Back from Security
    expect(where()).toBe("/profile?tab=settings");
    act(() => nav!.backFromTab()); // in-app Back from Settings
    expect(where()).toBe("/profile");
    act(() => go!(-1)); // the system Back from the You page
    expect(where()).toBe("/before");
  });
});

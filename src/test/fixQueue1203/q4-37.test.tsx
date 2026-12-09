/**
 * Fix queue 12-03, Q4-37 (Jobs: Posting a job).
 *
 * @mutate src/pages/post-job/useJobEntry.ts |     if (data.price_stated && budgetCandidate !== undefined) setBudget(String(budgetCandidate)); |     if (budgetCandidate !== undefined) setBudget(String(budgetCandidate));
 * @mutate supabase/functions/ai-job-builder/sanitize.ts |     out.price_stated = true; |
 * @mutate src/pages/post-job/useJobEntry.ts |     if (prefilledFrom.current) resetJobFields(keepCategory); |
 * @mutate src/pages/post-job/useJobEntry.ts |     if (prefilledFrom.current) resetJobFields(keepCategory); |     if (prefilledFrom.current) resetJobFields(true);
 * @mutate src/pages/post-job/EntryChoice.tsx |         form.startFresh({ keepCategory: false }); |         form.startFresh();
 * @mutate src/pages/post-job/EntryChoice.tsx |         form.startFresh({ keepCategory: true }); |         form.startFresh({ keepCategory: false });
 * @mutate src/components/postjob/LogisticsSection.tsx |         summary={tr(crewAllowed ? "postJob.more.sub" : "postJob.more.subNoCrew")} |         summary={tr("postJob.more.sub")}
 * @mutate src/components/postjob/BudgetSection.tsx |           {guidance}\n |
 * @mutate src/components/postjob/RecurringSchedulePicker.tsx |           {tr("postJob.rep.pickStart")} |           Set &ldquo;Start date&rdquo; just below and we&apos;ll show every visit.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { useJobEntry, type UseJobEntryParams } from "@/pages/post-job/useJobEntry";
import type { JobDraft } from "@/hooks/useDraftJob";
import { keepStatedFacts } from "../../../supabase/functions/ai-job-builder/sanitize";
import { BudgetSection } from "@/components/postjob/BudgetSection";
import { RecurringSchedulePicker } from "@/components/postjob/RecurringSchedulePicker";
import { LogisticsSection } from "@/components/postjob/LogisticsSection";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { es } from "@/lib/i18n/es";
import { blankComments } from "../helpers/blankNonCode";

vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
// Q1-14 JOB-047: loadDraft names a draft's direct-offer Helpr (get_safe_profiles); no network in this unit test.
vi.mock("@/pages/post-job/offerHelperName", () => ({ fetchOfferHelperName: async () => null }));
// Q4-37 review (JOB-516): LogisticsSection renders without the map (no MapKit token in a unit test).
vi.mock("@/hooks/useMapKitJs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMapKitJs")>()),
  useMapKitJs: () => "missing-token" as const,
}));
vi.mock("@/components/postjob/CurrentLocationPill", () => ({ CurrentLocationPill: () => null }));
vi.mock("@/components/postjob/AppleMapPreview", () => ({ AppleMapPreview: () => null }));

const ROOT = resolve(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

function harness(draft: Partial<JobDraft> = {}) {
  const state: Record<string, unknown> = { streetAddress: "12 Oak St", city: "Lafayette" };
  const set = (k: string) => (v: unknown) => { state[k] = v; };
  const params = {
    draft: draft as JobDraft, hasDraft: true, setStep: vi.fn(), setDraftConsumed: vi.fn(),
    setTitle: set("title"), setDescription: set("description"), setCategory: set("category"),
    setStreetAddress: set("streetAddress"), setCity: set("city"), setAddrState: set("addrState"), setZipCode: set("zipCode"),
    setDateNeeded: set("dateNeeded"), setStartTime: set("startTime"), setEstimatedHours: set("estimatedHours"), setBudget: set("budget"),
    setSpecialRequirements: set("specialRequirements"), setIsRecurring: set("isRecurring"), setRecurrenceInterval: set("recurrenceInterval"),
    setRecurrenceEndDate: set("recurrenceEndDate"), setIsGroupJob: set("isGroupJob"), setHelpersNeeded: set("helpersNeeded"),
    setOfferToHelperId: set("offerToHelperId"), setOfferToHelperName: set("offerToHelperName"), setIsFlexibleSchedule: set("isFlexibleSchedule"),
    setIsUrgent: set("isUrgent"), setUrgentFee: set("urgentFee"), setCredentialTier: set("credentialTier"),
    setIncludeMaterials: set("includeMaterials"), setMaterialsNote: set("materialsNote"), resetOtherFields: vi.fn(),
  } as UseJobEntryParams;
  const { result } = renderHook(() => useJobEntry(params));
  return { state, entry: result.current };
}

describe("JOB-064 / FTU-0289: the AI builder never fills a price the model made up", () => {
  it("JOB-064 the edge function marks a price only when the poster named one", () => {
    const job = { title: "Mow", description: "Mow it", budget_min: 40, budget_max: 60 };
    expect(keepStatedFacts(job, {}, "Mow my lawn for $45")).toMatchObject({ budget_min: 45, budget_max: 45, price_stated: true });
    expect(keepStatedFacts(job, {}, "Mow my lawn")).not.toHaveProperty("price_stated");
  });

  it("JOB-064 applyAiJob leaves the price empty for the model's guess, and keeps a stated one", () => {
    const guessed = harness();
    guessed.entry.applyAiJob({ title: "Mow", description: "Mow it", category: "yard_work", budget_min: 40, budget_max: 60 });
    expect(guessed.state.title).toBe("Mow");
    expect(guessed.state.budget).toBeUndefined();

    const stated = harness();
    stated.entry.applyAiJob({ title: "Mow", description: "Mow it", budget_min: 45, budget_max: 45, price_stated: true });
    expect(stated.state.budget).toBe("45");
  });
});

describe("JOB-057: Start fresh after a draft, template or AI fill starts a new job", () => {
  const DRAFT = {
    title: "Haul a sofa", description: "Old one", category: "moving", location: "12 Oak St", dateNeeded: "2037-01-02", startTime: "09:00",
    estimatedHours: "3", budget: "120", specialRequirements: "Bring a dolly", isRecurring: false, recurrenceInterval: "weekly",
    recurrenceEndDate: "", isUrgent: true, urgentFee: "15", isGroupJob: true, helpersNeeded: "3", offerToHelperId: "h1",
  } as Partial<JobDraft>;

  it("JOB-057 a picked-up draft is cleared (offer included); the address and the tapped category stay", () => {
    const { state, entry } = harness(DRAFT);
    entry.loadDraft();
    expect(state.title).toBe("Haul a sofa");
    state.category = "yard_work"; // the tile the poster tapped sets it just before startFresh (JobCategoryGroups pick)
    entry.startFresh();
    expect(state).toMatchObject({
      title: "", description: "", budget: "", dateNeeded: "", startTime: "", isUrgent: false, urgentFee: "5",
      isGroupJob: false, helpersNeeded: "2", offerToHelperId: null, offerToHelperName: "", category: "yard_work",
      streetAddress: "12 Oak St",
    });
  });

  it("JOB-057 an AI fill is cleared too", () => {
    const { state, entry } = harness();
    entry.applyAiJob({ title: "Mow", description: "Mow it", budget_min: 45, budget_max: 45, price_stated: true });
    entry.startFresh();
    expect(state).toMatchObject({ title: "", description: "", budget: "" });
  });

  it("JOB-057 a group tile after a picked-up draft clears the draft's category too (keepCategory: false)", () => {
    const { state, entry } = harness(DRAFT);
    entry.loadDraft();
    expect(state.category).toBe("moving");
    entry.startFresh({ keepCategory: false });
    expect(state).toMatchObject({ category: "", title: "", budget: "", offerToHelperId: null, streetAddress: "12 Oak St" });
  });

  it("JOB-057 nothing prefilled: a group tile keeps what the poster typed and picked", () => {
    const { state, entry } = harness();
    entry.startFresh({ keepCategory: false });
    state.category = "yard_work";
    state.title = "Mow the back";
    entry.startFresh({ keepCategory: false });
    expect(state).toMatchObject({ category: "yard_work", title: "Mow the back" });
  });

  it("JOB-057 what the poster typed on a fresh start stays when they back up to change the category", () => {
    const { state, entry } = harness();
    entry.startFresh();
    state.title = "Wash my truck";
    state.budget = "40";
    entry.startFresh();
    expect(state).toMatchObject({ title: "Wash my truck", budget: "40" });
  });
});

describe("JOB-066: the fair-price hint sits under the price, above the urgent card", () => {
  it("JOB-066 BudgetSection draws the guidance slot before Mark as urgent; FormStep passes the hint there", () => {
    render(
      <BudgetSection
        stepNumber={3} budget="" setBudget={() => {}} isUrgent={false} setIsUrgent={() => {}} urgentFee="5" setUrgentFee={() => {}}
        customUrgentFee={false} setCustomUrgentFee={() => {}} budgetComplete={false}
        guidance={<p>Start at $60</p>}
      />,
    );
    const hint = screen.getByText("Start at $60");
    const urgent = screen.getAllByText(/urgent/i)[0];
    expect(hint.compareDocumentPosition(urgent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const form = code("src/pages/post-job/FormStep.tsx");
    const slot = form.slice(form.indexOf("guidance={"), form.indexOf("guidance={") + 900);
    expect(slot).toContain("<PriceGuidanceCard");
    expect(slot).toContain("<SellForMePriceSuggestion");
    expect(form.match(/<PriceGuidanceCard/g)).toHaveLength(1);
  });
});

describe("JOB-070 / FTU-0285: the Repeats picker points up to the date and says when it starts", () => {
  const picker = (startDate: string) => render(
    <RecurringSchedulePicker days={[1]} setDays={() => {}} weeks={4} setWeeks={() => {}} startDate={startDate} budget={40} splitOk={false} setSplitOk={() => {}} />,
  );
  it("JOB-070 FTU-0285 no date yet: the line sends the poster to the top of the step", () => {
    picker("");
    expect(screen.getByText("Pick the start date at the top of this step, and we'll list every visit.")).toBeTruthy();
    expect(screen.queryByText(/just below/)).toBeNull();
    expect(screen.queryByTestId("series-starts")).toBeNull();
  });
  it("FTU-0285 with a date: 'Starts <date>.' at the top of the picker", () => {
    picker("2037-01-05");
    expect(screen.getByTestId("series-starts").textContent).toMatch(/^Starts .*5.*\.$/);
  });
});

describe("JOB-516 FTU-0285 JOB-067 JOB-068 FTU-0279 JOB-065: plain, true words in both languages", () => {
  it("JOB-516 FTU-0285 JOB-067 JOB-068 FTU-0279 JOB-065 the new English and Spanish lines", () => {
    expect(enPostJob["postJob.more.sub"]).toBe("Optional: repeat it weekly, hire a crew of 2+, pets, access and parking notes.");
    expect(es["postJob.more.sub"]).toMatch(/equipo de 2 o más/);
    expect(enPostJob["postJob.f.urgentHelp"]).toBe("Add a bonus on top of your price to get a faster yes. Your Helpr gets the whole bonus. You'll see your total on the next screen before you pay.");
    expect(enPostJob["postJob.w.today"]).toBe("Today. Free: Helprs nearby who are free now see it first. It closes when it starts.");
    expect(enPostJob["postJob.w.todayAt"]).toContain("Free: Helprs nearby who are free now see it first.");
    expect(es["postJob.w.today"]).toMatch(/^Hoy\. Gratis:/);
    expect(enPostJob["postJob.f.photoProofOn"]).toBe("Your Helpr takes a photo before they start and another when they finish, so you can see the work before you approve paying them.");
    expect(enPostJob["postJob.reviewThenPay"]).toBe("Review your post");
    expect(enPostJob["postJob.f.continuePay"]).toBe("Continue to secure checkout");
    expect(enPostJob["postJob.repostLine"]).toBe("We copied the title, details, address and price from your last job. Pick a new day and time, and add your photos again.");
    expect(code("src/pages/post-job/FormStep.tsx")).toContain('{t("postJob.repostLine")}');
    const keys = ["postJob.more.sub", "postJob.f.urgentHelp", "postJob.w.today", "postJob.w.todayAt", "postJob.f.photoProofOn", "postJob.reviewThenPay", "postJob.f.continuePay", "postJob.repostLine", "postJob.rep.pickStart", "postJob.rep.starts"] as const;
    for (const k of keys) {
      const words = [enPostJob[k], es[k]];
      for (const w of words) {
        expect(w, k).toBeTruthy();
        expect(w, k).not.toMatch(/[—⚡]|Boost|destaque/);
      }
    }
    expect(es["postJob.f.photoProofOn"]).not.toMatch(/libera su pago/);
    expect(enPostJob["postJob.reviewThenPay"]).not.toMatch(/\bpay\b/i);
    expect(es["postJob.reviewThenPay"]).not.toMatch(/pagar/);
  });
});

describe("JOB-057: the entry screen tells startFresh whether a category was picked", () => {
  it("JOB-057 EntryChoice: a group tile passes keepCategory false; a category tile passes keepCategory true", () => {
    const entry = code("src/pages/post-job/EntryChoice.tsx");
    // Q4-67 (JOB-061): the ready grid's handlers are one object (liveTap), which a tap on the waiting grid replays.
    const group = entry.slice(entry.indexOf("setGroup: (g) => {"), entry.indexOf("onPicked: () => {"));
    const picked = entry.slice(entry.indexOf("onPicked: () => {"), entry.indexOf("onPicked: () => {") + 200);
    expect(group).toContain("form.startFresh({ keepCategory: false });");
    expect(picked).toContain("form.startFresh({ keepCategory: true });");
  });
});

describe("JOB-516: More options never offers a crew where the fold has no crew choice", () => {
  afterEach(cleanup);
  function Host({ crewAllowed }: { crewAllowed?: boolean }) {
    const noop = () => {};
    return (
      <LogisticsSection
        stepNumber={2}
        streetAddress="" setStreetAddress={noop} city="" setCity={noop} addrState="LA" setAddrState={noop}
        zipCode="" setZipCode={noop}
        dateNeeded="" setDateNeeded={noop}
        startTime="" setStartTime={noop}
        isFlexibleSchedule={false} setIsFlexibleSchedule={noop}
        specialRequirements="" setSpecialRequirements={noop}
        isRecurring={false} setIsRecurring={noop}
        recurrenceDays={[]} setRecurrenceDays={noop} recurrenceWeeks={4} setRecurrenceWeeks={noop}
        seriesSplitOk={false} setSeriesSplitOk={noop}
        isGroupJob={false} setIsGroupJob={noop} crewAllowed={crewAllowed} helpersNeeded="2" setHelpersNeeded={noop}
        budgetNum={60} logisticsComplete={false}
      />
    );
  }
  const fold = () => document.querySelector<HTMLElement>('[data-testid="post-job-more-options"]')!;

  it("JOB-516 a normal post's line names the crew", () => {
    render(<Host />);
    expect(fold().textContent).toContain(enPostJob["postJob.more.sub"]);
  });

  it("JOB-516 a no-crew post (rentals repair) says no crew in either language", () => {
    render(<Host crewAllowed={false} />);
    expect(fold().textContent).toContain("Optional: repeat it weekly, pets, access and parking notes.");
    expect(fold().textContent).not.toMatch(/crew/i);
    expect(enPostJob["postJob.more.subNoCrew"]).toBe("Optional: repeat it weekly, pets, access and parking notes.");
    expect(es["postJob.more.subNoCrew"]).toBe("Opcional: repetirlo cada semana, mascotas, notas de acceso y estacionamiento.");
  });
});

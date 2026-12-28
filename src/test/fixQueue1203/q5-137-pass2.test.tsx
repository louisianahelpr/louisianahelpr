/**
 * Fix queue 12-03, Q5-137 + Q5-134, review pass 2: the parts the first pass left out, drawn on screen.
 * FTU-0294 (a picked search match fills the empty title, drawn), FTU-0307 (the reorder line waits for a second photo), FTU-0296 (urgent row, pets by name, each row label opens its
 * screen), FTU-0437 (the review lines in Spanish), FTU-0401 (the More chip opens the fix form, in both languages).
 *
 * @mutate src/components/postjob/detailsSection/PhotoReorderGrid.tsx |       {imagePreviews.length >= 2 && ( |       {imagePreviews.length >= 1 && (
 * @mutate src/components/postjob/CheckoutGlanceCard.tsx |     ...(isUrgent ? [{ |     ...(false ? [{
 * @mutate src/components/postjob/CheckoutGlanceCard.tsx | value: names.length === petCount ? names.join(", ") : | value: false ? names.join(", ") :
 * @mutate src/components/postjob/CheckoutGlanceCard.tsx |         onClick={() => onEdit(screen)} |         onClick={() => undefined}
 * @mutate src/pages/post-job/CheckoutStepView.tsx |         onEditRow={(s) => { if (canPick(s)) pick(s); }} |         onEditRow={undefined}
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx |             onClick={openRevisionSheet} |             onClick={() => undefined}
 * @mutate src/pages/posts/postedJobCard/steps/YourReviewDialog.tsx | getLang() === "es" ? "es-US" : "en-US" | "en-US"
 * @mutate src/components/postjob/JobCategoryGroups.tsx |     if (fromSearch) setTitle?.(fromSearch); |     void fromSearch;
 * @mutate src/pages/jobs/appliedJobCard/HelperDoneBands.tsx | label={wordInLang("jw.seeYourReview", "See your review")} | label="See your review"
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { en } from "@/lib/i18n/en";
import type { Job } from "@/components/job-card/activityConstants";
import type { PosterStepCtx } from "@/pages/posts/postedJobCard/steps/posterStepContract";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { pinJobClock } from "@/test/helpers/pinJobClock";
import { openMore } from "@/test/helpers/openMore";

vi.mock("@/components/SuggestCategory", () => ({ SuggestCategory: () => null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(),
}));
vi.mock("@/components/PhotoProof", () => ({
  PhotoProofGroup: () => null,
  PhotoProofDialog: () => null,
  PhotoProofRequirementNote: () => null,
}));
vi.mock("@/integrations/supabase/client", () => {
  const result = { data: null, error: null };
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq", "order", "limit", "update", "insert"]) chain[m] = vi.fn(() => chain);
  chain.single = vi.fn(() => Promise.resolve(result));
  chain.maybeSingle = vi.fn(() => Promise.resolve(result));
  chain.then = (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res);
  return {
    supabase: {
      ...chain,
      channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() })),
      removeChannel: vi.fn(),
      rpc: vi.fn(() => Promise.resolve(result)),
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })) },
    },
  };
});

import PhotoReorderGrid from "@/components/postjob/detailsSection/PhotoReorderGrid";
import { CheckoutGlanceCard } from "@/components/postjob/CheckoutGlanceCard";
import { InProgressStep } from "@/pages/posts/postedJobCard/steps/InProgressStep";
import { notShownLine } from "@/pages/posts/postedJobCard/steps/YourReviewDialog";
import { JobCategoryGroups } from "@/components/postjob/JobCategoryGroups";

pinJobClock();

beforeAll(() => {
  Element.prototype.scrollTo = Element.prototype.scrollTo ?? (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const code = (path: string) => blankComments(readFileSync(path, "utf8"));

describe("FTU-0294: a match picked from the search fills the empty title", () => {
  const setup = (title: string) => {
    const props = { category: "", setCategory: vi.fn(), group: null, setGroup: vi.fn(), onPicked: vi.fn(), setTitle: vi.fn(), title };
    render(<JobCategoryGroups {...props} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  wash my   driveway " } });
    fireEvent.click(screen.getByRole("button", { name: "Pressure washing" }));
    return props;
  };

  it("empty title: what was typed becomes the title, and the tap still picks and goes on", () => {
    const p = setup("");
    expect(p.setCategory).toHaveBeenCalledWith("pressure_washing");
    expect(p.onPicked).toHaveBeenCalledTimes(1);
    expect(p.setTitle).toHaveBeenCalledWith("Wash my driveway");
  });

  it("a title already typed is left alone", () => {
    const p = setup("Clean the driveway");
    expect(p.setCategory).toHaveBeenCalledWith("pressure_washing");
    expect(p.setTitle).not.toHaveBeenCalled();
  });
});

describe("FTU-0307: the reorder line", () => {
  const grid = (n: number) =>
    render(
      <PhotoReorderGrid
        imagePreviews={Array.from({ length: n }, (_, i) => `https://x.test/p${i}.jpg`)}
        imageFiles={[]}
        onImageSelect={() => {}}
        onRemoveImage={() => {}}
        onReorderImages={() => {}}
        reducedMotion
      />,
    );

  it("one photo: nothing to drag, so no line; the cover badge stays", () => {
    const { container } = grid(1);
    expect(container.querySelector("[data-photo-reorder-hint]")).toBeNull();
    expect(container.textContent).toContain("Cover");
  });

  it("two photos: the line shows", () => {
    const { container } = grid(2);
    expect(container.querySelector("[data-photo-reorder-hint]")?.textContent).toBe("Drag to reorder. The first photo is your cover.");
  });
});

describe("FTU-0296: Review shows urgent and pets by name, and each row label opens its screen", () => {
  const card = (over: Partial<Parameters<typeof CheckoutGlanceCard>[0]> = {}) =>
    render(
      <CheckoutGlanceCard
        title="Walk my dog" category="pet_care" categoryLabel="Pet care" description="Two walks a day"
        streetAddress="1 Main St" city="Lafayette" addrState="LA" zipCode="70501" dateNeeded="2026-12-10"
        dateWindowEnd={null} startTime="09:00" isFlexibleSchedule={false} estimatedHours="1" isRecurring={false}
        whenDate="2026-12-10" recurrenceDays={[]} visitCount={1} seriesEndDate="" imagePreviews={[]}
        specialRequirements="Gate code at the side" {...over}
      />,
    );
  const row = (container: HTMLElement, key: string) => container.querySelector(`[data-glance-setting="${key}"]`);

  it("an urgent job gets an Urgent row; a plain one does not", () => {
    const urgent = card({ isUrgent: true });
    expect(row(urgent.container, "urgent")?.textContent).toBe("UrgentYes");
    cleanup();
    const plain = card();
    expect(row(plain.container, "urgent")).toBeNull();
  });

  it("pets show by name when known, and as a count when not", () => {
    const named = card({ petCount: 1, petNames: ["Biscuit"] });
    expect(row(named.container, "pets")?.textContent).toBe("PetsBiscuit");
    cleanup();
    const unknown = card({ petCount: 2, petNames: [] });
    expect(row(unknown.container, "pets")?.textContent).toBe("Pets2 pets");
  });

  it("each row label is a button that opens the screen that sets it", () => {
    const onEdit = vi.fn();
    const { container } = card({ isUrgent: true, credentialTier: 3, requirePhotoProof: true, crewSize: 3, petCount: 1, petNames: ["Biscuit"], onEdit });
    const edits = [...container.querySelectorAll<HTMLButtonElement>("[data-glance-edit]")];
    expect(edits.length).toBeGreaterThan(8);
    const opens = (name: string) => {
      onEdit.mockClear();
      fireEvent.click(screen.getByRole("button", { name }));
      return onEdit.mock.calls[0]?.[0];
    };
    expect(opens("Change Job")).toBe("details");
    expect(opens("Change Category")).toBe("groups");
    expect(opens("Change Location")).toBe("where");
    expect(opens("Change When")).toBe("where");
    expect(opens("Change Who can apply")).toBe("details");
    expect(opens("Change Photo proof")).toBe("details");
    expect(opens("Change Crew")).toBe("where");
    expect(opens("Change Pets")).toBe("where");
    expect(opens("Change Urgent")).toBe("price");
    expect(opens("Change Access and parking (only your Helpr sees this)")).toBe("where");
  });

  it("without onEdit the labels stay plain text", () => {
    const { container } = card({ isUrgent: true });
    expect(container.querySelector("[data-glance-edit]")).toBeNull();
  });

  it("Review hands the step-bar jump and the pets' names to the card", () => {
    const view = code("src/pages/post-job/CheckoutStepView.tsx");
    expect(view).toMatch(/onEditRow=\{\(s\) => \{ if \(canPick\(s\)\) pick\(s\); \}\}/);
    expect(view).toMatch(/petNames=\{petNames\}/);
    expect(code("src/components/postjob/CheckoutStep.tsx")).toMatch(/petNames, isUrgent \}\}[\s\S]{0,120}onEdit=\{onEditRow\}/);
  });

  it("Spanish words for the new rows", () => {
    expect(es["postJob.f.row.urgent"]).toBe("Urgente");
    expect(es["postJob.f.editRow"]).toBe("Cambiar {row}");
  });
});

describe("FTU-0437: when the review shows, in the member's language", () => {
  it("English stays as before", () => {
    expect(notShownLine("Andre", "2026-12-10T18:00:00Z")).toBe("Andre sees it once they review you, or on Thu, Dec 10.");
  });

  it("Spanish: the sentence and the day in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    const line = notShownLine("Andre", "2026-12-10T18:00:00Z");
    expect(line).toMatch(/^Andre la verá cuando le deje su reseña, o el /);
    expect(line).toMatch(/jue/);
    expect(line).not.toMatch(/Thu|Dec/);
    expect(notShownLine("su Helpr", null)).toBe("Todavía no se le muestra a su Helpr.");
  });

  it("the Helpr's chip and the fallback name are in both languages", () => {
    for (const k of ["jw.seeYourReview", "jw.seeYourReviewAria", "jw.posterFallback", "jp.review.notShownUntil", "jp.review.notShownYet", "jp.review.helprFallback"] as const) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
    }
    const bands = code("src/pages/jobs/appliedJobCard/HelperDoneBands.tsx");
    expect(bands).toMatch(/label=\{wordInLang\("jw\.seeYourReview", "See your review"\)\}/);
    expect(bands).toMatch(/fallbackName=\{wordInLang\("jw\.posterFallback", "the person who posted"\)\}/);
  });
});

describe("FTU-0401: the open card's More has Something's not right, and it opens the fix form", () => {
  const NOW = Date.now();
  const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const job = {
    id: "job-1", title: "Mow the lawn", status: "in_progress", date_needed: jobLocalDateISO(0), start_time: "09:00",
    estimated_hours: 2, budget: 100, helper_id: "helper-1", customer_id: "poster-1",
    helper_confirmed_at: ago(6), helper_on_the_way_at: ago(5), helper_arrived_at: ago(4),
    poster_confirmed_arrival_at: ago(4), poster_confirmed_working_at: ago(4),
    helper_completed_at: ago(1), poster_completed_at: null, proof_before_urls: [], proof_after_urls: [],
  } as unknown as Job;
  const ctx = (openRevisionSheet: () => void): PosterStepCtx => ({
    job, userId: "poster-1", helperNames: { "helper-1": "Hallie H." }, completedJobMeta: {},
    completingJobId: null, confirmingArrivalJobId: null, confirmingWorkingJobId: null, instantReleaseOn: false,
    navigate: vi.fn(), onBoost: vi.fn(), onEdit: vi.fn(), crewBooked: false, onCancel: vi.fn(), onComplete: vi.fn(),
    onNoShow: vi.fn(), onTip: vi.fn(), onReview: vi.fn(), onDispute: vi.fn(), onReport: vi.fn(), onViewDispute: vi.fn(),
    onConfirmArrival: vi.fn(), onConfirmWorking: vi.fn(), onActionComplete: vi.fn(),
    completionSheetOpen: false, setCompletionSheetOpen: vi.fn(), disputeActing: false,
    resolveConfirmOpen: false, setResolveConfirmOpen: vi.fn(), escalateConfirmOpen: false, setEscalateConfirmOpen: vi.fn(),
    escalateDispute: vi.fn(), resolveDisputeAndRelease: vi.fn(), openRevisionSheet,
  });
  const draw = (openRevisionSheet: () => void) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <InProgressStep {...ctx(openRevisionSheet)} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it("English: the chip is under More and its tap opens the sheet in revision mode", async () => {
    const open = vi.fn();
    draw(open);
    await openMore();
    const chip = screen.getByRole("button", { name: "Something's not right: ask your Helpr to fix it before you approve" });
    expect(chip.closest("[data-job-step-overflow-panel]")).not.toBeNull();
    await act(async () => { fireEvent.click(chip); });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("Spanish: the same chip in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    const open = vi.fn();
    draw(open);
    await openMore();
    const chip = screen.getByRole("button", { name: "Algo no está bien: pídale a su Helpr que lo arregle antes de aprobar" });
    expect(chip.textContent).toContain("Algo no está bien");
    await act(async () => { fireEvent.click(chip); });
    expect(open).toHaveBeenCalledTimes(1);
  });
});

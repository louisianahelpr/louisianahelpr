/**
 * Fix queue 1203, packet Q4-67 (Jobs: posting a job), the screen half. The edge half is q4-67.edge.test.ts; the
 * whole-form half (usePostJobForm) is q4-67-form.test.tsx; the dispute card is q4-67-dispute.test.tsx.
 *
 * JOB-061: the first screen's grid, shown while the column waits for its data (owner hold Q1654 P1), takes a tap: the
 * tile shows it pressed, and the tap runs through the ready grid's own handlers once the screen is ready.
 * JOB-050: a short ZIP, or one Louisiana doesn't have, is said under the ZIP and When and where can't go on.
 * FTU-0287: a guest's post reopened on Budget after sign-up offers the photos they were told to add later.
 *
 * @mutate src/pages/post-job/useQueuedEntryTap.ts |     h.setCategory(tap.category);\n    h.onPicked(); |     h.setCategory(tap.category);
 * @mutate src/pages/post-job/EntryChoice.tsx |       <div data-entry-waiting-grid="">{grid}</div> |       <div ref={(el) => el?.setAttribute("inert", "")} aria-hidden>{grid}</div>
 * @mutate src/pages/post-job/zipCheck.ts |   if (digits.length < 5) return "short"; |   if (digits.length < 4) return "short";
 * @mutate src/pages/post-job/FormStep.tsx |     else if (form.zipIssue && zipBlocks(form.zipIssue)) logisticsBlock = t("postJob.checkZip"); // JOB-050 |     else if (false) logisticsBlock = t("postJob.checkZip");
 * @mutate src/components/postjob/AddressBlock.tsx |         {zipWarning && <FieldError>{zipWarning}</FieldError>} |         {null}
 * @mutate src/pages/post-job/FormStep.tsx |           {form.resumeOffersPhotos && form.imagePreviews.length === 0 && ( |           {false && (
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useState } from "react";

vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => false,
  useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }),
}));
vi.mock("@/components/postjob/PriceGuidance", () => ({ PriceGuidanceCard: () => null }));
vi.mock("@/hooks/useHelprActivity", () => ({ useHelprActivity: () => ({ activity: null, loading: false }) }));
vi.mock("@/hooks/useMapKitJs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMapKitJs")>()),
  useMapKitJs: () => "missing-token" as const,
}));
vi.mock("@/components/SuggestCategory", () => ({ SuggestCategory: () => null }));

import { JobCategoryGroups } from "@/components/postjob/JobCategoryGroups";
import { useQueuedEntryTap, type EntryTapHandlers } from "@/pages/post-job/useQueuedEntryTap";
import { JOB_CATEGORY_GROUPS } from "@/lib/jobCategoryGroups";
import { zipBlocks, zipProblem, zipProblemWords } from "@/pages/post-job/zipCheck";
import { FormStep } from "@/pages/post-job/FormStep";
import { useJobDerived } from "@/pages/post-job/useJobDerived";
import type { usePostJobForm } from "@/pages/post-job/usePostJobForm";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { es } from "@/lib/i18n/es";
import { blankComments } from "../helpers/blankNonCode";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
if (!Element.prototype.scrollTo) Element.prototype.scrollTo = function scrollTo() {};
afterEach(cleanup);

// ── JOB-061 ──────────────────────────────────────────────────────────────────────────────────────────────────────
function Harness({ ready, live }: { ready: boolean; live: EntryTapHandlers }) {
  const [q, setQ] = useState("");
  const tap = useQueuedEntryTap(ready, live);
  const h = ready ? live : tap.waiting;
  return (
    <JobCategoryGroups
      category={ready ? "" : tap.pressedCategory ?? ""}
      setCategory={h.setCategory}
      setTitle={h.setTitle}
      group={null}
      setGroup={h.setGroup}
      onPicked={h.onPicked}
      query={q}
      setQuery={setQ}
    />
  );
}
const liveSpies = () => {
  const calls: string[] = [];
  const live: EntryTapHandlers = {
    setCategory: vi.fn((v: string) => { calls.push(`category:${v}`); }),
    setTitle: vi.fn((v: string) => { calls.push(`title:${v}`); }),
    setGroup: vi.fn((g) => { calls.push(`group:${g}`); }),
    onPicked: vi.fn(() => { calls.push("picked"); }),
  };
  return { live, calls };
};

describe("Q4-67 JOB-061: the first tap on the waiting grid counts", () => {
  const multi = JOB_CATEGORY_GROUPS.find((g) => g.items.length > 1)!;
  const single = JOB_CATEGORY_GROUPS.find((g) => g.items.length === 1)!;
  const tiles = (c: HTMLElement) => [...c.querySelectorAll<HTMLButtonElement>("[data-group-tile]")];

  it("JOB-061: a group tapped while the screen waits shows pressed, runs nothing, then opens the group once ready", () => {
    expect(JOB_CATEGORY_GROUPS.length).toBeGreaterThan(3); // inventory floor
    const { live, calls } = liveSpies();
    const { container, rerender } = render(<Harness ready={false} live={live} />);
    const tile = tiles(container)[JOB_CATEGORY_GROUPS.indexOf(multi)];
    fireEvent.click(tile);
    expect(calls).toEqual([]);
    expect(tiles(container)[JOB_CATEGORY_GROUPS.indexOf(multi)].getAttribute("aria-pressed")).toBe("true");
    rerender(<Harness ready live={live} />);
    expect(calls).toEqual([`group:${multi.id}`]);
    rerender(<Harness ready live={live} />);
    expect(calls, "a kept tap runs once").toEqual([`group:${multi.id}`]);
  });

  it("JOB-061: a one-category group (the category itself) replays as the ready grid's pick: category, then go on", () => {
    const { live, calls } = liveSpies();
    const { container, rerender } = render(<Harness ready={false} live={live} />);
    fireEvent.click(tiles(container)[JOB_CATEGORY_GROUPS.indexOf(single)]);
    expect(calls).toEqual([]);
    rerender(<Harness ready live={live} />);
    expect(calls).toEqual([`category:${single.items[0].value}`, "picked"]);
  });

  it("JOB-061: the search box takes typing while the screen waits, and a picked match carries the typed title", () => {
    const { live, calls } = liveSpies();
    const { container, rerender } = render(<Harness ready={false} live={live} />);
    const box = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    fireEvent.change(box, { target: { value: "mow the lawn" } });
    expect(box.value).toBe("mow the lawn");
    const match = screen.getAllByRole("button").find((b) => !b.hasAttribute("data-group-tile") && b.getAttribute("aria-pressed") !== null)!;
    fireEvent.click(match);
    expect(calls).toEqual([]);
    rerender(<Harness ready live={live} />);
    expect(calls[1]).toBe("picked");
    expect(calls[0]).toMatch(/^category:/);
    expect(calls[2]).toBe("title:Mow the lawn");
  });

  it("JOB-061: the waiting grid on Post a job is live (not inert), and the hold stays (owner Q1654 P1)", () => {
    const src = blankComments(read("src/pages/post-job/EntryChoice.tsx"));
    expect(src).not.toMatch(/setAttribute\("inert"/);
    expect(src).toContain("useQueuedEntryTap(entryReady, liveTap)");
    expect(src).toContain("const tapHandlers = entryReady ? liveTap : firstTap.waiting;");
    // The hold itself is untouched: the column still waits on every primary read.
    expect(src).toMatch(/if \(!entryReady\) \{/);
  });
});

// ── JOB-050 and FTU-0287: the form steps, rendered ───────────────────────────────────────────────────────────────
function tomorrowISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const FILLED = {
  budget: "60", isUrgent: false, urgentFee: "0", onboardingFeePaid: true, onboardingFeeCents: 0,
  category: "yard_work", title: "Mow the lawn", description: "Front and back.",
  streetAddress: "123 Main St", city: "Lafayette", addrState: "LA", zipCode: "70501",
  dateNeeded: tomorrowISO(), startTime: "09:00", isFlexibleSchedule: false, parish: "Lafayette",
};
function renderStep(over: Record<string, unknown>, page: number) {
  const zipBlocked = over.zipIssue ? zipBlocks(over.zipIssue as "short" | "unknown") : false;
  const { result } = renderHook(() => useJobDerived({ ...FILLED, ...over, zipBlocked } as Parameters<typeof useJobDerived>[0]));
  const noop = () => {};
  const setFormPage = vi.fn();
  const dismissResumePhotos = vi.fn();
  const form = {
    ...FILLED, ...result.current,
    setTitle: noop, setDescription: noop, setCategory: noop, imagePreviews: [], imageFiles: [], handleImageSelect: noop,
    removeImage: noop, reorderImages: noop, uploadProgressByIndex: {}, credentialTier: 0, setCredentialTier: noop,
    requirePhotoProof: false, setRequirePhotoProof: noop, scopeVideoPreviewUrl: null, handleVideoSelect: noop, clearVideo: noop,
    setStreetAddress: noop, setCity: noop, setAddrState: noop, setZipCode: noop, setDateNeeded: noop, setStartTime: noop,
    setIsFlexibleSchedule: noop, specialRequirements: "", setSpecialRequirements: noop, isRecurring: false, setIsRecurring: noop,
    recurrenceDays: [], setRecurrenceDays: noop, recurrenceWeeks: "1", setRecurrenceWeeks: noop, isGroupJob: false,
    setIsGroupJob: noop, helpersNeeded: "1", setHelpersNeeded: noop, selectedPetIds: [], togglePet: noop,
    includeMaterials: false, setIncludeMaterials: noop, materialsNote: "", setMaterialsNote: noop, setBudget: noop,
    setIsUrgent: noop, setUrgentFee: noop, customUrgentFee: "", setCustomUrgentFee: noop, offerToHelperId: null,
    offerToHelperName: null, clearOffer: noop, offerResponseHours: 24, setOfferResponseHours: noop, openJobCount: 0,
    formPage: page, setFormPage, setQuoteReview: noop, handleReview: noop, isGuest: false, finishAsGuest: noop,
    dismissResumePhotos,
    // The hook's own derivation (usePostJobForm: zipWarning from zipIssue and the ZIP typed).
    zipWarning: over.zipIssue ? zipProblemWords(over.zipIssue as "short" | "unknown", String(over.zipCode ?? FILLED.zipCode)) : null,
    ...over,
  } as unknown as ReturnType<typeof usePostJobForm>;
  render(<FormStep form={form} />);
  return { setFormPage, dismissResumePhotos, logisticsComplete: result.current.logisticsComplete };
}

describe("Q4-67 JOB-050: a ZIP Louisiana doesn't have is told on When and where", () => {
  it("JOB-050: the ZIP rule: short always stops; unknown stops a person (a test session only sees the warning)", () => {
    expect(zipProblem("", null)).toBeNull();
    expect(zipProblem("7050", null)).toBe("short");
    expect(zipProblem("70501", null)).toBeNull();
    expect(zipProblem("70999", "70999")).toBe("unknown");
    expect(zipProblem("70501-1234", null)).toBeNull();
    expect(zipProblem("70501", "70999"), "an answer for another ZIP is stale").toBeNull();
    expect(zipBlocks("short")).toBe(true);
    expect(zipBlocks("unknown")).toBe(true);
    expect(zipBlocks(null)).toBe(false);
    expect(zipProblemWords("unknown", "70999")).toBe("We don't know ZIP 70999 in Louisiana. Check it, or pick your address from the list.");
  });

  it("JOB-050: an unknown ZIP: the warning under the ZIP, the step is not complete, and Continue says to check it", () => {
    const { logisticsComplete } = renderStep({ zipCode: "70999", zipIssue: "unknown" }, 3);
    expect(logisticsComplete).toBe(false);
    expect(screen.getByText("We don't know ZIP 70999 in Louisiana. Check it, or pick your address from the list.")).toBeTruthy();
    const next = screen.getByRole("button", { name: /Check the ZIP to continue/ });
    expect(next).toBeDisabled();
  });

  it("JOB-050: a 4-digit ZIP asks for 5 digits", () => {
    renderStep({ zipCode: "7050", zipIssue: "short" }, 3);
    expect(screen.getByText("Enter the 5-digit ZIP.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Check the ZIP to continue/ })).toBeDisabled();
  });

  it("JOB-050 control: a Louisiana ZIP goes on as before, with no warning", () => {
    const { logisticsComplete } = renderStep({ zipIssue: null }, 3);
    expect(logisticsComplete).toBe(true);
    expect(screen.queryByText(/We don't know ZIP/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Continue$/ })).toBeEnabled();
  });

  it("JOB-050: the parish lookup keeps its status, and Review refuses the same ZIP (source wiring)", () => {
    const effects = blankComments(read("src/pages/post-job/useJobFormEffects.ts"));
    expect(effects).toContain("resolveParishByZip(cleaned).then((r) => {");
    expect(effects).toContain('setZipNotFound?.(r.status === "unknown-zip" ? r.zip : null);');
    expect(effects).not.toContain("lookupParishByZip(");
    const submit = blankComments(read("src/pages/post-job/useJobSubmit.ts"));
    expect(submit).toContain('if (zipIssue && zipBlocks(zipIssue)) { toast.error(zipProblemWords(zipIssue, zipCode)); scrollToField("zipCode"); return; }');
  });

  it("JOB-050: every new word is in English and Spanish", () => {
    for (const k of ["postJob.zip.unknown", "postJob.zip.short", "postJob.checkZip"] as const) {
      expect(enPostJob[k], k).toBeTruthy();
      expect((es as Record<string, string>)[k], k).toBeTruthy();
    }
    expect((es as Record<string, string>)["postJob.zip.unknown"]).toContain("{zip}");
  });
});

describe("Q4-67 FTU-0287: a resumed guest post offers the photos on Budget", () => {
  it("FTU-0287: Budget shows the card; Add photos goes back to Details and opens the photos", () => {
    const { setFormPage, dismissResumePhotos } = renderStep({ resumeOffersPhotos: true }, 4);
    expect(screen.getByText("Your post is saved. Want to add photos?")).toBeTruthy();
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Add photos" })); });
    expect(setFormPage).toHaveBeenCalledWith(2);
    expect(dismissResumePhotos).toHaveBeenCalled();
    // The photos fold on Details is open (OptionalExtras' data-open).
    const fold = document.querySelector('[data-testid="post-job-extras"]');
    expect(fold?.hasAttribute("data-open")).toBe(true);
  });

  it("FTU-0287: Skip hides it", () => {
    const { dismissResumePhotos, setFormPage } = renderStep({ resumeOffersPhotos: true }, 4);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(dismissResumePhotos).toHaveBeenCalled();
    expect(setFormPage).not.toHaveBeenCalled();
  });

  it("FTU-0287 control: no card on an ordinary Budget, and none once the post has photos", () => {
    renderStep({ resumeOffersPhotos: false }, 4);
    expect(screen.queryByText("Your post is saved. Want to add photos?")).toBeNull();
    cleanup();
    renderStep({ resumeOffersPhotos: true, imagePreviews: ["blob:x"] }, 4);
    expect(screen.queryByText("Your post is saved. Want to add photos?")).toBeNull();
  });

  it("FTU-0287: every new word is in English and Spanish", () => {
    for (const k of ["postJob.resume.photosTitle", "postJob.resume.photosBody", "postJob.resume.addPhotos", "postJob.resume.skip"] as const) {
      expect(enPostJob[k], k).toBeTruthy();
      expect((es as Record<string, string>)[k], k).toBeTruthy();
    }
  });
});

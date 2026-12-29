import { useRef, useState } from "react";
import { townNamedIn } from "@/lib/louisianaCities";
import { track } from "@/lib/analytics";
import type { AiGeneratedJob } from "@/components/postjob/AiJobBuilder";
import type { SampleJob } from "@/data/sampleJobs";
import type { JobDraft } from "@/hooks/useDraftJob";
import type { Step } from "./postJobFormTypes";
import { parseLocationIntoFields } from "./postJobFormHelpers";
import { aiDayToDate, aiRepeat, aiStartTime } from "./aiJobDay";
import { todayYmd } from "@/lib/jobDate";
import { readDraftExtras, type PostTaxKind } from "./draftExtras";
import type { QuoteWindowHours } from "@/lib/quotes/api";
import { fetchOfferHelperName } from "./offerHelperName";
import { clearPrefillMarks } from "./prefillOnce";
import type { DraftGuard } from "./draftGuard";

/**
 * useJobEntry — owns the "populate the form from an external source"
 * operations: AI-builder apply, the entry-landing choices (start fresh /
 * load draft / use template), template pre-fill, draft restore, and the
 * direct-offer clear. Pure structural extraction from usePostJobForm; the
 * field setters and draft are passed in so the parent stays the single
 * source of truth. Behavior is unchanged.
 */
export interface UseJobEntryParams {
  draft: JobDraft;
  hasDraft: boolean;
  setStep: (s: Step) => void;
  setDraftConsumed: (v: boolean) => void;
  setTitle: (v: string) => void;
  setDescription: (v: string) => void;
  setCategory: (v: string) => void;
  setStreetAddress: (v: string) => void;
  setCity: (v: string) => void;
  setAddrState: (v: string) => void;
  setZipCode: (v: string) => void;
  setDateNeeded: (v: string) => void;
  setStartTime: (v: string) => void;
  setEstimatedHours: (v: string) => void;
  setBudget: (v: string) => void;
  setSpecialRequirements: (v: string) => void;
  setIsRecurring: (v: boolean) => void;
  setRecurrenceInterval: (v: string) => void;
  setRecurrenceEndDate: (v: string) => void;
  setIsGroupJob: (v: boolean) => void;
  setHelpersNeeded: (v: string) => void;
  setOfferToHelperId: (v: string | null) => void;
  setOfferToHelperName: (v: string) => void;
  setIsFlexibleSchedule: (v: boolean) => void;
  /** Q2408: the "Any time this week" window's last day. */
  setDateWindowEnd?: (v: string | null) => void;
  setIsUrgent: (v: boolean) => void;
  setUrgentFee: (v: string) => void;
  setCredentialTier: (v: number) => void;
  setIncludeMaterials: (v: boolean) => void;
  setMaterialsNote: (v: string) => void;
  /** Clears the form state this hook does not own (photos, video, pets, series days). */
  resetOtherFields?: () => void;
  /** The town on the poster's profile, the form's own first guess for the city. */
  homeTown?: string;
  /** JOB-047: the answers a draft used to lose (tax answer, pets, photo proof, repeat days, offer window). */
  setTaxKind?: (v: PostTaxKind | null) => void;
  setSelectedPetIds?: (v: string[]) => void;
  /** The poster's own photo-proof choice (marks it touched, so the category default does not move it back). */
  setRequirePhotoProof?: (v: boolean) => void;
  setRecurrenceDays?: (v: number[]) => void;
  setRecurrenceWeeks?: (v: number) => void;
  setSeriesSplitOk?: (v: boolean) => void;
  setOfferResponseHours?: (v: number) => void;
  setPriceMode?: (v: "price" | "quotes") => void;
  setQuoteWindowHours?: (v: QuoteWindowHours) => void;
  /** W-DRAFT: whether the form is the saved draft, and the words a template put in it (draftGuard.ts). */
  draftGuard?: { current: DraftGuard };
  /** JOB-092: the town the AI-built job's words name (When and where offers it over the last job's address). */
  setAiTown?: (v: string | null) => void;
}

export function useJobEntry(params: UseJobEntryParams) {
  const {
    draft,
    // `hasDraft` is intentionally NOT destructured here any more — startFresh
    // stopped branching on it when the confirm-toast was removed. It is still
    // part of UseJobEntryParams and still drives EntryChoice's "Pick up your
    // draft" card via `form.hasDraft`.
    setStep,
    setDraftConsumed,
    setTitle,
    setDescription,
    setCategory,
    setStreetAddress,
    setCity,
    setAddrState,
    setZipCode,
    setDateNeeded,
    setStartTime,
    setEstimatedHours,
    setBudget,
    setSpecialRequirements,
    setIsRecurring,
    setRecurrenceInterval,
    setRecurrenceEndDate,
    setIsGroupJob,
    setHelpersNeeded,
    setOfferToHelperId,
    setOfferToHelperName,
    setIsFlexibleSchedule,
    setDateWindowEnd,
    setIsUrgent,
    setUrgentFee,
    setCredentialTier,
    setIncludeMaterials,
    setMaterialsNote,
    resetOtherFields,
    setTaxKind,
    setSelectedPetIds,
    setRequirePhotoProof,
    setRecurrenceDays,
    setRecurrenceWeeks,
    setSeriesSplitOk,
    setOfferResponseHours,
    setPriceMode,
    setQuoteWindowHours,
  } = params;

  // JOB-057: what filled the form from outside (a draft, a template, the AI builder). "Start fresh" clears those
  // fields; text the poster typed on a fresh start and backed up to change the category stays.
  // JPO-02: "link" is any address that fills the form: Repost, Book again, a turnover, a repair, a moving day.
  const prefilledFrom = useRef<"draft" | "template" | "ai" | "link" | null>(null);
  // JOB-047: the offer a draft's name read is for. Cleared with the offer, so a name that lands after Start fresh
  // (or a template) never comes back on a form with no offer.
  const namingOffer = useRef<string | null>(null);
  /** JPO-26: the AI builder turned Repeats on for this job. */
  const [aiRepeats, setAiRepeats] = useState(false);

  // Apply AI-generated fields to the form. Pure assignment — caller
  // can revise anything before submit. Empty strings/zero values are
  // preserved so a generated "" doesn't blow away existing user input
  // unless the AI returned a real value.
  const applyAiJob = (data: AiGeneratedJob) => {
    // JPO-02: a job described after a repost, a draft or a template is a new job: nothing of the other one stays.
    if (prefilledFrom.current) resetJobFields();
    if (data.title) setTitle(data.title);
    if (data.description) setDescription(data.description);
    if (data.category) setCategory(data.category);
    if (data.estimated_hours !== undefined) setEstimatedHours(String(data.estimated_hours));
    // JOB-064: only a price the poster named. The model's own range is a guess (owner 10-08: no suggested
    // prices), so the price stays empty and the measured fair-price card offers "Start at $X".
    const budgetCandidate = data.budget_max ?? data.budget_min;
    if (data.price_stated && budgetCandidate !== undefined) setBudget(String(budgetCandidate));
    if (data.special_requirements) setSpecialRequirements(data.special_requirements);
    if (data.is_group_job) {
      setIsGroupJob(true);
      if (data.helpers_needed !== undefined) setHelpersNeeded(String(data.helpers_needed));
    }
    // A2-C25: the day and start time the poster asked for ("Saturday morning around 9").
    const day = aiDayToDate(data.preferred_day, todayYmd());
    if (day) setDateNeeded(day);
    const time = aiStartTime(data.start_time);
    if (time) {
      setStartTime(time);
      setIsFlexibleSchedule(false);
    }
    // JPO-26: "every Tuesday for 6 weeks" turns Repeats on. FormStep says so on Details (aiRepeats), since the schedule sits folded under More options.
    const repeat = aiRepeat(data, todayYmd());
    if (repeat) {
      setIsGroupJob(false);
      setIsRecurring(true);
      if (repeat.days.length > 0) setRecurrenceDays?.(repeat.days);
      if (repeat.weeks) setRecurrenceWeeks?.(repeat.weeks);
      if (repeat.firstDay) setDateNeeded(repeat.firstDay);
    }
    setAiRepeats(!!repeat);
    // JOB-092: "...in Broussard" names the place; When and where uses that town, not the last job's address.
    params.setAiTown?.(townNamedIn(`${data.title ?? ""} ${data.description ?? ""}`));
    prefilledFrom.current = "ai";
  };

  // Restores a previously-saved draft into the form fields.
  const loadDraft = () => {
    setTitle(draft.title); setDescription(draft.description);
    setCategory(draft.category);
    // JPO-03: the fields as they were typed; an older draft has only the one string.
    const place = { city: "", addrState: "LA", zipCode: "", ...(draft.address ?? parseLocationIntoFields(draft.location)) };
    setStreetAddress(place.streetAddress);
    setCity(place.city);
    setAddrState(place.addrState);
    setZipCode(place.zipCode);
    setDateNeeded(draft.dateNeeded); setStartTime(draft.startTime);
    setEstimatedHours(draft.estimatedHours); setBudget(draft.budget);
    setSpecialRequirements(draft.specialRequirements);
    setIsRecurring(draft.isRecurring); setRecurrenceInterval(draft.recurrenceInterval);
    setRecurrenceEndDate(draft.recurrenceEndDate);
    // JPO-01: a field an older draft does not carry goes back to its default, never to what the form held before.
    setIsFlexibleSchedule(draft.isFlexibleSchedule ?? false);
    setDateWindowEnd?.(draft.dateWindowEnd ?? null);
    setIsUrgent(draft.isUrgent ?? false);
    setUrgentFee(draft.urgentFee ?? "5");
    setIsGroupJob(draft.isGroupJob ?? false);
    setHelpersNeeded(draft.helpersNeeded ?? "2");
    setCredentialTier(draft.credentialTier ?? 0);
    // A draft saved before bidding was removed may still carry pricingMode /
    // bidCeiling / bidDeadline / bidsSealed. They are read and discarded — the
    // job it restores into is a plain set-price job.
    setIncludeMaterials(draft.includeMaterials ?? false);
    setMaterialsNote(draft.materialsNote ?? "");
    setOfferToHelperId(draft.offerToHelperId ?? null);
    if (!draft.offerToHelperId) setOfferToHelperName("");
    // JOB-047: every value is checked on read (readDraftExtras), and set after setIsRecurring, whose own seeding
    // reads a date that is not restored yet.
    const extras = readDraftExtras(draft, draft.category);
    setTaxKind?.(extras.taxKind);
    setSelectedPetIds?.(extras.selectedPetIds ?? []);
    if (extras.requirePhotoProof !== undefined) setRequirePhotoProof?.(extras.requirePhotoProof);
    // No days saved on a repeating draft: the day it starts on stays seeded (setIsRecurring above).
    if (extras.recurrenceDays || !draft.isRecurring) setRecurrenceDays?.(extras.recurrenceDays ?? []);
    setRecurrenceWeeks?.(extras.recurrenceWeeks ?? 4);
    setSeriesSplitOk?.(extras.seriesSplitOk ?? false);
    if (extras.offerResponseHours !== undefined) setOfferResponseHours?.(extras.offerResponseHours);
    if (extras.priceMode) setPriceMode?.(extras.priceMode);
    if (extras.quoteWindowHours) setQuoteWindowHours?.(extras.quoteWindowHours);
    // The offer's name, so the banner says who it goes to (not "this Helpr").
    const offerId = draft.offerToHelperId;
    if (offerId) {
      namingOffer.current = offerId;
      void fetchOfferHelperName(offerId).then((name) => { if (name && namingOffer.current === offerId) setOfferToHelperName(name); });
    }

    setDraftConsumed(true);
    if (params.draftGuard?.current) params.draftGuard.current.holdsIt = true;
    prefilledFrom.current = "draft";
  };

  /** Every field back to a new job's defaults, except the poster's address (and the category when kept). */
  const resetJobFields = (keepCategory = false, keepOffer = false) => {
    // JPO-02: a link's address (a repost's, a repair's) is that job's place, not the poster's usual one.
    if (prefilledFrom.current === "link") clearAddress();
    setTitle(""); setDescription(""); if (!keepCategory) setCategory("");
    setDateNeeded(""); setStartTime(""); setEstimatedHours(""); setBudget("");
    setSpecialRequirements("");
    setIsRecurring(false); setRecurrenceInterval("weekly"); setRecurrenceEndDate("");
    setIsGroupJob(false); setHelpersNeeded("2");
    if (!keepOffer) { setOfferToHelperId(null); setOfferToHelperName(""); namingOffer.current = null; }
    setIsFlexibleSchedule(false); setDateWindowEnd?.(null); setIsUrgent(false); setUrgentFee("5");
    setCredentialTier(0); setIncludeMaterials(false); setMaterialsNote("");
    prefilledFrom.current = null;
    if (params.draftGuard) params.draftGuard.current = { holdsIt: false, template: null };
    params.setAiTown?.(null);
    setAiRepeats(false);
    resetOtherFields?.();
  };

  /**
   * JPO-01/JPO-02: an address (Repost, Book again, a turnover, ...) is about to fill the form with ANOTHER job. The
   * fields it does not set used to keep the last job's: its gate code, materials note, price or urgent bonus, on a
   * different house. Everything goes first, address and photos included. `offer` is the Helpr the same address names,
   * whose offer was set a moment ago and stays.
   */
  const startFromLink = ({ keepsOffer = false }: { keepsOffer?: boolean } = {}) => {
    resetJobFields(false, keepsOffer);
    clearAddress();
    // A reload of a link opens the saved draft as that link's job (JOB-063), so a link's job is always kept in it.
    if (params.draftGuard?.current) params.draftGuard.current.holdsIt = true;
    prefilledFrom.current = "link";
  };
  const clearAddress = () => { setStreetAddress(""); setCity(params.homeTown ?? ""); setAddrState("LA"); setZipCode(""); };

  // ── Entry-landing choices ──────────────────────────────────────────────
  // The entry screen offers three ways into the form so the page no longer
  // dumps the full multi-step form on the user at once.

  /**
   * "Start fresh" — an empty form.
   *
   * This used to intercept with a toast ("You have an unfinished draft …
   * Starting fresh will overwrite it as you type") carrying its own "Start
   * fresh" action, so the user had to press Start fresh TWICE: once on the
   * card, once in the toast. The guard was well-intentioned — the debounced
   * autosave does overwrite the draft on the first keystroke — but it was the
   * wrong shape for it:
   *
   *   - It re-asked a question the screen had already asked. The entry step
   *     shows "Start fresh" and "Pick up your draft" as two cards, side by
   *     side. Choosing one over the other IS the informed choice.
   *   - Tapping the primary action appeared to do nothing, because the real
   *     control had moved to a floating toast in the opposite corner.
   *   - It overlaid the FAB and the bottom nav.
   *
   * The draft is still recoverable right up until the user types, because the
   * "Pick up your draft" card stays on the entry screen. If losing it silently
   * later proves to be a real problem, the fix is to stop the autosave from
   * clobbering a named draft — not to re-add a confirmation on top of a choice
   * the user already made.
   */
  /** Review N9: the form holds the kept draft, brought back: posting it replaces the job that draft was sent to pay for. */
  const holdsKeptDraft = () => prefilledFrom.current === "draft";

  const startFresh = ({ keepCategory = true }: { keepCategory?: boolean } = {}) => {
    track("post_job_entry_choice", { choice: "start_fresh" });
    clearPrefillMarks(); // JOB-063: a reload after Start fresh never reopens an older draft for a link
    // A category tile sets the category just before this call (JobCategoryGroups pick), so it stays. A group tile
    // (keepCategory: false) has not picked one yet, so a prefilled draft's old category is cleared with the rest.
    // Nothing prefilled: the category and what the poster typed stay (they backed up to change the category).
    if (prefilledFrom.current) resetJobFields(keepCategory);
    setStep("form");
  };

  /**
   * "Load draft" — restore the saved draft, then enter the form. Answers whether the draft names a
   * category: the entry screen then opens it at Details (F25: it re-asked the category), as a
   * template and the AI builder do. A draft saved before a category was picked starts at screen 1.
   */
  const loadDraftAndContinue = (): boolean => {
    track("post_job_entry_choice", { choice: "load_draft" });
    loadDraft();
    setStep("form");
    return !!draft.category;
  };

  /**
   * "Use a template" — enter the form. When a specific template is passed
   * (from the entry screen's template cards) it's applied here so the user
   * lands on a pre-filled form.
   */
  const useTemplate = (apply?: () => void) => {
    track("post_job_entry_choice", { choice: "use_template" });
    apply?.();
    setStep("form");
  };

  /**
   * Pre-fills the form from a sample-job template, so a template picked on
   * the entry screen lands the user on an identical pre-filled form.
   */
  // A seasonal template (src/data/seasonalJobs.ts, Q2016) has no price field at all; every template is read the same.
  const applyTemplateFields = (sample: Pick<SampleJob, "id" | "category" | "title" | "description" | "typical_duration_minutes">) => {
    // Owner, 2026-10-21: a template starts a NEW job. Everything from an earlier job or draft goes
    // first (title, description, category, photos, price, urgent, crew, schedule, offer); only the
    // poster's address stays. Then the template's own fields.
    resetJobFields();
    setCategory(sample.category);
    setTitle(sample.title);
    setDescription(sample.description);
    // Owner, 2026-10-21: a template leaves the price EMPTY. Its typical_price is a number typed into
    // src/data/sampleJobs.ts, not one measured from jobs (truth rule), so the poster names their own.
    setBudget("");
    // estimatedHours is stored as a stringified hours number, not minutes.
    setEstimatedHours((sample.typical_duration_minutes / 60).toString());
    if (params.draftGuard?.current) params.draftGuard.current.template = { title: sample.title, description: sample.description };
    prefilledFrom.current = "template";
    track("sample_job_template_selected", { template_id: sample.id });
  };

  const clearOffer = () => {
    setOfferToHelperId(null);
    setOfferToHelperName("");
    namingOffer.current = null;
  };

  return {
    aiRepeats,
    applyAiJob,
    loadDraft,
    startFresh,
    loadDraftAndContinue,
    holdsKeptDraft,
    useTemplate,
    applyTemplateFields,
    clearOffer,
    startFromLink,
  };
}

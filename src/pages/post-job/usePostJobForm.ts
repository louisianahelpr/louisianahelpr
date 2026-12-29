import { FINISH_POST_PARAM, isFinishLink, prefillJobId, useOpenReviewWhenFinishLoaded } from "./finishPostLink";
import { fetchOfferHelperName } from "./offerHelperName";
import { readKeptMedia } from "./unpaidPost";
import { loginUrlFor } from "@/lib/jobIntent";
import { wordInLang } from "@/lib/i18n/inLang";
import { endPrefillFirstMount, wasPrefilled } from "./prefillOnce";
import { zipBlocks, zipProblem, zipProblemWords } from "./zipCheck";
import { useFeature } from "@/hooks/useFeature";
import { useCheckoutPage } from "@/components/payments/useCheckoutPage";
import { asksForEmbeddedCheckout } from "@/lib/payments/checkoutPage";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { notesContactLeak } from "@/lib/contactLeakField";
import { track } from "@/lib/analytics";
import { guestPostSignupUrl, wantsDraftResume } from "@/lib/guestPostDraft";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { taxKindFor } from "@/lib/salesTax";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { KEPT_POST, useDeclutterIntent } from "./useDeclutterIntent";
import { DRAFT_CHECKOUT_JOB_KEY, useDraftJob } from "@/hooks/useDraftJob";
import { safeStorage } from "@/lib/safeStorage";
import { defaultRequirePhotoProof } from "@/lib/photoProofDefaults";
import { DEFAULT_OFFER_RESPONSE_HOURS } from "@/lib/offerResponseWindow";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { formatName } from "@/lib/utils";
import type { EntryPanel, Step } from "./postJobFormTypes";
import { JOB_CATEGORY_GROUPS, jobCategoryGroupOf, type JobCategoryGroupId } from "@/lib/jobCategoryGroups";
import { useJobMediaUpload } from "./useJobMediaUpload";
import { POST_JOB_COOLDOWN_KEY, useJobSubmit } from "./useJobSubmit";
import { useJobEntry } from "./useJobEntry";
import { useJobDerived } from "./useJobDerived";
import { useJobFormEffects } from "./useJobFormEffects";
import { giftCardIdToSend, usePostJobGiftCard } from "./usePostJobGiftCard";
import { expireCancelledCheckout, readCheckoutCancelReturn } from "./checkoutCancelReturn";
import { useSavedJobAddress } from "./useSavedJobAddress";
import type { DonationPartner } from "./donationLine";
import { useHaulAwayPrefill } from "./useHaulAwayPrefill";
import { postScreenDepth, usePostStepHistory } from "./usePostStepHistory";
import { hasInAppHistory } from "@/lib/inAppHistory";
import { SELL_FOR_ME_PARAM } from "@/lib/declutter/sellForMe";
import { MOVING_DAY_PARAM } from "@/lib/declutter/movingDayJob";
import { prefillOpensDetails } from "./usePrefillOpensDetails";
import { prefillOpensWhen } from "@/lib/bookAgain";
import { DEFAULT_QUOTE_WINDOW, type QuoteWindowHours } from "@/lib/quotes/api";
import type { PriceMode } from "@/components/quotes/PostJobQuoteChoice";
import { keepsOlderDraft, type DraftGuard } from "./draftGuard";
import { MATCHMAKER_PARAM } from "@/lib/matchmakerLink";
import { useRecentPostedJobs, usePostedBefore } from "@/hooks/useRecentPostedJobs";

export type { Step } from "./postJobFormTypes";

/**
 * usePostJobForm — owns all of the Post-a-Task form state, side effects,
 * validation, draft autosave, image upload, and the submit/payment flow.
 *
 * This is a pure structural extraction from PostJob.tsx: behavior is
 * unchanged. The PostJob page component consumes this hook and renders.
 */
export function usePostJobForm() {
  const navigate = useNavigate();
  const { profile, user, isLoading: authLoading } = useCurrentUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const { draft, hasDraft, draftLoaded, saveDraft: saveAnyDraft, flushDraft: flushAnyDraft, clearDraft: clearAnyDraft } = useDraftJob();
  /** JOB-083: throw away the kept draft (device and account, so no 'Finish your job post?' reminder), with Undo. */
  const discardDraft = useCallback((undo: { done: string; undo: string }) => {
    const kept = draft;
    clearAnyDraft();
    toast(undo.done, {
      action: { label: undo.undo, onClick: () => { saveAnyDraft(kept); flushAnyDraft(); } },
    });
  }, [draft, clearAnyDraft, saveAnyDraft, flushAnyDraft]);
  // A Declutter haul-away or "Add a Helpr" job is never saved as a draft: a
  // draft cannot carry its items or its order, so a job posted again from it
  // would be paid with no link to them (lh-money-escrow review 2026-10-16;
  // lander's merge review 2026-10-17). The seller books again from My
  // listings, the buyer from the order card.
  // Read once per mount (Q1963): tapping Post drops the link from the URL but not the form.
  const { noDraft: linkNoDraft, declutterOrderId: linkOrderId } = useDeclutterIntent(searchParams);
  // JOB-063: this tab already filled the form from this link (read once per mount). Until the kept draft is known
  // the prefill waits; with one, the draft opens (the edits) instead; with none, the link fills the form again.
  const [prefilledBefore] = useState(() => wasPrefilled(searchParams));
  const skipPrefill = prefilledBefore && (!draftLoaded || hasDraft);
  // A later Post a job screen in this page load is an SPA visit, never a reload of the link (prefillOnce.ts).
  useEffect(() => endPrefillFirstMount, []);
  // FTU-0306: the step header says "Saved" once this visit's autosave has written the draft (nothing said it before).
  const [draftSavedThisVisit, setDraftSavedThisVisit] = useState(false);
  /** JPO-19: the Declutter items or order of the kept post a finish link opened, tied to it on the server. */
  const [keptLinks, setKeptLinks] = useState<{ jobId: string; itemIds: string[]; orderId: string | null } | null>(null);
  const noDraft = linkNoDraft || !!keptLinks;
  const [saving, setSaving] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  // Preflight open-job count — checked at mount so the user learns
  // about the 5-job cap before filling the entire form.
  const [openJobCount, setOpenJobCount] = useState<number | null>(null);
  // Deep-link arrivals (one-tap rebook, direct offer to a saved helpr) come
  // in with the intent already chosen, so they skip the entry landing and
  // drop straight into the pre-filled form. Everyone else sees the
  // start-fresh / draft / template choice first, which declutters the page.
  // Q768: an imported STR turnover (`turnover`) arrives pre-filled the same way.
  // A Declutter haul-away (`haulAway`, docs/specs/declutter-haul-away.md) too,
  // and so does a Declutter "Add a Helpr" tap (`declutterOrder`, setupHelpr.ts).
  // Rentals S1: an approved maintenance request (`maintenance`) too, and
  // Declutter's "Sell it for me" (`sellForMe`, src/lib/declutter/sellForMe.ts), and the moving sale's
  // "Hire a Helpr for moving day" (`movingDay`, src/lib/declutter/movingDayJob.ts).
  const skipEntry = !!(searchParams.get(SELL_FOR_ME_PARAM) || searchParams.get("rebook") || searchParams.get(FINISH_POST_PARAM) || searchParams.get("offerTo") || searchParams.get("declutterOrder") || searchParams.get("maintenance") || searchParams.get("turnover") || searchParams.get("haulAway") || searchParams.get(MATCHMAKER_PARAM) || searchParams.get(MOVING_DAY_PARAM));
  // W-DRAFT (walk 12-29): one tap on a category or a template wiped the saved draft, because the autosave wrote the new,
  // still empty form over it. The draft on this account stays until the new job has words of the poster's own.
  const draftGuard = useRef<DraftGuard>({ holdsIt: skipEntry, template: null });
  const saveDraft = useCallback<typeof saveAnyDraft>((d) => {
    if (noDraft || keepsOlderDraft(draftGuard.current, d, !draftLoaded || hasDraft)) return;
    draftGuard.current.holdsIt = true;
    saveAnyDraft(d);
    setDraftSavedThisVisit(true);
  }, [noDraft, saveAnyDraft, draftLoaded, hasDraft]);
  const flushDraft = useCallback(() => { if (!noDraft) flushAnyDraft(); }, [noDraft, flushAnyDraft]);
  const [step, setStep] = useState<Step>(skipEntry ? "form" : "entry");
  // Which form PAGE is showing: 1 the groups / a group's categories (screens 2-3 of 7), 2 Details (4),
  // 3 Price (5), 4 When and where (6); Review (7) is the checkout step. Numbers: postJobScreens.ts.
  const [formPage, setFormPage] = useState(1);
  // Step 0's chosen way to start, shown in place of the four cards (owner 2026-10-21: "tapping goes
  // straight on"). `?start=ai` (the create sheet's "Or just describe the job") opens the AI builder.
  const [entryPanel, setEntryPanel] = useState<EntryPanel | null>(() =>
    searchParams.get("start") === "ai" ? "ai" : null,
  );
  // Screen 1b: the group whose categories are showing (owner 2026-10-21: 8 groups first, a tap opens
  // that group's categories, a category tap goes on to Details).
  const [categoryGroup, setCategoryGroup] = useState<JobCategoryGroupId | null>(null);
  // "Set a price" or "Get quotes" (screen 5) and the quote window, kept here so Review (screen 7, another step)
  // reads them; `quoteReview` = Review was opened from Get quotes, so it asks for quotes, never pays (A2-C32).
  // V-124 (audit 12-03): Posts' "Ask for quotes" opens the form with Get quotes already picked (?price=quotes).
  const linkPriceMode = (): PriceMode => (searchParams.get("price") === "quotes" ? "quotes" : "price");
  const [priceMode, setPriceMode] = useState<PriceMode>(linkPriceMode);
  const [quoteWindowHours, setQuoteWindowHours] = useState<QuoteWindowHours>(DEFAULT_QUOTE_WINDOW);
  const [quoteReview, setQuoteReview] = useState(false);

  // Gift card — the gift card this post is being funded with, if any.
  // Read ONCE here so the id that goes to create-payment and the amount the
  // checkout screen quotes come from the same place. They used to be
  // unrelated: the id was passed through to the server and the screen never
  // knew a gift existed, so it quoted full price against a $0 charge.
  const giftCardId = searchParams.get("gift_card");
  const giftCard = usePostJobGiftCard(giftCardId);
  // Board 45's WHERE radio: the poster's last full job address, or null.
  const { savedAddress, otherSavedAddresses } = useSavedJobAddress();

  // Advance to the form when `rebook`/`offerTo` arrives AFTER mount.
  //
  // The initializer above only runs once per mount. That covers a genuine
  // deep-link arrival, but NOT the entry screen's own "Repost a recent job"
  // tiles: those call `navigate("/post-job?rebook=<id>")` while already on
  // /post-job, so the route never changes, the component never remounts, and
  // `step` stayed "entry" forever.
  //
  // The bug this caused was invisible-looking but not harmless. The rebook
  // effect in useJobFormEffects DOES re-run on searchParams, so tapping a
  // Repost tile silently filled every field of a form the user couldn't see,
  // which tripped the draft autosave — so the only feedback was a "Pick up
  // your draft" card quietly appearing ABOVE the tile they just tapped.
  // The button looked dead and spawned a card that explained nothing.
  //
  // Safe to run unconditionally: when skipEntry is already true at mount the
  // step is "form" and this is a no-op. `handleBack` reads the same flag, so
  // once the URL carries the param, backing out goes to the dashboard rather
  // than to an entry screen the user never came from.
  useEffect(() => {
    if (skipEntry) setStep("form");
  }, [skipEntry]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  // No category until the poster picks one (owner, 2026-10-07: "dont auto
  // select other"). Submit already refuses an empty one ("Pick a category.").
  const [category, setCategory] = useState<string>("");
  /* The poster's answer that taxes the labor (Q2083, owner Option 1): does
     the job fix a movable item, clean carpet, rugs, furniture or clothes, or
     alter clothes? Asked only where that can be true (asksTaxKind, owner
     2026-11-06), so moving to a category that does not ask clears it (the row
     builder drops one too: buildJobInsertPayload). null = neither / not asked. */
  const [taxKind, setTaxKind] = useState<"item_repair" | "fabric_cleaning" | "clothes_cleaning" | "clothing_alterations" | null>(null);
  useEffect(() => {
    // Audit 11-21 (S32): an answer the new category does not offer (Cleaning's carpet on a move to Electrical) clears too.
    setTaxKind((kind) => taxKindFor(category, kind));
  }, [category]);
  /* Pet profiles attached to this job — written to `job_pets` after the insert.
     Cleared when the category leaves pet_care so a poster who starts a dog-walk
     post and switches it to yard work does not silently ship a pet list with a
     job that has nothing to do with pets. */
  const [selectedPetIds, setSelectedPetIds] = useState<string[]>([]);
  const togglePet = useCallback((petId: string) => {
    setSelectedPetIds((cur) =>
      cur.includes(petId) ? cur.filter((id) => id !== petId) : [...cur, petId],
    );
  }, []);
  useEffect(() => {
    if (category !== "pet_care") setSelectedPetIds([]);
  }, [category]);

  /* Before/after photo proof — the POSTER'S call, per job.
     Every job used to demand it unconditionally (enforced by the DB trigger
     enforce_helper_completion_gates), which is right for work with a visible
     result and meaningless for a delivery or a dog walk.

     The toggle is PRE-SET from the category and then belongs to the poster.
     `photoProofTouched` is what makes that possible: once they move the
     switch, changing category must not silently move it back under them. */
  const [requirePhotoProof, setRequirePhotoProofRaw] = useState(() =>
    defaultRequirePhotoProof("other"),
  );
  const [photoProofTouched, setPhotoProofTouched] = useState(false);
  const setRequirePhotoProof = useCallback((next: boolean) => {
    setPhotoProofTouched(true);
    setRequirePhotoProofRaw(next);
  }, []);
  useEffect(() => {
    if (photoProofTouched) return;
    setRequirePhotoProofRaw(defaultRequirePhotoProof(category));
  }, [category, photoProofTouched]);
  const [streetAddress, setStreetAddress] = useState("");
  const [city, setCity] = useState("");
  // State is locked to LA (Helpr is Louisiana-only) and the field is rendered
  // read-only, so seed it with "LA" — otherwise the empty real value fails the
  // `!addrState.trim()` submit gate while the UI shows "LA", silently blocking
  // the poster with a toast that scrolls to an uneditable field (LH-53).
  const [addrState, setAddrState] = useState("LA");
  const [zipCode, setZipCode] = useState("");
  const [parish, setParish] = useState<string | null>(null);
  // JOB-050: the ZIP Louisiana has no parish for (zipCheck.ts).
  const [zipNotFound, setZipNotFound] = useState<string | null>(null);
  const [dateNeeded, setDateNeeded] = useState("");
  // NO default. A pre-filled time (09:00 for a while, and before that a
  // blank that the wheel rendered as 12:00 AM) let the Logistics card flip to
  // DONE with a start the poster never chose — external QA caught a yard job
  // "complete" at midnight. Empty until picked; `logisticsComplete` and the
  // submit guard both already require it.
  const [startTime, setStartTime] = useState("");
  const [estimatedHours, setEstimatedHours] = useState("");
  const [budget, setBudget] = useState("");
  const [specialRequirements, setSpecialRequirements] = useState("");
  const [isRecurring, setIsRecurringRaw] = useState(false);
  // `recurrenceInterval` / `recurrenceEndDate` are the OLD single-interval
  // model (daily|weekly|biweekly|monthly + an end date). They are still written
  // so existing readers — the browse card's "Recurring" chip, the admin views —
  // keep working, but the end date is now DERIVED from the schedule below
  // rather than typed. The day set is the source of truth.
  const [recurrenceInterval, setRecurrenceInterval] = useState("weekly");
  const [recurrenceEndDate, setRecurrenceEndDate] = useState("");
  // The real schedule: which weekdays (0=Sun..6=Sat) and for how many weeks.
  // Defaults to the job's own weekday once a date is chosen (see
  // useJobFormEffects) so turning on Repeats never starts from an empty set.
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [recurrenceWeeks, setRecurrenceWeeks] = useState(4);
  // Q407 (4): one Helpr for every visit (the default) or OK to split the days.
  const [seriesSplitOk, setSeriesSplitOk] = useState(false);

  /**
   * Turning on Repeats seeds the day set with the job's OWN weekday.
   *
   * An empty picker is a dead end dressed as a choice: the poster has already
   * told us when the job is, so "every Wednesday" should take one tap, not two.
   * They can add or remove days from there. Only seeds when the set is empty,
   * so toggling off and back on does not wipe a chosen schedule.
   */
  const setIsRecurring = (next: boolean) => {
    setIsRecurringRaw(next);
    if (next) seedRepeatDay(dateNeeded);
  };
  /** The start date's own weekday, while none is picked. */
  function seedRepeatDay(date: string) {
    if (recurrenceDays.length > 0 || !date) return;
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (Number.isInteger(dow)) setRecurrenceDays([dow]);
  }
  // JOBS-06: Repeats turned on before there was a date had nothing to pick from; the date picks its weekday then.
  const pickDate: typeof setDateNeeded = (next) => {
    setDateNeeded(next);
    if (isRecurring && typeof next === "string") seedRepeatDay(next);
  };
  const [isGroupJob, setIsGroupJob] = useState(false);
  const [helpersNeeded, setHelpersNeeded] = useState("2");
  // Credential tier requirement for the job:
  // 0 = open (anyone), 2 = licensed, 3 = licensed + insured.
  // Only relevant for trade categories; other categories always use 0.
  const [credentialTier, setCredentialTierRaw] = useState(0);
  // Setting a credential tier used to silently flip the job into "Accept bids"
  // at tier >= 2, on the theory that a licensed job wants competitive quotes.
  // Bidding is gone (see PRICING_MODE_REMOVED in BudgetSection), so a tier is
  // now just a tier — it no longer changes how the job is priced behind the
  // poster's back.
  const setCredentialTier = setCredentialTierRaw;
  const [isUrgent, setIsUrgent] = useState(false);
  const [urgentFee, setUrgentFee] = useState("5");
  const [customUrgentFee, setCustomUrgentFee] = useState(false);
  const [isFlexibleSchedule, setIsFlexibleSchedule] = useState(false);
  // Q2408 "Any time this week": the window's last day (date_needed is its first); null = one day.
  const [dateWindowEnd, setDateWindowEnd] = useState<string | null>(null);
  // One-time account-setup fee — mirrors the edge function (create-payment
  // action=escrow), which adds a "One-time Account Setup" line item of
  // onboarding_fee_cents the FIRST time a poster funds a job. We must show
  // it here so the displayed total equals the amount Stripe charges. Default
  // to "already paid" so a returning poster never sees a phantom fee; only
  // flip to unpaid once the profile row confirms it's owed.
  const [onboardingFeeCents, setOnboardingFeeCents] = useState(200);
  const [onboardingFeePaid, setOnboardingFeePaid] = useState(true);
  // Sales tax quoted AND persisted from the poster's parish, never a
  // constant. This was `const salesTaxRate = 10` — a flat, invented 10% that
  // buildJobInsertPayload multiplied by the budget and wrote to
  // jobs.sales_tax_rate / jobs.sales_tax_amount on EVERY job. Stripe charges
  // sales tax only on the assembly labor line (see lib/salesTax.ts), so on
  // every other category the DB carried ~10% of the budget in tax that was
  // never collected — and the admin revenue rollups sum that column.
  // `null` (parish not resolved yet) means 0, not a guess.
  // 0 at insert time, ON PURPOSE — no longer an estimate from `parish_tax_rates`.
  //
  // The row is corrected the moment Stripe charges: the checkout webhook writes
  // BOTH `sales_tax_amount` and `sales_tax_rate` from the payment intent's own
  // tax details, so the persisted rate is the effective one Stripe applied.
  // Seeding a guess here only created a window where a job carried our number
  // instead of Stripe's — and that guess came from the table whose DeSoto /
  // LaSalle spelling mismatch resolved to a rate of 0 for seven ZIP codes
  // anyway. A known-provisional 0 that is overwritten within seconds beats a
  // confident wrong number that never is.
  const salesTaxRate = 0;

  // True once the user has restored the saved draft via loadDraft. The inline
  // "Pick up draft" pill hides after this so an accidental re-tap can't replace
  // the in-progress form with the (autosave-refreshed) snapshot.
  const [draftConsumed, setDraftConsumed] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  // AI Job Builder state moved into the AiJobBuilder component itself.

  // Photo + scope-video upload state and storage flow.
  const {
    imageFiles,
    imagePreviews,
    uploading,
    uploadProgress,
    uploadProgressByIndex,
    scopeVideoPreviewUrl,
    handleVideoSelect,
    clearVideo,
    clearMedia,
    handleImageSelect,
    addPrefillImages,
    removeImage,
    reorderImages,
    uploadAndAttachPhotos,
    uploadAndAttachScopeVideo,
    mediaRev,
    mediaReady,
    lostMedia,
    setLostMedia,
    restoreMedia,
  } = useJobMediaUpload();

  // Optional "Materials I'll provide" note for material-heavy categories.
  // Posted as jobs.materials_note (Q1461), shown to everyone viewing the job.
  const [includeMaterials, setIncludeMaterials] = useState(false);
  const [materialsNote, setMaterialsNote] = useState("");

  // Stripe Checkout supports saving a card for future-use via the
  // `setup_future_usage` session option. The toggle is sticky via
  // localStorage so a returning poster who opted in once doesn't have to
  // re-tap it every time. Default off — explicit opt-in only.
  const [saveCardForFuture, setSaveCardForFutureState] = useState<boolean>(() => {
    try {
      return safeStorage.getItem("helpr_save_card_pref") === "1";
    } catch { return false; }
  });
  const setSaveCardForFuture = (next: boolean) => {
    setSaveCardForFutureState(next);
    try { safeStorage.setItem("helpr_save_card_pref", next ? "1" : "0"); } catch { /* ignore */ }
  };

  // Preferred helper shortcut — when the poster has a trusted repeat helper,
  // a card at checkout lets them route this job to that helper first.
  // Defaults to true so the opt-in is pre-checked (opt-out, not opt-in).

  // Direct Offer state — set when arriving via /post-job?offerTo=<helperId>
  const [offerToHelperId, setOfferToHelperId] = useState<string | null>(null);
  const [offerToHelperName, setOfferToHelperName] = useState<string>("");
  /** JOB-092: the town an AI-built job names, or null. */
  const [aiTown, setAiTown] = useState<string | null>(null);
  // How long the targeted helpr gets first refusal. Poster-chosen in
  // DirectOfferBanner; 24h is the historic (and still default) window.
  const [offerResponseHours, setOfferResponseHours] = useState<number>(
    DEFAULT_OFFER_RESPONSE_HOURS,
  );

  /** How many finish links have filled this form (review N11: each one opens Review for its own job). */
  const [finishLoads, setFinishLoads] = useState(0);
  /** JPO-20: a repost or finish link whose job is gone, or could not be read. Said on the page. */
  const [linkProblem, setLinkProblem] = useState<"gone" | "failed" | null>(null);
  const [linkTry, setLinkTry] = useState(0);
  // MNO-19: an emailed "Finish posting" or "Post it again" link names the member's own job. Signed out, it goes to Log
  // in and comes back here; the link fills nothing until they are in.
  const jobLink = prefillJobId(searchParams);
  /** The unpaid job on the form that can still be paid for as it is. */
  const keptPost = useRef<string | null>(null);
  const forgetKeptRef = useRef<() => void>(() => {});
  /** FTU-1707: they had ticked the box before they went to pay; the same post comes back ticked. */
  const backTicked = useRef(false);
  useEffect(() => {
    if (jobLink && !authLoading && !user) navigate(loginUrlFor(`/post-job?${searchParams.toString()}`), { replace: true });
  }, [jobLink, authLoading, user]);
  // Mount/reactive side effects (platform fee, open-job preflight, rebook
  // prefill, LA smart defaults, direct-offer targeting, parish lookup,
  // debounced autosave). Extracted into useJobFormEffects; every effect and
  // dependency array is unchanged.
  // useJobEntry (below) owns the reset; the link effects reach it through this once it is there.
  const startFromLinkRef = useRef<(opts?: { keepsOffer?: boolean }) => void>(() => {});
  const { saveDraftNow } = useJobFormEffects({
    onStartFromLink: (opts) => startFromLinkRef.current(opts),
    searchParams,
    skipPrefill,
    profile,
    saveDraft,
    flushDraft,
    setOnboardingFeeCents,
    setOpenJobCount,
    setOnboardingFeePaid,
    setTitle,
    setDescription,
    setCategory,
    setStreetAddress,
    setCity,
    setAddrState,
    setZipCode,
    setBudget,
    setEstimatedHours,
    setSpecialRequirements,
    setIncludeMaterials,
    setMaterialsNote,
    setIsRecurring,
    setRecurrenceInterval,
    setDateNeeded,
    // FTU-0292: a finish link (the "Finish posting your job" notice) keeps the day and time, then opens Review.
    setStartTime,
    setIsFlexibleSchedule,
    setDateWindowEnd,
    onFinishLoaded: () => setFinishLoads((n) => n + 1),
    waitForSignIn: !!jobLink && (!!authLoading || !user),
    onJobLinkProblem: setLinkProblem,
    linkTry,
    onAlreadyPosted: (jobId) => {
      toast(wordInLang("pjs.alreadyPosted", "That job is already posted. Here it is."));
      navigate(`/posts?job=${encodeURIComponent(jobId)}`, { replace: true });
    },
    onUnpaidPost: (jobId, kept) => {
      setOfferToHelperId(kept.offerTo);
      setOfferToHelperName("");
      if (kept.offerTo) void fetchOfferHelperName(kept.offerTo).then((name) => { if (name) setOfferToHelperName(name); });
      if (kept.offerHours) setOfferResponseHours(kept.offerHours);
      setSelectedPetIds(kept.petIds);
      const linked = kept.itemIds.length > 0 || kept.orderId !== null;
      setKeptLinks(linked ? { jobId, itemIds: kept.itemIds, orderId: kept.orderId } : null);
      keptPost.current = kept.payable ? jobId : null;
      void restoreMedia(kept);
    },
    setParish,
    setZipNotFound,
    setOfferToHelperId,
    setOfferToHelperName,
    // JOB-046: a repost keeps these.
    setTaxKind,
    setCredentialTier,
    setRequirePhotoProof,
    setIsGroupJob,
    setHelpersNeeded,
    setIsUrgent,
    setUrgentFee,
    setRecurrenceDays,
    setRecurrenceWeeks,
    setSeriesSplitOk,
    onMaintenanceUnusable: (linkedJobId: string | null) =>
      navigate(linkedJobId ? `/jobs/${linkedJobId}` : "/post-job", { replace: true }),
    title,
    description,
    category,
    streetAddress,
    city,
    addrState,
    zipCode,
    dateNeeded,
    startTime,
    estimatedHours,
    budget,
    specialRequirements,
    isRecurring,
    recurrenceInterval,
    recurrenceEndDate,
    isFlexibleSchedule,
    dateWindowEnd,
    isUrgent,
    urgentFee,
    isGroupJob,
    helpersNeeded,
    credentialTier,
    includeMaterials,
    materialsNote,
    offerToHelperId,
    // JOB-047: a draft keeps these.
    taxKind,
    selectedPetIds,
    requirePhotoProof,
    photoProofTouched,
    recurrenceDays,
    recurrenceWeeks,
    seriesSplitOk,
    offerResponseHours,
    priceMode,
    quoteWindowHours,
    photoCount: imageFiles.length + (lostMedia?.photos ?? 0),
    hasVideo: !!scopeVideoPreviewUrl || lostMedia?.video === true,
  });

  // Declutter haul-away: the seller's unsold listing(s) pre-fill a moving job.
  // FTUD-25: a donation haul-away's charity, named on Details and kept at the top of the job on submit.
  const [haulAwayDonation, setDonationPartner] = useState<DonationPartner | null>(null);
  const linkHaulIds = useHaulAwayPrefill(searchParams, {
    setCategory,
    setTitle,
    setDescription,
    setBudget,
    setStreetAddress,
    setCity,
    setAddrState,
    setZipCode,
    setRequirePhotoProof,
    addPrefillImages,
    setDonationPartner,
  });
  const haulAwayItemIds = linkHaulIds ?? (keptLinks?.itemIds.length ? keptLinks.itemIds : null);
  const declutterOrderId = linkOrderId ?? keptLinks?.orderId ?? null;

  // Form-population operations (AI apply, entry-landing choices, template
  // pre-fill, draft restore, direct-offer clear). Extracted into useJobEntry;
  // field setters + draft are passed through. Behavior is unchanged.
  const {
    aiRepeats,
    applyAiJob,
    loadDraft: loadDraftFields,
    startFresh,
    loadDraftAndContinue: loadDraftFieldsAndContinue,
    holdsKeptDraft,
    useTemplate,
    applyTemplateFields,
    clearOffer,
    startFromLink,
  } = useJobEntry({
    homeTown: (profile?.location ?? "").split(",")[0].trim(),
    setAiTown,
    draft,
    hasDraft,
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
    // A template starts a NEW job: the state useJobEntry does not own goes too (owner, 2026-10-21).
    resetOtherFields: () => {
      setKeptLinks(null);
      if (keptPost.current) forgetKeptRef.current();
      keptPost.current = null;
      clearMedia();
      setSelectedPetIds([]);
      setRecurrenceDays([]);
      setRecurrenceWeeks(4);
      setSeriesSplitOk(false);
      setPhotoProofTouched(false);
      setCustomUrgentFee(false);
      // A draft restores "Get quotes" and its window (NEW-10): a new job starts as the address asked, not as the draft.
      setPriceMode(linkPriceMode());
      setQuoteWindowHours(DEFAULT_QUOTE_WINDOW);
    },
    // JOB-047: a draft keeps these.
    setTaxKind,
    setSelectedPetIds,
    setRequirePhotoProof,
    setRecurrenceDays,
    setRecurrenceWeeks,
    setSeriesSplitOk,
    setOfferResponseHours,
    setPriceMode,
    setQuoteWindowHours,
    draftGuard,
  });
  startFromLinkRef.current = startFromLink;
  // JPO-04: photos and video are never in a draft. A draft that had them says so instead of posting without them.
  const sayWhatADraftLost = () => {
    if (imageFiles.length > 0 || scopeVideoPreviewUrl) return;
    const lost = { photos: draft.photoCount ?? 0, video: draft.hasVideo === true };
    if (lost.photos > 0 || lost.video) setLostMedia(lost);
  };
  const loadDraft = () => { loadDraftFields(); sayWhatADraftLost(); };
  const loadDraftAndContinue = () => { const open = loadDraftFieldsAndContinue(); sayWhatADraftLost(); return open; };

  // Owner 11-20 (ease batch): a guest starts a post before signing up (src/lib/guestPostDraft.ts). The last step's
  // button keeps the draft on the device and goes to sign-up; the verified sign-up comes back to ?resume=draft,
  // which loads that draft once and opens Budget, the last step (its button sends the poster back to anything an
  // earlier step still needs).
  const isGuest = !authLoading && !user;
  // NEW-10 (audit 12-25): whether getting quotes is open to everyone, for a guest (FormStep's price choice).
  const publicSwitches = useSectionsOpen(isGuest);
  const guestQuotes = { on: !!publicSwitches.open?.has("quotes"), settled: publicSwitches.settled };
  const finishAsGuest = useCallback(() => {
    saveDraftNow();
    track("post_job_guest_signup", { step: "asked" });
    navigate(guestPostSignupUrl());
  }, [saveDraftNow, navigate]);
  // JOB-049: back from Stripe's page without paying (/post-job?checkout=cancelled&left_job=). Close that page first,
  // then reopen Review from the kept draft with a line that nothing was charged, never the first screen.
  const [checkoutCancelled, setCheckoutCancelled] = useState(false);
  /** IPH-01: the page was shut and the server could not be asked, so Review says neither "charged" nor "not charged". */
  const [checkoutUnchecked, setCheckoutUnchecked] = useState(false);
  // Off to pay again: the last visit's note goes, so the next one is new (and is brought into view again).
  useEffect(() => {
    if (!redirecting) return;
    setCheckoutCancelled(false);
    setCheckoutUnchecked(false);
  }, [redirecting]);
  const cancelReturnDone = useRef(false);
  useEffect(() => {
    const ret = readCheckoutCancelReturn(searchParams);
    // In the app this same form stays mounted, so the poster can back out twice: each return is asked about.
    if (!ret) cancelReturnDone.current = false;
    if (cancelReturnDone.current || !ret || !user || !draftLoaded) return;
    cancelReturnDone.current = true;
    // In the app Review is still open under Stripe's page, photos and all: it is kept, not rebuilt from the draft.
    const stillOnReview = step === "checkout";
    void (async () => {
      const outcome = ret.jobId ? await expireCancelledCheckout(ret.jobId) : "unknown";
      // They went somewhere else while the server answered: never pull them back. The next visit asks again.
      const leftPostJob = !window.location.pathname.startsWith("/post-job");
      if (leftPostJob) return;
      if (outcome === "paid" && ret.jobId) {
        navigate(`/payment-success?job_id=${encodeURIComponent(ret.jobId)}`, { replace: true });
        return;
      }
      setCheckoutCancelled(outcome !== "unknown");
      setCheckoutUnchecked(outcome === "unknown");
      // JOB-074: nothing was paid, so the 30-second "You recently submitted one" guard must not refuse paying now.
      safeStorage.removeItem(POST_JOB_COOLDOWN_KEY);
      // IPH-01: in the app Review is still open under Stripe's page, photos and all: it is kept.
      if (stillOnReview) setConfirmed(true);
      // JPO-04 / JPO-19: else the job itself comes back, photos and Declutter items included, not a copy of its words.
      else if (ret.jobId) {
        openKeptPost(ret.jobId);
        return;
      } else if (hasDraft) {
        if (loadDraftAndContinue()) setStep("checkout");
        else setFormPage(1);
        setConfirmed(true); // FTU-1707: ticked before they went to pay; the same post comes back ticked.
      }
      const next = new URLSearchParams(searchParams);
      next.delete("checkout");
      next.delete("left_job");
      // KEPT_POST: this is still the same post, though the address lost the link it was opened from (usePostJobKey).
      setSearchParams(next, { replace: true, state: { ...((location.state as object | null) ?? {}), [KEPT_POST]: true } });
    })();
  }, [user, draftLoaded, hasDraft, searchParams, loadDraftAndContinue]);

  /** Opens the kept, unpaid job in place: the finish link's own way in (useJobFormEffects), then Review. */
  const openKeptPost = (jobId: string) => {
    const next = new URLSearchParams(searchParams);
    for (const k of ["checkout", "left_job", "rebook", "resume"]) next.delete(k);
    next.set(FINISH_POST_PARAM, jobId);
    backTicked.current = true;
    setLinkProblem(null);
    setSearchParams(next, { replace: true, state: location.state });
  };

  // FTU-1707: "X isn't posted yet" on the first screen goes straight back to Review, ready to pay, not to screen 1.
  // The old payment page is closed first, so the two can't both be paid; if it went through, that is what is shown.
  const finishingPay = useRef(false);
  const openUnpaidPost = useCallback(async (jobId: string | null) => {
    if (finishingPay.current) return;
    finishingPay.current = true;
    try {
      const left = jobId ?? safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY);
      const closed = left ? await expireCancelledCheckout(left) : "unknown";
      if (closed === "paid" && left) {
        navigate(`/payment-success?job_id=${encodeURIComponent(left)}`);
        return;
      }
      if (closed === "expired") setCheckoutCancelled(true);
      safeStorage.removeItem(POST_JOB_COOLDOWN_KEY); // JOB-074
      if (left) {
        openKeptPost(left);
        return;
      }
      if (loadDraftAndContinue()) {
        setConfirmed(true);
        setStep("checkout");
      } else setFormPage(1);
    } finally {
      finishingPay.current = false;
    }
  }, [navigate, loadDraftAndContinue]);

  // JOB-063: a reload of a prefilled link opens the kept draft (what the poster changed), once.
  const reloadDraftDone = useRef(false);
  useEffect(() => {
    if (reloadDraftDone.current || !prefilledBefore || !draftLoaded || !hasDraft) return;
    reloadDraftDone.current = true;
    loadDraft();
    // A finish link's photos are on its job, so a reload has them again.
    if (jobLink && isFinishLink(searchParams)) void readKeptMedia(jobLink).then((kept) => { if (kept) void restoreMedia(kept); });
  }, [prefilledBefore, draftLoaded, hasDraft, loadDraft]);

  const resumeDone = useRef(false);
  // FTU-0141: the verified sign-up came back to a browser that doesn't have the guest's post (the confirm email
  // opened in Safari, the post was typed inside Facebook): the entry screen says where it is, never a blank start.
  const [resumeMissing, setResumeMissing] = useState(false);
  const [resumeOffersPhotos, setResumeOffersPhotos] = useState(false);
  useEffect(() => {
    if (resumeDone.current || !user || !draftLoaded || !wantsDraftResume(searchParams)) return;
    resumeDone.current = true;
    if (!hasDraft) {
      setResumeMissing(true);
      return;
    }
    track("post_job_guest_signup", { step: "resumed" });
    const resumed = loadDraftAndContinue();
    setFormPage(resumed ? 4 : 1);
    // FTU-0287: the guest was told "You can add photos after you sign up", and the post reopens on Budget, past the
    // photos. Budget then offers them once (ResumePhotosCard).
    if (resumed) setResumeOffersPhotos(true);
  }, [user, draftLoaded, hasDraft, searchParams, loadDraftAndContinue]);

  // Review-gate + pre-submit checks + job-insert/payment flow. Extracted
  // into useJobSubmit; all form state is passed through so this hook stays
  // the single source of truth. Behavior is unchanged.
  // Jobs poster fee (owner 2026-10-18): ONE read of the switch for the
  // checkout screen (useJobDerived) and the quote it sends (useJobSubmit).
  const posterFeeOn = useFeature("jobs_poster_fee");
  // Q2399: card_hold_at_post (the card is held at posting, charged at the hire): the review screen's copy.
  // Audit JP-02 (11-23): useFeature is false for everyone signed out, so a guest read "You're charged when you post"
  // while every member is only held at post (20261027185147 set the switch to everyone; nothing turned it back). A
  // guest signs up before anything is paid, so they get the members' promise. Copy only: no payment path reads this.
  const cardHoldSwitch = useFeature("card_hold_at_post");
  const cardHoldOn = cardHoldSwitch || isGuest;
  // JOB-109: pay inside the site, for the people the embedded_checkout switch covers (the server decides again).
  const embeddedCheckoutOn = useFeature("embedded_checkout");
  const checkoutPage = useCheckoutPage();
  const { handleReview, handleSubmit, paymentPageOpened, adoptUnpaidJob, forgetUnpaidJob } = useJobSubmit({
    onLeftCheckout: (outcome) => {
      setCheckoutCancelled(outcome === "expired");
      setCheckoutUnchecked(outcome === "unknown");
    },
    openEmbeddedCheckout: asksForEmbeddedCheckout(embeddedCheckoutOn) ? checkoutPage.open : undefined,
    zipNotFound,
    posterFeeOn,
    // JOB-096: a paid checkout sheet's helpr:// bounce closes the sheet (which lands here too) and opens
    // payment-success itself; don't push it a second time. Replace: Back from a paid job never reopens its form.
    // IPH-01: and only from Post a Job itself. The answer can land after the poster went on to another screen.
    goToPaidJob: (jobId: string) => {
      if (!window.location.pathname.startsWith("/post-job")) return;
      navigate(`/payment-success?job_id=${encodeURIComponent(jobId)}`, { replace: true });
    },
    saving,
    setSaving,
    setRedirecting,
    setStep,
    setFormPage,
    setConfirmed,
    flushDraft,
    title,
    description,
    category,
    taxKind,
    selectedPetIds,
   
    streetAddress,
    city,
    addrState,
    zipCode,
    parish,
    dateNeeded,
    startTime,
    isFlexibleSchedule,
    dateWindowEnd,
    estimatedHours,
    budget,
    specialRequirements,
    isRecurring,
    recurrenceInterval,
    recurrenceEndDate,
    recurrenceDays,
    recurrenceWeeks,
    seriesSplitOk,
    isGroupJob,
    helpersNeeded,
    isUrgent,
    urgentFee,
    salesTaxRate,
    offerToHelperId,
    offerResponseHours,
    credentialTier,
    requirePhotoProof,
    includeMaterials,
    materialsNote,
    saveCardForFuture,
    giftCardId: giftCardIdToSend(giftCardId, giftCard),
    turnoverId: searchParams.get("turnover"),
    haulAwayItemIds,
    haulAwayDonation,
    declutterOrderId,
    maintenanceRequestId: searchParams.get("maintenance"),
    uploadAndAttachPhotos,
    uploadAndAttachScopeVideo,
    mediaRev,
    mediaReady,
    holdsKeptDraft,
  });
  forgetKeptRef.current = forgetUnpaidJob;

  // Derived money math, completion flags, live pricing stats, liquidity
  // signal, and budget presets. Extracted into useJobDerived; every
  // calculation is unchanged.
  const {
    budgetNum,
    urgentFeeNum,
    customerFeeAmount,
    urgentCardFeeAmount,
    onboardingFeeAmount,
    totalCharge,
    hasGift,
    giftAppliedAmount,
    giftCreditAmount,
    categoryLabel,
    detailsComplete,
    logisticsComplete,
    scheduleInPast,
    budgetComplete,
    helprActivity,
  } = useJobDerived({
    zipBlocked: zipBlocks(zipProblem(zipCode, zipNotFound)),
    repeatNeedsDay: isRecurring && recurrenceDays.length === 0,
    notesBlocked: !!notesContactLeak({ includeMaterials, materialsNote, specialRequirements }),
    budget,
    isUrgent,
    urgentFee,
    onboardingFeePaid,
    onboardingFeeCents,
    category,
    title,
    description,
    streetAddress,
    city,
    addrState,
    zipCode,
    dateNeeded,
    startTime,
    dateWindowEnd,
    // Flexible stands IN PLACE OF a start time, so the completion check needs
    // to see it — see UseJobDerivedParams.isFlexibleSchedule.
    isFlexibleSchedule,
    parish,
    // Only a credit the server would actually accept feeds the money math.
    // An unusable one must quote FULL price, not $0 — being under-quoted and
    // then charged is the failure this whole lane exists to prevent.
    posterFeeOn,
    giftCardAmount: giftCard.usable ? giftCard.creditAmount : null,
  });

  const handlePostJobBack = () => {
    if (step === "entry" && entryPanel) {
      // Back from a way to start is the four cards.
      setEntryPanel(null);
    } else if (step === "form" && formPage === 1 && categoryGroup) {
      // Back from a group's categories (1b) is the groups: the first screen since JA-41 (a deep link has no entry).
      setCategoryGroup(null);
      if (!skipEntry) setStep("entry");
    } else if (step === "form" && formPage > 1) {
      // Back steps through the form's screens; entered data stays (state
      // lives here, every screen stays mounted). Back from Details (4 of 7) is the picked
      // category's group (3 of 7), unless that group has one category ("Something else": 2 of 7).
      if (formPage === 2) {
        const g = jobCategoryGroupOf(category);
        const hasKind = !!g && (JOB_CATEGORY_GROUPS.find((x) => x.id === g)?.items.length ?? 0) > 1;
        setCategoryGroup(hasKind ? g : null);
        // JA-41: with no kind screen, the screen before Details is the first one (the grid on the entry screen).
        if (!hasKind && !skipEntry) {
          setFormPage(1);
          setStep("entry");
          return;
        }
      }
      setFormPage((p) => p - 1);
    } else if (step === "checkout") {
      // Back from Review (7 of 7, the checkout step) is When and where (6 of 7).
      setFormPage(4);
      setStep("form");
      // Scroll to top so the user lands on Details (not mid-form) to edit.
      // RAF lets the form re-render before scroll fires, so the target
      // exists. Smooth scroll matches iOS Settings-app feel.
      requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    } else if (step === "form" && !skipEntry) {
      // Back out of the form to the entry landing — unless the form was
      // reached via a deep link that has no entry screen behind it.
      setFormPage(1);
      setCategoryGroup(null);
      setStep("entry");
      requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    } else if ((location.state as { fromPostEntry?: boolean } | null)?.fromPostEntry) {
      // JOB-089: a Repost tile or a saved-Helpr pick opened this form from the ways-to-start screen: Back returns
      // there (the entry it was opened from), not to Home. The fields it filled are cleared by the next start.
      setFormPage(1);
      setCategoryGroup(null);
      setStep("entry");
      if (hasInAppHistory()) navigate(-1);
      else navigate("/post-job");
    } else {
      navigate("/home");
    }
  };

  // FTU-0292: a finish link opens Review once its job loaded, through the form's own checks. It sits on When and where
  // (3) underneath, so a day that has passed stops there with its message; Back from Review is Budget as always.
  // One commit after the fields land: what the category sets for itself (photo proof, the tax answer) is in by then, so
  // the kept job is compared with the form as it stands, not as it was half filled.
  const [finishSettled, setFinishSettled] = useState(0);
  useEffect(() => { setFinishSettled(finishLoads); }, [finishLoads]);
  useOpenReviewWhenFinishLoaded(finishSettled, () => {
    if (keptPost.current) {
      adoptUnpaidJob(keptPost.current);
      // Edited and posted fresh, or typed over after a reload: the next post retires this unpaid one (useJobSubmit).
      if (!keptLinks) safeStorage.setItem(DRAFT_CHECKOUT_JOB_KEY, keptPost.current);
    }
    setFormPage(3);
    handleReview({ preventDefault: () => {} } as React.FormEvent);
    if (backTicked.current && keptPost.current && !lostMedia) setConfirmed(true);
    backTicked.current = false;
  });
  // Something of it is missing: they check it again.
  useEffect(() => { if (lostMedia) setConfirmed(false); }, [lostMedia]);

  // JPO-20: the link's job is gone. If the kept draft is that very post, it opens (its photos went with the job, and
  // Review says so); else the first screen says what happened, with the draft card under it.
  useEffect(() => {
    if (linkProblem !== "gone" || !draftLoaded || !jobLink) return;
    const itsDraft = hasDraft && safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY) === jobLink;
    const next = new URLSearchParams(searchParams);
    for (const k of ["rebook", FINISH_POST_PARAM]) next.delete(k);
    setSearchParams(next, { replace: true, state: location.state });
    if (itsDraft) {
      setLinkProblem(null);
      if (loadDraftAndContinue()) setStep("checkout");
      else setFormPage(1);
    } else {
      setFormPage(1);
      setStep("entry");
    }
  }, [linkProblem, draftLoaded, hasDraft, jobLink]);

  // F303: browser and Android Back walk the same screens (usePostStepHistory); the back arrow uses it too.
  const goBack = usePostStepHistory(postScreenDepth({ step, formPage, entryPanel, categoryGroup, skipEntry }), handlePostJobBack);

  // "First job, easy yes" (B59): Review shows the Helpr Guarantee on a member's first post. Same 3-row
  // query and cache key as the entry screen; unknown (still loading) counts as not first.
  const isFirstPost = usePostedBefore(useRecentPostedJobs(3)) === false;

  const zipIssue = zipProblem(zipCode, zipNotFound);
  return {
    isFirstPost,
    cardHoldOn,
    // step / nav
    step,
    setStep,
    // JA-41: a deep link opens the form with no entry screen behind it.
    skipEntry,
    formPage,
    setFormPage,
    // Owner 11-20: a guest's post is kept on the device and finished after sign-up.
    isGuest,
    guestQuotes,
    finishAsGuest,
    // A3-3: FormStep opens such a link at Details once its pre-filled category lands (usePrefillOpensDetails).
    isRepost: !!searchParams.get("rebook"),
    // FTU-0292: the post they started (not a repost): When and where and Review say so.
    isFinishing: isFinishLink(searchParams),
    prefillOpensDetails: prefillOpensDetails(searchParams),
    // D4-7: the haul-away's items once its pre-fill loaded; Details says it is the haul-away.
    haulAwayItemIds,
    haulAwayDonation,
    // DEC-558: a job added from a Declutter order; Details says where it came from (DeclutterOrderLine).
    declutterOrderId,
    // Q2471 #3: "Book <Helpr> again" (rebook + offerTo + bookAgain) opens at When and where once its copy lands.
    prefillOpensWhen: prefillOpensWhen(searchParams),
    entryPanel,
    setEntryPanel,
    categoryGroup,
    setCategoryGroup,
    handlePostJobBack: goBack,
    // overlay / status
    saving,
    redirecting,
    paymentPageOpened,
    checkoutUnchecked,
    uploading,
    uploadProgress,
    // open-job preflight
    openJobCount,
    // direct offer
    offerToHelperId,
    offerToHelperName,
    offerResponseHours,
    setOfferResponseHours,
    // Audit 11-21 (L32): clearing the offer banner left ?offerTo= in the address, so a reload brought the offer back.
    // The param goes too, in place (the entry keeps its step-history state).
    clearOffer: () => {
      // JOB-185 (audit 12-03): the X no longer drops the offer silently. It says what changed, with Undo.
      const wasId = offerToHelperId;
      const wasName = offerToHelperName;
      clearOffer();
      if (wasId) {
        const who = formatName(wasName, "this Helpr");
        toast(`Offer to ${who} removed. This job will be open to everyone.`, {
          action: { label: "Undo", onClick: () => { setOfferToHelperId(wasId); setOfferToHelperName(wasName); } },
        });
      }
      if (!searchParams.has("offerTo")) return;
      const next = new URLSearchParams(searchParams);
      next.delete("offerTo");
      setSearchParams(next, { replace: true, state: location.state });
    },
    resumeMissing,
    /** JPO-20: "gone" or "failed": the first screen (gone) or the form (failed) says so, with Try again. */
    linkProblem,
    retryJobLink: () => { setLinkProblem(null); setLinkTry((n) => n + 1); },
    /** JPO-04: photos or a video of the kept post that are not on this page. */
    lostMedia,
    /** JPO-19: the Declutter items or order this kept post is tied to. */
    keptLinks,
    /** JOB-050: what is wrong with the ZIP ("short" / "unknown"), or null. */
    zipIssue,
    /** JOB-050: the ZIP field's own warning line for that problem, or null (LogisticsSection's zipWarning). */
    zipWarning: zipIssue ? zipProblemWords(zipIssue, zipCode) : null,
    /** FTU-0287: a guest's post reopened after sign-up; Budget offers the photos they were told to add later. */
    resumeOffersPhotos,
    dismissResumePhotos: () => setResumeOffersPhotos(false),
    // JOB-049: came back from Stripe's page without paying (Review and the draft card say nothing was charged).
    // True from the first render of the return (the URL), so the draft card never flashes "You started paying".
    checkoutCancelled: checkoutCancelled || readCheckoutCancelReturn(searchParams) !== null,
    // draft prompt
    draft, // F305: the draft card names the draft (title · price)
    draftSavedThisVisit,
    hasDraft,
    openUnpaidPost: (jobId: string | null) => void openUnpaidPost(jobId),
    draftLoaded,
    draftConsumed,
    loadDraft,
    discardDraft,
    // entry landing
    startFresh,
    loadDraftAndContinue,
    useTemplate,
    applyTemplateFields,
    // details fields
    title,
    setTitle,
    description,
    setDescription,
    category,
    setCategory,
    taxKind,
    setTaxKind,
    selectedPetIds,
    togglePet,
    // logistics fields
    streetAddress,
    setStreetAddress,
    city,
    setCity,
    addrState,
    setAddrState,
    zipCode,
    setZipCode,
    savedAddress,
    otherSavedAddresses,
    // Resolved from the zip by useJobFormEffects. Exposed because the checkout
    // summary quotes the parish's real sales-tax rate from `parish_tax_rates`
    // (it used to be passed as a hardcoded `null` and the rate was invented).
    parish,
    dateNeeded,
    setDateNeeded: pickDate,
    startTime,
    setStartTime,
    isFlexibleSchedule,
    setIsFlexibleSchedule,
    dateWindowEnd,
    setDateWindowEnd,
    estimatedHours,
    setEstimatedHours,
    specialRequirements,
    setSpecialRequirements,
    isRecurring,
    setIsRecurring,
    recurrenceInterval,
    setRecurrenceInterval,
    recurrenceDays,
    setRecurrenceDays,
    recurrenceWeeks,
    setRecurrenceWeeks,
    seriesSplitOk,
    setSeriesSplitOk,
    recurrenceEndDate,
    setRecurrenceEndDate,
    isGroupJob,
    setIsGroupJob,
    /** Q2081 (lead 11-06): no crew (Group) job from a tenant's repair request. */
    crewAllowed: !searchParams.get("maintenance"),
    helpersNeeded,
    setHelpersNeeded,
    // budget fields
    budget,
    setBudget,
    /** Credential tier required to apply (0–3). Only set for trade categories;
        others always use 0. */
    credentialTier,
    setCredentialTier,
    /** Does the helper have to upload before AND after photos before they can
     *  mark this job complete? Pre-set from the category, poster-overridable,
     *  and read server-side by enforce_helper_completion_gates(). */
    requirePhotoProof,
    setRequirePhotoProof,
    // Pricing mode fields
    isUrgent,
    setIsUrgent,
    urgentFee,
    setUrgentFee,
    customUrgentFee,
    setCustomUrgentFee,
    // images
    imageFiles,
    imagePreviews,
    handleImageSelect,
    // FTU-0315: the AI draft's photo becomes the first photo (EntryChoice).
    addPrefillImages,
    removeImage,
    reorderImages,
    uploadProgressByIndex,
    // scope video
    scopeVideoPreviewUrl,
    handleVideoSelect,
    clearVideo,
    // materials toggle
    includeMaterials,
    setIncludeMaterials,
    materialsNote,
    setMaterialsNote,
    // save-card opt-in (checkout)
    saveCardForFuture,
    setSaveCardForFuture,
    // checkout state
    confirmed,
    setConfirmed,
    // preferred helper shortcut
    /** The poster's preferred repeat helper, derived from their profile.
     *  Shown as a "Send to [name] first?" card at checkout. */
    // ai builder
    applyAiJob,
    /** JPO-26: the builder turned Repeats on; Details says so while it stays on. */
    aiRepeats,
    aiTown,
    // derived values
    budgetNum,
    urgentFeeNum,
    customerFeeAmount,
    urgentCardFeeAmount,
    onboardingFeeAmount,
    totalCharge,
    // gift card, surfaced to the checkout screen so the total it
    // prints is the total that gets charged.
    hasGift,
    giftAppliedAmount,
    giftCreditAmount,
    /** A gift id is in the URL but hasn't resolved yet — hold the pay button. */
    giftLoading: giftCard.loading,
    /** A gift id was supplied that the server would refuse. Say so. */
    giftUnavailable: !!giftCardId && giftCard.unavailable,
    categoryLabel,
    detailsComplete,
    logisticsComplete,
    /** JOB-072: the materials or access notes carry contact details (When and where's button says so). */
    notesLeak: !!notesContactLeak({ includeMaterials, materialsNote, specialRequirements }),
    /** The chosen date + start time has already gone by. Kept beside
     *  `logisticsComplete` (which it also turns off) so the CTA and the
     *  schedule field can each say WHY, instead of the form silently
     *  refusing to advance. */
    scheduleInPast,
    budgetComplete,
    helprActivity,
    priceMode,
    setPriceMode,
    quoteWindowHours,
    setQuoteWindowHours,
    quoteReview,
    setQuoteReview,
    // handlers
    handleReview,
    handleSubmit,
    checkoutSheet: checkoutPage.sheet,
  };
}

import { fetchTurnoverPrefill } from "./turnoverPrefill";
import { wordInLang } from "@/lib/i18n/inLang";
import { buildSetupJobPrefill, fetchSetupHelpr, isBookedSetupJob, parseSetupKind } from "@/lib/declutter/setupHelpr";
import { todayYmd } from "@/lib/jobDate";
import { buildSellForMePrefill, SELL_FOR_ME_PARAM } from "@/lib/declutter/sellForMe";
import { buildMovingDayPrefill, MOVING_DAY_PARAM } from "@/lib/declutter/movingDayJob";
import { getLang } from "@/lib/i18n/currentLang";
import { useEffect, useCallback, useRef } from "react";
import { keptDraftInCategory } from "@/hooks/useDraftJob";
import { useAuthReady } from "@/hooks/useAuthReady";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { resolveParishByZip } from "@/lib/parishLookup";
import { report } from "@/lib/errorLogger";
import { JOB_READABLE_COLUMNS, readJobsAheadOfDb, readableJobRow } from "@/lib/jobColumns";
import { fetchJobAccessNote } from "@/hooks/useJobAccessNote";
import { pickRequestedProfile } from "@/lib/safeProfiles";
import { checkDrift } from "@/lib/checkDrift";
import { composeLocationString, parseLocationIntoFields } from "./postJobFormHelpers";
import { NEVER_PAID_STATUSES } from "@/lib/neverPaidStatuses";
import { recordBookingSourceFor } from "@/lib/bookMe";
import { readMatchmakerLink } from "@/lib/matchmakerLink";
import { loadModule, untilReload } from "@/lib/loadModule";
import { finishSchedule, isFinishLink, prefillJobId, type FinishScheduleRow } from "./finishPostLink";
import { markPrefilled } from "./prefillOnce";
import { alreadyPosted, readUnpaidPost, type UnpaidPost, type UnpaidPostRow } from "./unpaidPost";
import { rebookExtras, type DraftExtras, type PostTaxKind, type RebookRow } from "./draftExtras";

// Loaded alone, then called: work chained straight onto import() runs inside Vite's preload wrapper, where a
// failure reads as a broken chunk (dynamicImportThenDoesNoWork).
const maintenancePrefill = () => loadModule(() => import("./maintenancePrefill"));

/**
 * useJobFormEffects — owns the mount/reactive side effects that populate
 * and persist the Post-a-Task form: setup-fee RPC, open-job preflight,
 * one-tap rebook prefill, LA smart defaults, direct-offer targeting, parish
 * lookup from zip, and the debounced draft autosave. Structural extraction
 * from usePostJobForm; every effect, dependency array, and Supabase call is
 * unchanged.
 */
export interface UseJobFormEffectsParams {
  searchParams: URLSearchParams;
  profile: { location?: string | null } | null | undefined;
  /** Writes whatever saveDraft has been told, synchronously. See the teardown effect. */
  flushDraft: () => void;
  saveDraft: (draft: {
    title: string;
    description: string;
    category: string;
    location: string;
    dateNeeded: string;
    startTime: string;
    estimatedHours: string;
    budget: string;
    specialRequirements: string;
    isRecurring: boolean;
    recurrenceInterval: string;
    recurrenceEndDate: string;
    isFlexibleSchedule: boolean;
    dateWindowEnd?: string | null;
    isUrgent: boolean;
    urgentFee: string;
    isGroupJob: boolean;
    helpersNeeded: string;
    credentialTier: number;
    includeMaterials: boolean;
    materialsNote: string;
    offerToHelperId: string | null;
    address?: { streetAddress: string; city: string; addrState: string; zipCode: string };
  } & DraftExtras) => void;
  // Setters
  setOnboardingFeeCents: (v: number) => void;
  setOpenJobCount: (v: number | null) => void;
  setOnboardingFeePaid: (v: boolean) => void;
  setTitle: (v: string) => void;
  setDescription: (v: string) => void;
  setCategory: (v: string) => void;
  setStreetAddress: (v: string) => void;
  setCity: React.Dispatch<React.SetStateAction<string>>;
  setAddrState: React.Dispatch<React.SetStateAction<string>>;
  setZipCode: (v: string) => void;
  setBudget: (v: string) => void;
  setEstimatedHours: (v: string) => void;
  setSpecialRequirements: (v: string) => void;
  /** Q1461: a rebook carries the old job's materials note (optional: not every caller has the toggle). */
  setIncludeMaterials?: (v: boolean) => void;
  setMaterialsNote?: (v: string) => void;
  setIsRecurring: (v: boolean) => void;
  setRecurrenceInterval: (v: string) => void;
  /** Q768: an imported STR turnover pre-fills the checkout date. */
  setDateNeeded?: (v: string) => void;
  /** FTU-0292: a finish link (finishPostLink.ts) keeps the unpaid job's time and window, then says it loaded. */
  setStartTime?: (v: string) => void;
  setIsFlexibleSchedule?: (v: boolean) => void;
  setDateWindowEnd?: (v: string | null) => void;
  onFinishLoaded?: () => void;
  /** JPO-04/19/20: the rest of the unpaid job a finish link opened (pets, offer, Declutter links, photos). */
  onUnpaidPost?: (jobId: string, post: UnpaidPost) => void;
  /** It was paid for already: nothing to finish. */
  onAlreadyPosted?: (jobId: string) => void;
  /** JPO-20: the job a link names is gone (or another account's), or could not be read. */
  onJobLinkProblem?: (problem: "gone" | "failed") => void;
  /** MNO-19: who is signed in is not known yet, or nobody is: the link's job is private, so it waits. */
  waitForSignIn?: boolean;
  /** Goes up on Try again: the link's job is read once more. */
  linkTry?: number;
  setParish: (v: string | null) => void;
  /** JOB-050: the 5-digit ZIP Louisiana has no parish for, or null (zipCheck.ts). */
  setZipNotFound?: (zip: string | null) => void;
  setOfferToHelperId: (v: string | null) => void;
  setOfferToHelperName: (v: string) => void;
  /** JOB-046: a repost copies these too (optional: not every caller has them). */
  setTaxKind?: (v: PostTaxKind | null) => void;
  setCredentialTier?: (v: number) => void;
  /** The poster's own photo-proof choice: marks it touched, so the category default does not move it back. */
  setRequirePhotoProof?: (v: boolean) => void;
  setIsGroupJob?: (v: boolean) => void;
  setHelpersNeeded?: (v: string) => void;
  setIsUrgent?: (v: boolean) => void;
  setUrgentFee?: (v: string) => void;
  setRecurrenceDays?: (v: number[]) => void;
  setRecurrenceWeeks?: (v: number) => void;
  setSeriesSplitOk?: (v: boolean) => void;
  /** Rentals S1: leave a `?maintenance=` request that cannot be posted from
   *  (already booked / paying -> its job; not approved or unreadable -> a plain
   *  Post a Job), so the submit never links or pays twice (lh-money-escrow #3). */
  onMaintenanceUnusable?: (linkedJobId: string | null) => void;
  /** JOB-063: this tab already filled the form from this link (prefillOnce.ts); the kept draft opens instead. */
  skipPrefill?: boolean;
  /** JPO-01/02: empties the form before a link fills it with another job (useJobEntry startFromLink). */
  onStartFromLink?: (opts?: { keepsOffer?: boolean }) => void;
  // Autosave fields
  title: string;
  description: string;
  category: string;
  streetAddress: string;
  city: string;
  addrState: string;
  zipCode: string;
  dateNeeded: string;
  startTime: string;
  estimatedHours: string;
  budget: string;
  specialRequirements: string;
  isRecurring: boolean;
  recurrenceInterval: string;
  recurrenceEndDate: string;
  isFlexibleSchedule: boolean;
  dateWindowEnd?: string | null;
  isUrgent: boolean;
  urgentFee: string;
  isGroupJob: boolean;
  helpersNeeded: string;
  credentialTier: number;
  includeMaterials: boolean;
  materialsNote: string;
  offerToHelperId: string | null;
  /** JOB-047: saved with the draft so a refresh, another device or a guest's sign-up keeps them. */
  taxKind?: string | null;
  selectedPetIds?: string[];
  requirePhotoProof?: boolean;
  photoProofTouched?: boolean;
  recurrenceDays?: number[];
  recurrenceWeeks?: number;
  seriesSplitOk?: boolean;
  offerResponseHours?: number;
  priceMode?: string;
  quoteWindowHours?: number;
  photoCount?: number;
  hasVideo?: boolean;
}

export function useJobFormEffects(params: UseJobFormEffectsParams) {
  const {
    searchParams,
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
    setStartTime,
    setIsFlexibleSchedule,
    setDateWindowEnd,
    onFinishLoaded,
    setParish,
    setZipNotFound,
    setOfferToHelperId,
    setOfferToHelperName,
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
    onMaintenanceUnusable,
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
    photoCount = 0,
    hasVideo = false,
    skipPrefill = false,
    onStartFromLink,
    onUnpaidPost,
    onAlreadyPosted,
    onJobLinkProblem,
    waitForSignIn = false,
    linkTry = 0,
  } = params;

  // JPO-01/02: which link the form was last filled from. A different one starts from an empty form, so a gate code, a
  // materials note, a price or a bonus of the last job is never left on this one. The same link read again (its other
  // params changed) fills in as before and empties nothing the poster typed.
  const filledFrom = useRef<string | null>(null);
  const beginLink = (key: string) => {
    if (filledFrom.current === key) return;
    filledFrom.current = key;
    onStartFromLink?.({ keepsOffer: !!searchParams.get("offerTo") });
  };
  // The job a repost or finish link names right now. A slower answer for one the poster has left is dropped.
  const wantedJob = useRef<string | null>(null);

  useEffect(() => {
    // Auth is already checked by ProtectedRoute — just fetch the one-time
    // setup fee via the safe RPC. The poster's service fee needs no setting
    // (it is Stripe's card cost, owner 2026-10-11). Surface failures
    // explicitly so a grant regression on this RPC (which bricked the
    // dashboard in PR #355) doesn't silently mis-quote the setup fee.
    supabase.rpc("get_public_platform_settings").then(({ data, error }) => {
      if (error) {
        report(error, {
          severity: "error",
          tags: { source: "usePostJobForm.platformFeeFetch" },
        });
        return;
      }
      const row = Array.isArray(data) ? data[0] : null;
      if (row) {
        const setupCents = (row as { onboarding_fee_cents?: number }).onboarding_fee_cents;
        if (typeof setupCents === "number") setOnboardingFeeCents(setupCents);
      }
    });
  }, []);

  // Preflight: check open-job count at mount so the user isn't surprised
  // at submit after filling the whole form.
  //
  // The `payment_status` filter MIRRORS enforce_open_job_limit exactly.
  // Without it this count was STRICTER than the server: unfunded jobs
  // ('unpaid' — checkout never started; 'abandoned' — checkout started and
  // did not finish) are invisible in every browse surface and do not hold a
  // slot in the trigger, but they were counted here — so a poster whose five
  // drafts had never reached checkout got a red "You have 5 open jobs" and a
  // disabled submit for a post the database would have accepted. A client
  // guard that refuses what the server allows is the worse direction to drift.
  // See src/test/authSampledOnceStrandsControls.test.tsx. A one-shot
  // `auth.getUser()` in a `[]` effect makes a PENDING auth state permanent:
  // null while a token refresh is in flight can never be revisited. Here that
  // is money-adjacent — this effect loads both the open-job count AND the
  // poster's setup-fee/subscription tier, so skipping it silently leaves the
  // shown service fee and total on their fallbacks while `create-payment`
  // charges from the real ones.
  const { user: authUser, isReady: authReady } = useAuthReady();
  // The ID, not the object: this effect sets state, and depending on a
  // hook-returned object re-runs it on every render where the identity changes
  // — effect -> setState -> render -> new identity -> effect. See the longer
  // note in NotificationPreferences.tsx.
  const authUserId = authUser?.id ?? null;

  useEffect(() => {
    if (!authReady) return;
    void Promise.resolve({ data: { user: authUser } }).then(({ data: { user } }) => {
      // Owner 11-20 (ease batch): a guest can start a post before signing up. A guest has no open jobs, so the
      // entry column (which waits on this count) paints instead of holding its skeleton.
      if (!user) { setOpenJobCount(0); return; }
      supabase
        .from("jobs")
        .select("id", { count: "exact", head: true })
        .eq("customer_id", user.id)
        .eq("status", "open")
        .not("payment_status", "in", `(${NEVER_PAID_STATUSES.join(",")})`)
        .then(({ count }) => { setOpenJobCount(count ?? 0); });
      // Whether this poster still owes the one-time setup fee, so the shown
      // total matches what the create-payment edge function will charge.
      supabase
        .from("profiles")
        .select("onboarding_fee_paid")
        .eq("user_id", user.id)
        .single()
        .then(({ data, error }) => {
          if (error) {
            report(error, {
              severity: "error",
              tags: { source: "usePostJobForm.posterTierFetch" },
            });
            return;
          }
          setOnboardingFeePaid(data?.onboarding_fee_paid ?? true);
        });
    });
  }, [authReady, authUserId]);

  // One-tap rebook: load from query params
  useEffect(() => {
    if (skipPrefill || waitForSignIn) return; // JOB-063
    // FTU-0292: a finish link loads the same row, plus its day and time (finishPostLink.ts).
    const rebookId = prefillJobId(searchParams);
    const finishing = isFinishLink(searchParams);
    // The link is gone (Back to the first screen): the same job picked again later starts over.
    if (!rebookId) {
      wantedJob.current = null;
      if (filledFrom.current?.startsWith("job:")) filledFrom.current = null;
    }
    if (rebookId) {
      // Read already, and only another param changed (the offer was taken off): the poster's edits stay.
      if (wantedJob.current === rebookId) return;
      wantedJob.current = rebookId;
      // Named columns, not `*`: jobs.offered_to_helper_id is not selectable
      // (20260915045110), and a rebook never copies an offer anyway.
      // Q1461: + the materials note, through readJobsAheadOfDb (42703 on a
      // database behind this build: asked again without it).
      // JOB-046: + tax_kind (ahead of the database too), so a taxed repost keeps its answer.
      // FTU-0292: a finish link also reads the day window (ahead of the database too, so the retry drops it).
      void readJobsAheadOfDb(`${finishing ? "date_window_end, " : ""}${JOB_READABLE_COLUMNS}, materials_note, tax_kind`, (columns) =>
        supabase.from("jobs").select(columns).eq("id", rebookId).single(),
      ).then(async ({ data: raw, error }) => {
        if (wantedJob.current !== rebookId) return;
        // JPO-20: told on the page, where it stays, never in a toast that is gone in seconds.
        const problem = (kind: "gone" | "failed") => {
          wantedJob.current = null; // Try again reads it again
          onJobLinkProblem?.(kind);
        };
        if (error || !raw) {
          problem(!error || (error as { code?: string }).code === "PGRST116" ? "gone" : "failed");
          return;
        }
        let unpaid: UnpaidPost | null = null;
        let ownNotes: string | null = null;
        if (finishing) {
          const row = raw as unknown as UnpaidPostRow;
          if (alreadyPosted(row)) { onAlreadyPosted?.(rebookId); return; }
          try {
            // Everything at once, before Review opens: what it shows is what gets paid for.
            [unpaid, ownNotes] = await Promise.all([readUnpaidPost(rebookId, row), fetchJobAccessNote(rebookId)]);
          } catch (err) {
            report(err, { severity: "warning", tags: { source: "useJobFormEffects.finishPost" }, context: { job_id: rebookId } });
            if (wantedJob.current === rebookId) problem("failed");
            return;
          }
          if (wantedJob.current !== rebookId) return;
        }
        // Runtime Zod check at this Supabase boundary — see validateResult.ts.
        // Logs schema drift to Sentry but still renders so the rebook flow
        // isn't blocked by an additive backend column change. The schema
        // is intentionally partial (.passthrough()) — we re-cast to the
        // full Supabase Row type so downstream setters keep their types.
        checkDrift("jobRow", raw, "usePostJobForm.rebookJobLoad");
        const data = readableJobRow(raw);
        beginLink(`job:${rebookId}`);
        setTitle(data.title);
        setDescription(data.description);
        setCategory(data.category);
        // Parse location back into fields if possible
        const parsedLoc = parseLocationIntoFields(data.location);
        if (parsedLoc.city !== undefined) {
          setStreetAddress(parsedLoc.streetAddress);
          setCity(parsedLoc.city);
          setAddrState(parsedLoc.addrState ?? "");
          setZipCode(parsedLoc.zipCode ?? "");
        } else {
          // `location` is nullable since 20260901033011 — an anonymised job
          // (poster deleted their account) keeps its financial record but
          // loses its address. Seed the field empty rather than with the
          // string "null"; the rebooking poster fills it in as they would on
          // a fresh post. `parseLocationIntoFields` above already takes null.
          setStreetAddress(data.location ?? "");
        }
        setBudget(data.budget.toString());
        setEstimatedHours(data.estimated_hours?.toString() || "");
        // Q1461: the two notes are stored apart now. Materials is on the row;
        // the Access & Parking notes are the poster's own job_access_notes row.
        const materials = (data as { materials_note?: string | null }).materials_note?.trim();
        if (materials) {
          setIncludeMaterials?.(true);
          setMaterialsNote?.(materials);
        }
        if (finishing) setSpecialRequirements(ownNotes ?? "");
        else fetchJobAccessNote(rebookId).then(
          // JPO-01: only while this job is still the one on the form; a late answer is another house's gate code.
          (notes) => { if (notes && wantedJob.current === rebookId) setSpecialRequirements(notes); },
          // The rebook still works without them; the poster can retype.
          (err) => report(err, { severity: "warning", tags: { source: "useJobFormEffects.rebookAccessNote" } }),
        );
        if (finishing) {
          // FTU-0292: the post they started keeps its day, time and window (set before the repeat, which reads the day).
          const when = finishSchedule(data as unknown as FinishScheduleRow);
          setDateNeeded?.(when.dateNeeded);
          setStartTime?.(when.startTime);
          setIsFlexibleSchedule?.(when.isFlexibleSchedule);
          setDateWindowEnd?.(when.dateWindowEnd);
        }
        setIsRecurring(data.is_recurring || false);
        setRecurrenceInterval(data.recurrence_interval || "weekly");
        // JOB-046: "Licensed only", the taxed-work answer, photo proof, the crew, urgent and the repeat days. Set
        // after setIsRecurring, whose own seeding reads a date the repost does not copy.
        const extra = rebookExtras(data as unknown as RebookRow);
        setTaxKind?.(extra.taxKind);
        setCredentialTier?.(extra.credentialTier);
        if (extra.requirePhotoProof !== null) setRequirePhotoProof?.(extra.requirePhotoProof);
        setIsGroupJob?.(extra.isGroupJob);
        if (extra.helpersNeeded) setHelpersNeeded?.(extra.helpersNeeded);
        setIsUrgent?.(extra.isUrgent);
        if (extra.urgentFee) setUrgentFee?.(extra.urgentFee);
        if (data.is_recurring) setRecurrenceDays?.(extra.recurrenceDays ?? []);
        if (data.is_recurring && extra.recurrenceWeeks !== undefined) setRecurrenceWeeks?.(extra.recurrenceWeeks);
        setSeriesSplitOk?.(extra.seriesSplitOk);
        // A post tied to Declutter is never kept as a draft, so a reload has only its job to open.
        if (!unpaid || (unpaid.itemIds.length === 0 && !unpaid.orderId)) markPrefilled(searchParams); // JOB-063
        if (unpaid) onUnpaidPost?.(rebookId, unpaid);
        if (finishing) onFinishLoaded?.();
      });
      return;
    }
  }, [searchParams, skipPrefill, waitForSignIn, linkTry]);

  // Q768: an imported STR turnover (`?turnover=<event id>`, from the sync's
  // notice) pre-fills a cleaning job. The sync no longer creates an unpaid
  // job; the host posts and pays here like any new job.
  useEffect(() => {
    const turnoverId = searchParams.get("turnover");
    if (!turnoverId) return;
    if (skipPrefill) return; // JOB-063
    let live = true;
    fetchTurnoverPrefill(turnoverId).then(
      (p) => {
        if (!live) return;
        if (!p) {
          toast.error(wordInLang("pjs.checkoutLoad", "Couldn’t load that checkout. Fill in the cleaning job yourself."));
          return;
        }
        if (p.alreadyPosted) {
          toast("You already posted the cleaning job for this checkout.");
          return;
        }
        beginLink(`turnover:${turnoverId}`);
        setCategory("cleaning");
        setTitle(p.title);
        setDescription(p.description);
        if (p.budget) setBudget(p.budget);
        setDateNeeded?.(p.dateNeeded);
        const parsedLoc = parseLocationIntoFields(p.location);
        if (parsedLoc.city !== undefined) {
          setStreetAddress(parsedLoc.streetAddress);
          setCity(parsedLoc.city);
          setAddrState(parsedLoc.addrState ?? "");
          setZipCode(parsedLoc.zipCode ?? "");
        } else {
          setStreetAddress(p.location);
        }
        markPrefilled(searchParams); // JOB-063
      },
      (err) => {
        report(err, { severity: "warning", tags: { source: "useJobFormEffects.turnoverPrefill" } });
        if (live) toast.error(wordInLang("pjs.checkoutLoad", "Couldn’t load that checkout. Fill in the cleaning job yourself."));
      },
    );
    return () => { live = false; };
    // The setters are stable useState setters; the param is the trigger.
  }, [searchParams, skipPrefill]);

  // Declutter "Add a Helpr" (`?declutterOrder=<order id>&help=<kind>`, from
  // the paid order's card): pre-fill an assembly or handyman job for the
  // buyer's place. The buyer sets the price and pays here like any new post;
  // useJobSubmit links the order to the job (setupHelpr.ts).
  useEffect(() => {
    const orderId = searchParams.get("declutterOrder");
    if (!orderId) return;
    const kind = parseSetupKind(searchParams.get("help"));
    let live = true;
    fetchSetupHelpr(orderId).then(
      (info) => {
        if (!live) return;
        if (info.jobs.some(isBookedSetupJob)) {
          toast("You already booked a Helpr for this purchase. This posts another job.");
        }
        const p = buildSetupJobPrefill(info, kind, todayYmd());
        beginLink(`order:${orderId}`);
        setCategory(p.category);
        setTitle(p.title);
        setDescription(p.description);
        if (p.dateNeeded) setDateNeeded?.(p.dateNeeded);
      },
      (err) => {
        // Q1943: a designed refusal (setupHelpr.ts) is not a defect; anything else is reported.
        if ((err as { designedRefusal?: unknown } | null)?.designedRefusal !== true) {
          report(err, { severity: "warning", tags: { source: "useJobFormEffects.declutterSetupPrefill" } });
        }
        if (live) toast.error(wordInLang("pjs.purchaseLoad", "Couldn’t load that purchase. Fill in the job yourself."));
      },
    );
    return () => { live = false; };
    // The setters are stable useState setters; the param is the trigger.
  }, [searchParams]);

  // Declutter "Sell it for me", option A (`?sellForMe=1`, owner 2026-10-19):
  // a Declutter Help job with a suggested title and a description template.
  // Nothing is read: an ordinary job the poster prices and pays like any other.
  useEffect(() => {
    if (!searchParams.get(SELL_FOR_ME_PARAM)) return;
    const p = buildSellForMePrefill(getLang()); // FTUD-153: the job is written in the poster's language
    // Audit 10-30 #14: the param stays in the address, so a reload runs this again. What the member typed wins over
    // the template.
    const kept = keptDraftInCategory(p.category);
    beginLink("sellForMe");
    setCategory(p.category);
    setTitle(kept?.title || p.title);
    setDescription(kept?.description || p.description);
    // The setters are stable useState setters; the param is the trigger.
  }, [searchParams]);

  // Moving sale -> "Hire a Helpr for moving day" (`?movingDay=<move-out date|1>`, audit 1d D4-6): a Moving help job
  // with a title, a description to fill in and the move-out date when it is still ahead. Nothing is read.
  useEffect(() => {
    const raw = searchParams.get(MOVING_DAY_PARAM);
    if (!raw) return;
    if (skipPrefill) return; // JOB-063
    const p = buildMovingDayPrefill(raw, todayYmd(), getLang()); // FTUD-153
    beginLink(`movingDay:${raw}`);
    setCategory(p.category);
    setTitle(p.title);
    setDescription(p.description);
    if (p.dateNeeded) setDateNeeded?.(p.dateNeeded);
    markPrefilled(searchParams); // JOB-063
    // The setters are stable useState setters; the param is the trigger.
  }, [searchParams, skipPrefill]);

  // Matchmaker link (B59, owner-approved growth item): `?mm=1&cat=...` from
  // Admin -> Growth links fills a normal, editable job. Every value is
  // re-checked by readMatchmakerLink; the poster still checks and pays here.
  useEffect(() => {
    const mm = readMatchmakerLink(searchParams);
    if (!mm) return;
    if (skipPrefill) return; // JOB-063
    beginLink(`mm:${searchParams.toString()}`);
    setCategory(mm.category);
    setTitle(mm.title);
    if (mm.description) setDescription(mm.description);
    if (mm.town) setCity(mm.town);
    if (mm.zip) setZipCode(mm.zip);
    if (mm.price !== null) setBudget(String(mm.price));
    markPrefilled(searchParams); // JOB-063
    // The setters are stable useState setters; the params are the trigger.
  }, [searchParams, skipPrefill]);

  // Rentals S1 (Q39): an approved maintenance request (`?maintenance=<id>`,
  // from the Rentals request screen) pre-fills a normal job; the landlord
  // checks the price and pays here like any new job.
  useEffect(() => {
    const requestId = searchParams.get("maintenance");
    if (!requestId) return;
    if (skipPrefill) return; // JOB-063
    let live = true;
    // Loaded only for a maintenance post: it reads the Rentals words, which stay off
    // Post a Job's first screen (check-deferred-vendors). A failed chunk load lands in the
    // error branch below like a failed fetch.
    maintenancePrefill().then((m) => (m ? m.fetchMaintenancePrefill(requestId) : untilReload())).then(
      (p) => {
        if (!live) return;
        if (!p || p.notApproved) {
          toast.error(wordInLang("pjs.repairLoad", "Couldn’t load that repair request. Fill in the job yourself."));
          onMaintenanceUnusable?.(null);
          return;
        }
        if (p.alreadyPosted) {
          toast("You already posted the job for this repair request.");
          onMaintenanceUnusable?.(p.linkedJobId);
          return;
        }
        beginLink(`repair:${requestId}`);
        if (p.autoApproveLimit) toast(wordInLang("pjs.repairReminder", "Your price reminder for this property is ${amount}.").replace("{amount}", p.autoApproveLimit));
        setCategory(p.category);
        setTitle(p.title);
        setDescription(p.description);
        if (p.budget) setBudget(p.budget);
        if (p.accessNotes) setSpecialRequirements(p.accessNotes);
        const parsedLoc = parseLocationIntoFields(p.location);
        if (parsedLoc.city !== undefined) {
          setStreetAddress(parsedLoc.streetAddress);
          setCity(parsedLoc.city);
          setAddrState(parsedLoc.addrState ?? "");
          setZipCode(parsedLoc.zipCode ?? "");
        } else {
          setStreetAddress(p.location);
        }
        markPrefilled(searchParams); // JOB-063
      },
      (err) => {
        report(err, { severity: "warning", tags: { source: "useJobFormEffects.maintenancePrefill" } });
        if (live) {
          toast.error(wordInLang("pjs.repairLoad", "Couldn’t load that repair request. Fill in the job yourself."));
          onMaintenanceUnusable?.(null);
        }
      },
    );
    return () => { live = false; };
    // The setters are stable useState setters; the param is the trigger.
  }, [searchParams, skipPrefill]);

  /*
   * `?budget=<dollars>` is DELIBERATELY NOT CONSUMED. It is not dead code we
   * forgot to wire — not wiring it is the decision.
   *
   * GiftCard's "Use This Gift" navigates to
   * `/post-job?budget=75&gift_card=…`, where 75 is the GIFT's value. Seeding
   * the budget box with it makes the gift look like the budget: the poster
   * lands on a form that has already decided they are spending exactly $75,
   * and the checkout total then reads $0 for as long as they leave it alone.
   * That is the wrong shape of the feature. The gift is money OFF a job the
   * poster prices themselves — "deducted off the amount they choose to spend"
   * — so a $120 job funded by a $75 gift is a completely normal outcome, and
   * anchoring the field at 75 quietly argues them out of it.
   *
   * The thing the empty field actually failed to do was reassure the
   * recipient the gift survived the trip. That is answered directly instead,
   * by the gift note on the Budget step (BudgetSection's `giftAmount`) and
   * the "Gift applied −$X" line at checkout — both of which say what the gift
   * IS (a deduction) rather than implying what the budget should be.
   */

  // Smart defaults — prefill the state to LA (every Helpr job is in
  // Louisiana) and the city from the poster's saved profile location.
  // Functional setState guards (prev || ...) mean this never clobbers
  // anything the user already typed or a loaded draft/rebook value.
  useEffect(() => {
    if (!profile) return;
    if (prefillJobId(searchParams)) return; // rebook (and a finish link) fills its own location
    setAddrState((prev) => prev || "LA");
    const loc = (profile.location || "").trim();
    if (loc) setCity((prev) => prev || loc.split(",")[0].trim());
  }, [profile, searchParams]);

  // Direct Offer: ?offerTo=<helperId> pre-targets the post to a saved helpr
  useEffect(() => {
    const offerTo = searchParams.get("offerTo");
    if (!offerTo) return;
    setOfferToHelperId(offerTo);
    // "Book me" (B59): if this offer came through that Helpr's /book link, record who brought this new poster.
    void recordBookingSourceFor(offerTo);
    supabase
      .rpc("get_safe_profiles", { user_ids: [offerTo] })
      .then(({ data, error }) => {
        // Not fatal — the offer still targets the right helper id — but a
        // silent drop leaves the form naming nobody while the post is
        // already pointed at someone, so the poster can't confirm who they
        // are offering to. Report it rather than swallow it.
        if (error) {
          report(error, {
            severity: "warning",
            tags: { source: "useJobFormEffects.offerToHelperName" },
            context: { helper_id: offerTo },
          });
        }
        // Re-match rather than trusting row [0]. `get_safe_profiles` matches
        // profiles.user_id OR profiles.id, and one uuid can be person A's
        // user_id and person B's id at once (live on prod: 6bdc1f67-...a6147).
        // Taking [0] blind can name the WRONG helper on a screen whose whole
        // job is confirming who this offer goes to — the post would still
        // target `offerTo` correctly, so the poster gets no chance to notice.
        const rows = (Array.isArray(data) ? data : []) as Array<
          { user_id?: string | null; profile_id?: string | null; full_name?: string | null }
        >;
        const prof = pickRequestedProfile(rows, offerTo);
        // Abbreviated like every other surface ("Hallie H."), not the full
        // name: the banner read "Direct offer to Hallie Helper" while the
        // card, the chat and the applicant list all said "Hallie H." — the
        // one screen that printed a surname was this one (2026-09-07). The banner formats it, ONCE: formatting here
        // too turned a nameless profile's fallback "this Helpr" into "this H." (audit 11-21, P2).
        if (prof) setOfferToHelperName((prof.full_name ?? "").trim());
      });
  }, [searchParams]);

  // JOB-079: an offer to yourself is no offer (the server drops it too, jobs_no_self_offer): it posts as an open job.
  useEffect(() => {
    if (!authUserId || offerToHelperId !== authUserId) return;
    setOfferToHelperId(null);
    setOfferToHelperName("");
    toast.error(wordInLang("pjs.offerSelf", "You can’t send a job offer to yourself. It will post as an open job."));
  }, [authUserId, offerToHelperId]);

  // Auto-lookup parish from zip (for Louisiana sales tax)
  useEffect(() => {
    const cleaned = zipCode.replace(/\D/g, "");
    if (cleaned.length !== 5) { setParish(null); setZipNotFound?.(null); return; }
    let cancelled = false;
    // JOB-050: the status, not just the parish: an unknown ZIP is told on the field (a failed lookup stays quiet).
    resolveParishByZip(cleaned).then((r) => {
      if (cancelled) return;
      setParish(r.status === "resolved" ? r.parish : null);
      setZipNotFound?.(r.status === "unknown-zip" ? r.zip : null);
    });
    return () => { cancelled = true; };
  }, [zipCode]);

  // Auto-save draft on field changes (debounced)
  const autoSave = useCallback(() => {
    const location = composeLocationString({ streetAddress, city, addrState, zipCode });
    if (title || description || streetAddress || budget) {
      // JOB-047: + the tax answer, pets, photo proof, repeat days, split-OK and the offer window.
      saveDraft({ title, description, category, location, address: { streetAddress, city, addrState, zipCode }, dateNeeded, startTime, estimatedHours, budget, specialRequirements, isRecurring, recurrenceInterval, recurrenceEndDate, isFlexibleSchedule, dateWindowEnd, isUrgent, urgentFee, isGroupJob, helpersNeeded, credentialTier, includeMaterials, materialsNote, offerToHelperId, taxKind, selectedPetIds, requirePhotoProof, photoProofTouched, recurrenceDays, recurrenceWeeks, seriesSplitOk, offerResponseHours, priceMode, quoteWindowHours, photoCount, hasVideo });
    }
  }, [title, description, category, streetAddress, city, addrState, zipCode, dateNeeded, startTime, estimatedHours, budget, specialRequirements, isRecurring, recurrenceInterval, recurrenceEndDate, isFlexibleSchedule, dateWindowEnd, isUrgent, urgentFee, isGroupJob, helpersNeeded, credentialTier, includeMaterials, materialsNote, offerToHelperId, taxKind, selectedPetIds, requirePhotoProof, photoProofTouched, recurrenceDays, recurrenceWeeks, seriesSplitOk, offerResponseHours, priceMode, quoteWindowHours, photoCount, hasVideo, saveDraft]);

  useEffect(() => {
    const timer = setTimeout(autoSave, 2000);
    return () => clearTimeout(timer);
  }, [autoSave]);

  // Teardown: push the pending 2s debounce through IMMEDIATELY, then write.
  //
  // useDraftJob already listens for beforeunload / visibilitychange:hidden and
  // says why: "without these, the last few seconds of typing inside the
  // debounce window are lost." But its flush can only write what `saveDraft`
  // has told it, and the debounce directly above delays that by a further 2s —
  // so for the first ~2 seconds of typing the flush ran with an empty pending
  // draft and saved nothing. The safety net had a hole exactly where the outer
  // debounce sat. Measured 2026-09-02 by typing and then hard-reloading after
  // N ms: 300ms and 1000ms lost the draft entirely, 2000ms and beyond kept it.
  //
  // autoSave() populates the pending draft synchronously; flushDraft() then
  // writes it. Both are needed here, and in that order: useDraftJob's own
  // beforeunload listener is registered BEFORE this one (the hook runs higher
  // up in usePostJobForm), so by the time it fires the pending draft is still
  // stale — this handler cannot rely on it and must do the write itself.
  useEffect(() => {
    const flushNow = () => { autoSave(); flushDraft(); };
    const onHide = () => { if (document.visibilityState === "hidden") flushNow(); };
    window.addEventListener("beforeunload", flushNow);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("beforeunload", flushNow);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [autoSave, flushDraft]);

  // Owner 11-20 (ease batch): a guest's "Sign up to post" writes the draft to the device at once (the same two
  // steps as the teardown above), so it is there when the guest comes back signed in.
  const saveDraftNow = useCallback(() => { autoSave(); flushDraft(); }, [autoSave, flushDraft]);
  return { saveDraftNow };
}

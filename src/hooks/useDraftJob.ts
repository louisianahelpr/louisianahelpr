import { useState, useEffect, useCallback, useRef } from "react";
import { safeStorage } from "@/lib/safeStorage";
import { onAuthUserKnown } from "@/lib/authUserChanged";
import { isAnothersPostDraft, postDraftOwnerNow, POST_DRAFT_CHECKOUT_KEY, POST_DRAFT_KEY as DRAFT_KEY } from "@/lib/postDraftDevice";
import { clearDraftOnAccount, readDraftFromAccount, saveDraftToAccount } from "@/lib/jobPostDraftAccount";

/**
 * The job the kept draft was last sent to Checkout for (Q769). Post a Job
 * reads that job before offering "Load Draft": paid means the draft is spent,
 * a live Checkout Session means the poster may already have paid.
 */
export const DRAFT_CHECKOUT_JOB_KEY = POST_DRAFT_CHECKOUT_KEY;

/** The job was paid for (or the draft was discarded): forget the draft and the job it was sent to Checkout for. */
export function dropSpentDraft(): void {
  safeStorage.removeItem(DRAFT_KEY);
  safeStorage.removeItem(DRAFT_CHECKOUT_JOB_KEY);
  void clearDraftOnAccount();
}

/**
 * A job was paid for: drop the kept draft only when it is the job that draft
 * was sent to Checkout for (Q1873). Paying for any other job (an agreed quote,
 * a Set my own price job, a re-pay from Activity) leaves the draft alone.
 */
export function dropDraftPaidAs(paidJobId: string): void {
  if (safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY) !== paidJobId) return;
  dropSpentDraft();
}
// Debounce window for persisting drafts. Long enough that fast typists
// don't hammer localStorage on every keystroke, short enough that the user
// won't lose meaningful work if the tab dies. A `beforeunload` /
// `visibilitychange:hidden` flush (below) covers the gap when the app is
// refreshed or backgrounded mid-window, which on mobile is the common case.
const SAVE_DEBOUNCE_MS = 5000;
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface JobDraft {
  title: string;
  description: string;
  category: string;
  location: string;
  /** JPO-03: the four fields as typed; `location` is the same address in one string (older drafts have only that). */
  address?: { streetAddress: string; city: string; addrState: string; zipCode: string };
  dateNeeded: string;
  startTime: string;
  estimatedHours: string;
  budget: string;
  specialRequirements: string;
  isRecurring: boolean;
  recurrenceInterval: string;
  recurrenceEndDate: string;
  jobDuration: string;
  isFlexibleSchedule?: boolean;
  /** Q2408: last day of an "Any time this week" window. */
  dateWindowEnd?: string | null;
  isUrgent?: boolean;
  urgentFee?: string;
  isGroupJob?: boolean;
  helpersNeeded?: string;
  credentialTier?: number;
  /** @deprecated Bidding was removed (PRICING_MODE_REMOVED in BudgetSection).
   *  Kept on the type ONLY so a draft saved before the removal still parses
   *  instead of failing validation and being thrown away. Never written, and
   *  discarded on restore. */
  pricingMode?: string;
  /** @deprecated see `pricingMode`. */
  bidCeiling?: string;
  /** @deprecated see `pricingMode`. */
  bidDeadline?: string;
  /** @deprecated see `pricingMode`. */
  bidsSealed?: boolean;
  includeMaterials?: boolean;
  materialsNote?: string;
  department?: string;
  offerToHelperId?: string | null;
  /** JOB-047: answers a draft used to lose. Checked on read (readDraftExtras in src/pages/post-job/draftExtras.ts). */
  taxKind?: string | null;
  selectedPetIds?: string[];
  requirePhotoProof?: boolean;
  photoProofTouched?: boolean;
  recurrenceDays?: number[];
  recurrenceWeeks?: number;
  seriesSplitOk?: boolean;
  offerResponseHours?: number;
  /** NEW-10 (audit 12-25): "Get quotes" and its window, so a guest's choice survives the sign-up. */
  priceMode?: string;
  quoteWindowHours?: number;
  /** JPO-04: what the draft can't hold, so the poster is told to add it again. */
  photoCount?: number;
  hasVideo?: boolean;
  savedAt: number;
  /** JPO-01/02: whose it is on this device (src/lib/postDraftDevice.ts). Never sent to the account's copy. */
  owner?: string;
}

/** What the account keeps: the draft without this device's owner note. */
function forAccount({ owner: _owner, ...rest }: JobDraft): Omit<JobDraft, "owner"> {
  void _owner;
  return rest;
}

/** This device's saved draft while it is live (7 days), else null. A plain read for pages outside the form. */
export function keptDraft(): Partial<JobDraft> | null {
  try {
    const saved = safeStorage.getItem(DRAFT_KEY);
    if (!saved) return null;
    const d = JSON.parse(saved) as Partial<JobDraft> | null;
    return d && !isAnothersPostDraft(d) && Date.now() - (d.savedAt ?? 0) < DRAFT_MAX_AGE_MS ? d : null;
  } catch (err) {
    console.warn("[post-job] could not read the saved draft", err);
    return null;
  }
}

/**
 * Audit 10-30 #14: the saved draft's words when it is a live draft in this category, read at once (a prefill runs
 * before the hook's own effect has read it). A draft from another kind of job is not this job's, so it reads as none.
 */
export function keptDraftInCategory(category: string): { title: string; description: string } | null {
  const d = keptDraft();
  return d && d.category === category && d.description ? { title: d.title ?? "", description: d.description } : null;
}

const emptyDraft: JobDraft = {
  title: "", description: "", category: "other", location: "",
  dateNeeded: "", startTime: "", estimatedHours: "", budget: "",
  specialRequirements: "", isRecurring: false, recurrenceInterval: "weekly",
  recurrenceEndDate: "", jobDuration: "none", savedAt: 0,
};

export function useDraftJob() {
  const [draft, setDraft] = useState<JobDraft>(emptyDraft);
  const [hasDraft, setHasDraft] = useState(false);
  // True once the stored draft has been read (it is read in an effect, so the
  // first render always says hasDraft=false). /post-job's entry holds its
  // skeleton on this, or a kept draft's card would pop in after the first paint.
  const [draftLoaded, setDraftLoaded] = useState(false);
  // Latest pending draft + debounce timer. Refs avoid recreating the
  // saveDraft callback on every state change (which would also reset the
  // debounce timer).
  const pendingDraft = useRef<JobDraft>(emptyDraft);
  const saveTimer = useRef<number | null>(null);
  // CC-002: only a draft typed in THIS tab since its last write is flushed.
  // Without it, a second /post-job tab re-wrote its stale copy on hide or
  // unload — after the first tab posted the job and cleared the draft.
  const dirty = useRef(false);

  // JPO-01/02: read again once who is signed in is known or changes, so a draft another member left on this device is
  // put away before it can be picked up. Never over something typed here.
  const [authTurn, setAuthTurn] = useState(0);
  useEffect(() => onAuthUserKnown(() => setAuthTurn((n) => n + 1)), []);

  useEffect(() => {
    if (authTurn > 0) {
      if (!dirty.current && isAnothersPostDraft(pendingDraft.current)) {
        pendingDraft.current = emptyDraft;
        setDraft(emptyDraft);
        setHasDraft(false);
      } else if (dirty.current || pendingDraft.current.savedAt !== 0) {
        setDraftLoaded(true);
        return;
      }
    }
    let found = false;
    try {
      const saved = safeStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as JobDraft;
        if (isAnothersPostDraft(parsed)) {
          // Another member's: left where it is for them, never read here.
        } else if (Date.now() - parsed.savedAt < DRAFT_MAX_AGE_MS) {
          setDraft(parsed);
          pendingDraft.current = parsed;
          setHasDraft(true);
          found = true;
        } else {
          safeStorage.removeItem(DRAFT_KEY);
        }
      }
    } catch { /* ignore */ }
    if (found) {
      setDraftLoaded(true);
      return;
    }
    // Nothing on this device: the account may have one from another device (OPS-3).
    let gone = false;
    void readDraftFromAccount<JobDraft>().then((fromAccount) => {
      if (gone) return;
      // Typing has started while it was read: what they typed wins.
      if (fromAccount && pendingDraft.current.savedAt === 0) {
        setDraft(fromAccount);
        pendingDraft.current = fromAccount;
        setHasDraft(true);
      }
      setDraftLoaded(true);
    });
    return () => {
      gone = true;
    };
  }, [authTurn]);

  // Synchronously persist whatever's currently pending and cancel the
  // debounce. Safe to call when nothing is dirty (write is idempotent).
  const flushDraft = useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    // Nothing typed here since the last write (or nothing at all).
    if (!dirty.current || pendingDraft.current.savedAt === 0) return;
    dirty.current = false;
    try {
      safeStorage.setItem(DRAFT_KEY, JSON.stringify(pendingDraft.current));
    } catch { /* ignore */ }
    void saveDraftToAccount(forAccount(pendingDraft.current));
  }, []);

  // Another tab cleared the draft (it posted the job): drop ours so a
  // teardown flush here cannot bring it back.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== DRAFT_KEY || e.newValue !== null) return;
      if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      dirty.current = false;
      pendingDraft.current = emptyDraft;
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Flush before unmount AND on the events that fire when a mobile browser
  // tears the page down without an unmount: a hard refresh (`beforeunload`)
  // and app-backgrounding / tab-hide (`visibilitychange` → "hidden", the
  // only reliably-delivered teardown signal on iOS). Without these, the
  // last few seconds of typing inside the debounce window are lost.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushDraft();
    };
    window.addEventListener("beforeunload", flushDraft);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("beforeunload", flushDraft);
      document.removeEventListener("visibilitychange", onHide);
      flushDraft();
    };
  }, [flushDraft]);

  const saveDraft = useCallback((data: Partial<JobDraft>) => {
    // Merge against the latest pending value (not the rendered state) so
    // rapid successive calls within the debounce window don't drop fields.
    const updated = { ...pendingDraft.current, ...data, savedAt: Date.now(), owner: postDraftOwnerNow(pendingDraft.current.owner) };
    pendingDraft.current = updated;
    dirty.current = true;
    setDraft(updated);
    setHasDraft(true);

    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
    }
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      dirty.current = false;
      try {
        safeStorage.setItem(DRAFT_KEY, JSON.stringify(pendingDraft.current));
      } catch { /* ignore */ }
      void saveDraftToAccount(forAccount(pendingDraft.current));
    }, SAVE_DEBOUNCE_MS);
  }, []);

  const clearDraft = useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    pendingDraft.current = emptyDraft;
    dirty.current = false;
    setDraft(emptyDraft);
    setHasDraft(false);
    try {
      dropSpentDraft();
    } catch { /* ignore */ }
  }, []);

  return { draft, hasDraft, draftLoaded, saveDraft, flushDraft, clearDraft };
}

import { taxKindFor } from "@/lib/salesTax";
import { MAX_RECURRENCE_WEEKS } from "@/lib/recurringSchedule";
import { OFFER_RESPONSE_WINDOWS } from "@/lib/offerResponseWindow";
import { QUOTE_WINDOWS, type QuoteWindowHours } from "@/lib/quotes/api";

/** The poster's answer that taxes the labor (usePostJobForm's taxKind). */
export type PostTaxKind = "item_repair" | "fabric_cleaning" | "clothes_cleaning" | "clothing_alterations";

/**
 * JOB-047: the answers a draft used to lose on a refresh, another device or a guest's sign-up. They ride in the
 * saved draft (JobDraft) and come back through readDraftExtras, which checks every value on read: a stored draft
 * is outside data (another build, another device, the account copy), so nothing in it is trusted as typed.
 */
export interface DraftExtras {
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
  /** JPO-04: how many photos (and whether a video) the post had. The files themselves are never in a draft. */
  photoCount?: number;
  hasVideo?: boolean;
}

/** What a draft or a repost puts back. A field that is undefined is left as the form has it. */
interface RestoredExtras {
  taxKind: PostTaxKind | null;
  selectedPetIds?: string[];
  /** Set only when the poster had moved the photo-proof switch themselves; otherwise the category default stands. */
  requirePhotoProof?: boolean;
  recurrenceDays?: number[];
  recurrenceWeeks?: number;
  seriesSplitOk?: boolean;
  offerResponseHours?: number;
  priceMode?: "price" | "quotes";
  quoteWindowHours?: QuoteWindowHours;
}

/** Weekdays 0 (Sun) to 6 (Sat), each once, in order. Anything else is dropped. */
function cleanWeekdays(days: unknown): number[] | undefined {
  if (!Array.isArray(days)) return undefined;
  const ok = days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6);
  return [...new Set(ok)].sort((a, b) => a - b);
}

function cleanWeeks(weeks: unknown): number | undefined {
  return Number.isInteger(weeks) && (weeks as number) >= 1 && (weeks as number) <= MAX_RECURRENCE_WEEKS ? (weeks as number) : undefined;
}

const OFFER_HOURS = new Set(OFFER_RESPONSE_WINDOWS.map((w) => Number(w.value)));

/** JOB-047: the extras a saved draft carries, checked on read. */
export function readDraftExtras(draft: DraftExtras, category: string): RestoredExtras {
  const out: RestoredExtras = { taxKind: taxKindFor(category, draft.taxKind as PostTaxKind | null | undefined) };
  if (Array.isArray(draft.selectedPetIds)) {
    out.selectedPetIds = draft.selectedPetIds.filter((id): id is string => typeof id === "string" && id.length > 0);
  }
  if (draft.photoProofTouched === true && typeof draft.requirePhotoProof === "boolean") {
    out.requirePhotoProof = draft.requirePhotoProof;
  }
  const days = cleanWeekdays(draft.recurrenceDays);
  if (days) out.recurrenceDays = days;
  const weeks = cleanWeeks(draft.recurrenceWeeks);
  if (weeks !== undefined) out.recurrenceWeeks = weeks;
  if (typeof draft.seriesSplitOk === "boolean") out.seriesSplitOk = draft.seriesSplitOk;
  if (typeof draft.offerResponseHours === "number" && OFFER_HOURS.has(draft.offerResponseHours)) {
    out.offerResponseHours = draft.offerResponseHours;
  }
  if (draft.priceMode === "price" || draft.priceMode === "quotes") out.priceMode = draft.priceMode;
  const quoteWindow = QUOTE_WINDOWS.find((w) => w.value === draft.quoteWindowHours);
  if (quoteWindow) out.quoteWindowHours = quoteWindow.value;
  return out;
}

/** The job row fields a repost reads beyond the basics (JOB-046). */
export interface RebookRow {
  category: string;
  tax_kind?: string | null;
  credential_tier?: number | null;
  require_photo_proof?: boolean | null;
  is_group_job?: boolean | null;
  helpers_needed?: number | null;
  is_urgent?: boolean | null;
  urgent_fee?: number | null;
  recurrence_days?: number[] | null;
  recurrence_weeks?: number | null;
  series_split_ok?: boolean | null;
}

interface RebookExtras {
  taxKind: PostTaxKind | null;
  credentialTier: number;
  /** null: the old row has no answer, so the category default stands. */
  requirePhotoProof: boolean | null;
  isGroupJob: boolean;
  helpersNeeded?: string;
  isUrgent: boolean;
  urgentFee?: string;
  recurrenceDays?: number[];
  recurrenceWeeks?: number;
  seriesSplitOk: boolean;
}

/**
 * JOB-046: what a repost copies beyond the title, words, address and price. "Licensed only", the taxed-work
 * answer, photo proof, the crew, urgent and the repeat days came back reset, so a licensed electrician's repost read
 * "anyone can apply" and a carpet-cleaning repost charged no sales tax.
 */
export function rebookExtras(row: RebookRow): RebookExtras {
  const tier = Number(row.credential_tier ?? 0);
  return {
    taxKind: taxKindFor(row.category, row.tax_kind as PostTaxKind | null | undefined),
    credentialTier: Number.isInteger(tier) && tier >= 0 ? tier : 0,
    requirePhotoProof: typeof row.require_photo_proof === "boolean" ? row.require_photo_proof : null,
    isGroupJob: row.is_group_job === true,
    helpersNeeded: row.is_group_job === true && Number.isInteger(row.helpers_needed) && (row.helpers_needed as number) >= 2
      ? String(row.helpers_needed)
      : undefined,
    isUrgent: row.is_urgent === true,
    urgentFee: row.is_urgent === true && typeof row.urgent_fee === "number" && row.urgent_fee > 0 ? String(row.urgent_fee) : undefined,
    recurrenceDays: cleanWeekdays(row.recurrence_days),
    recurrenceWeeks: cleanWeeks(row.recurrence_weeks),
    seriesSplitOk: row.series_split_ok === true,
  };
}

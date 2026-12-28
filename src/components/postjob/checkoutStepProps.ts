// CheckoutStep's props, split out of CheckoutStep.tsx for the component size ratchet (land #5149). Types only.
import type { HelprActivity } from "@/hooks/useHelprActivity";
import type { PostJobScreen } from "./postJobScreens";
import type { ReactNode } from "react";
import type { JobTaxKind } from "./detailsSection/TaxKindQuestion";

export interface CheckoutStepProps {
  title: string;
  description: string;
  categoryLabel: string;
  /** Raw category KEY (e.g. "assembly") — drives LA sales-tax classification.
   *  `categoryLabel` is the display string and can't be matched against the
   *  taxable-category list. */
  category: string;
  /** The poster's taxed-kind answer (jobs.tax_kind, Q2083, owner Option 1); null = neither. */
  taxKind?: string | null;
  /** FTU-1723: the taxed-work answer is picked here, by the total it changes, not beside the title on step 1. */
  setTaxKind?: (next: JobTaxKind | null) => void;
  imagePreviews: string[];
  /** The picked scope video's blob: preview (A2-B6), or null. */
  scopeVideoUrl?: string | null;
  streetAddress: string;
  city: string;
  addrState: string;
  zipCode: string;
  dateNeeded: string;
  /** Q2408 "Any time this week": the window's last day (null for one day). The When row prints the window as every card does ("Any day Nov 5-11"); a Repeats job keeps its first visit. */
  dateWindowEnd?: string | null;
  startTime: string;
  estimatedHours: string;
  isFlexibleSchedule: boolean;
  specialRequirements: string;
  /** JPO-08: the public "Materials I'll provide" note, or null when there is none. */
  materials?: string | null;
  isRecurring: boolean;
  /** A crew job and its size (A2-C33: the Total row says how the budget splits). */
  isGroupJob?: boolean;
  helpersNeeded?: number;
  /** FTU-0296: shown on the glance card when set. */
  credentialTier?: number;
  requirePhotoProof?: boolean;
  petCount?: number;
  /** FTU-0296: the picked pets' names when the pets list is loaded; the count shows otherwise. */
  petNames?: string[];
  /** FTU-0296: a glance-card row's label opens its form screen (CheckoutStepView's step-bar pick). */
  onEditRow?: (screen: PostJobScreen) => void;
  /** FTU-0275: a direct offer's Helpr (raw name; "" when the profile has none), or null when the post is open to all. */
  offerToHelperName?: string | null;
  /** FTU-0275: the offer's first-look window, in hours. */
  offerResponseHours?: number;
  recurrenceInterval: string;
  recurrenceEndDate: string;
  recurrenceDays: number[];
  recurrenceWeeks: number;
  isUrgent: boolean;
  urgentFeeNum: number;
  budgetNum: number;
  /** Parish-scoped helpr-activity signal, or null when not meaningful. */
  helprActivity: HelprActivity | null;
  customerFeeAmount: number;
  /** Q362: card fee on the urgent bonus, paid on top so the Helpr gets all of it (dollars). */
  urgentCardFeeAmount?: number;
  /** One-time account-setup fee, in dollars — 0 once the poster has paid it. */
  onboardingFeeAmount: number;
  totalCharge: number;
  /* ── gift card ───────────────────────────────────────────────
     A gift-funded post is priced by `redeem_gift_card` + create-payment's
     gift card branch, NOT by the tier/fee/tax path the rest of this card assumes:
     the gift covers `budget + urgent_fee`, the service fee and the one-time
     setup fee are waived, and no sales tax is charged. `totalCharge` already
     arrives correct for that path (useJobDerived); these props let the
     breakdown SHOW the arithmetic behind it instead of printing a total the
     lines above don't add up to. */
  /** True when a usable gift is being applied to this post. */
  hasGift?: boolean;
  /** Dollars of the gift actually consumed by this job. */
  giftAppliedAmount?: number;
  /** Face value of the gift — larger than applied when it outruns the job. */
  giftCreditAmount?: number;
  /** A gift id is in the URL but hasn't resolved yet. */
  giftLoading?: boolean;
  /** A gift id was supplied that the server would refuse. */
  giftUnavailable?: boolean;
  confirmed: boolean;
  setConfirmed: (v: boolean) => void;
  /** Opt-in to saving the card for off-session future use (Stripe `setup_future_usage`). */
  saveCardForFuture?: boolean;
  setSaveCardForFuture?: (v: boolean) => void;
  /** card_hold_at_post is on (Q2399): the hold checkout keeps the card off-session anyway (cardHoldPlan.ts), so the
   *  save row says that and offers only "next time" (fix queue 12-03 JOB-100). */
  cardHoldOn?: boolean;
  saving: boolean;
  uploading: boolean;
  uploadProgress?: { done: number; total: number } | null;
  onSubmit: () => void;
  /** A2-C32: Review opened from Get quotes: the glance rows only (no price yet), then "Ask for quotes". */
  quoteAsk?: { sending: boolean; onAsk: () => void };
  /** FTU-1436 (audit 12-03): one line shown just above the confirm box and the button (the poster's first-offer ID line). */
  beforeConfirm?: ReactNode;
  /** Preferred helper stub — shown as a "Send to [name] first?" shortcut
   *  when the poster has a trusted repeat helper set on their profile. */
  /** Whether the "send to preferred helper first" checkbox is checked. */
  /** Callback when the checkbox changes. */
}

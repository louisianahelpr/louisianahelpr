import { KeptDeclutterNote, LostMediaNote } from "./KeptPostNotes";
import { CheckoutStep } from "@/components/postjob/CheckoutStep";
import { PostJobStepHeader } from "@/components/postjob/PostJobStepHeader";
import { PostJobPreviewCard, previewDetailsOf } from "@/components/postjob/PostJobPreviewCard";
import { POST_JOB_DESKTOP_GRID, PostJobStepRail } from "@/components/postjob/PostJobStepRail";
import { FORM_PAGE_OF, type PostJobScreen } from "@/components/postjob/postJobScreens";
import { useAskForQuotes } from "@/components/quotes/PostJobQuoteChoice";
import { FirstPostGuarantee } from "@/components/guarantee/FirstPostGuarantee";
import { useContext, type ReactNode } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { petProfilesQueryKey } from "@/pages/profile/petProfiles/petProfilesQuery";
import { bankPayAllowed, bankPayShown } from "../../../supabase/functions/_shared/cardHoldPlan";
import { giftRestInLang, postPromiseChargeInLang } from "@/lib/postPromiseInLang";
import { materialsNoteForPost } from "./postJobFormHelpers";
import type { usePostJobForm } from "./usePostJobForm";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";
import { posterIdFirstLine, usePosterIdComesFirst } from "@/lib/posterIdAtOffer";

interface CheckoutStepViewProps {
  form: ReturnType<typeof usePostJobForm>;
}

/**
 * STEP 2: order summary / checkout. Thin wrapper that wires the
 * usePostJobForm state into the existing CheckoutStep component.
 *
 * A DETAILS → REVIEW AND PAY step rail (CheckoutStepIndicator) used to sit
 * at the top. Removed on owner instruction (2026-10-01: "Remove detail and
 * review and pay at the top"); the page-header arrow is the way back to the
 * form. It was the indicator's only consumer, so the component went with it.
 *
 * The `gift*` props are load-bearing, not decoration: without them this screen
 * quoted the full budget + service fee + tax while create-payment settled the
 * post from the gift and charged $0. A total that isn't the total is a trust
 * bug even when the surprise is pleasant.
 */
type QuoteAsk = { sending: boolean; onAsk: () => void };

/** Review opened from Get quotes (A2-C32): sends the request with the window picked on screen 5. Mounted only
 *  then, so the plain Review never touches the router or query hooks the ask needs. */
function WithQuoteAsk({ form, children }: CheckoutStepViewProps & { children: (ask: QuoteAsk) => ReactNode }) {
  const quotes = useAskForQuotes(form.quoteWindowHours);
  const onAsk = () => void quotes.ask({
    title: form.title, description: form.description, category: form.category, streetAddress: form.streetAddress,
    city: form.city, addrState: form.addrState, zipCode: form.zipCode, dateNeeded: form.dateNeeded,
    startTime: form.startTime, isFlexibleSchedule: form.isFlexibleSchedule, estimatedHours: form.estimatedHours,
    parish: form.parish, taxKind: form.taxKind,
    imageFiles: form.imageFiles, credentialTier: form.credentialTier, requirePhotoProof: form.requirePhotoProof,
  });
  return <>{children({ sending: quotes.sending, onAsk })}</>;
}

/** FTU-0296: the picked pets' names from the pets list PetPicker already loaded (no new read). Empty when not loaded. */
function usePickedPetNames(ids: string[]): string[] {
  const qc = useContext(QueryClientContext);
  if (!qc || ids.length === 0) return [];
  const all = qc.getQueriesData<Array<{ id: string; name: string }>>({ queryKey: [petProfilesQueryKey(null)[0]] })
    .flatMap(([, pets]) => pets ?? []);
  return ids.map((id) => all.find((p) => p.id === id)?.name ?? "").filter(Boolean);
}

/** IPH-01: back from Stripe the poster is down at the Pay button; what happened is said at the top, so it is brought into
 *  view once, when it appears (a module function, so the ref runs on mount only). */
const bringIntoView = (note: HTMLElement | null) => note?.scrollIntoView?.({ block: "center" });

export function CheckoutStepView({ form }: CheckoutStepViewProps) {
  const { t: tr } = useLanguage();
  const petNames = usePickedPetNames(form.selectedPetIds ?? []);
  // Q2399 (owner 2026-10-25): with card_hold_at_post (read once in
  // usePostJobForm) the card is HELD when the job posts and charged only at
  // the hire (create-payment). A bank payment cannot be held, so it is still
  // charged when the job posts.
  const cardHoldOn = form.cardHoldOn === true;
  // JOB-112 (owner 12-22): bank is on the payment page only for a job 7 or more days out.
  const bankShown = bankPayShown({ cardHoldOn, dateNeeded: form.dateNeeded, startTime: form.startTime, amountCents: Math.round(form.totalCharge * 100), category: form.category, taxKind: form.taxKind });
  // FTU-1436 / FTU-1701 (audit 12-03): a post that names a Helpr is a direct offer, and an unverified poster's offer is
  // refused for the ID check (identity_required_to_offer). They read one line here first, above the confirm box, not
  // only a refusal after Continue. Information only: the server still decides.
  const posterIdFirst = usePosterIdComesFirst(!!form.offerToHelperId);
  // From Review, a passed form step is tappable too (owner 2026-10-25): the form keeps what was typed.
  // The phone's step bar and the desktop rail share this one rule, as on the form steps.
  const canPick = (s: PostJobScreen) => FORM_PAGE_OF[s] !== undefined && s !== "kind";
  const pick = (s: PostJobScreen) => {
    if (s === "groups") form.setCategoryGroup(null);
    const p = FORM_PAGE_OF[s];
    if (!p) return;
    form.setFormPage(p);
    form.setStep("form");
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  };
  return (
    // A2-L13 (audit 2026-10-28): Review sits in the same board 166 columns as the form steps. Without
    // them, at 1440 it dropped the step rail and the post preview and its rows ran about 1144px wide.
    <div key="checkout-step" className={POST_JOB_DESKTOP_GRID}>
      <PostJobStepRail screen="review" canPick={canPick} onPick={pick} />
      <div className="min-w-0 space-y-section">
      {/* Screen 7 of 7 (board 46). The card is charged when the job posts
          (create-payment, automatic capture; design-b handoff), so this
          screen says pay, never "nothing is charged now". Under
          card_hold_at_post (Q2399) the card is charged only at the hire, and it says so. */}
      <PostJobStepHeader
        screen="review"
        question={tr("postJob.f.lookGood")}
        canPick={canPick}
        onPick={pick}
        helper={
          form.quoteReview
            ? tr("postJob.m.checkQuotes")
            // A post a gift card covers in full charges $0: no "pay" line then.
            : form.totalCharge > 0
            // JOB-099: a gift that covers part of the job says what happens to the rest (held like any card job).
            ? form.hasGift
              ? tr("postJob.m.checkJob", { rest: giftRestInLang(cardHoldOn, bankPayAllowed(form.dateNeeded, form.startTime)) })
              : cardHoldOn
              // FTU-0286 / JOB-114: when you're charged only; the hold is said once, by the pay card or the button's line.
              ? tr("postJob.m.checkJob", { rest: postPromiseChargeInLang(bankShown) })
              : tr("postJob.m.checkChargedAtPostReview")
            : tr("postJob.m.checkThenPost")
        }
      />
      {/* The PostingQualityMeter ("Post quality: Good 73%" + a checklist) used
          to sit here. Removed on owner instruction: this is the pay screen, and
          grading the post at the moment of payment asks the poster to go back
          and rewrite rather than to buy. Advice about a stronger post belongs in
          step 1, next to the fields it is judging — not above the total. The
          component and its usePostingQuality hook had no other callers, so both
          were deleted with it. */}
      {/* FTU-0292: the "Finish posting your job" notice opens here with the post they started. */}
      {form.isFinishing && !form.checkoutCancelled && (
        <p className="font-sans text-ds-13 text-foreground" data-testid="finish-line">{tr("postJob.finishLine")}</p>
      )}
      {/* JOB-049: back from Stripe's page without paying. */}
      {form.checkoutCancelled && (
        <p ref={bringIntoView} className="font-sans text-ds-13 text-foreground" role="status" data-testid="checkout-cancelled-note">{tr("postJob.leftCheckout")}</p>
      )}
      {/* IPH-01: the payment page is gone and the server could not be asked, so neither answer is claimed. */}
      {form.checkoutUnchecked && !form.checkoutCancelled && (
        <p ref={bringIntoView} className="font-sans text-ds-13 text-foreground" role="status" data-testid="checkout-unchecked-note">{tr("postJob.leftUnchecked")}</p>
      )}
      <LostMediaNote form={form} />
      <KeptDeclutterNote form={form} />
      {/* First post (B59): the Helpr Guarantee, said plainly, from one shared constant. */}
      <FirstPostGuarantee oneHelpr={!form.isGroupJob} firstPost={form.isFirstPost === true} />
      {form.quoteReview ? <WithQuoteAsk form={form}>{(ask) => checkout(ask)}</WithQuoteAsk> : checkout()}
      </div>
      <aside className="hidden xl:block sticky top-6">
        {/* A Get quotes Review shows no price (A2-C32): the preview drops the budget, as on the form steps. */}
        <PostJobPreviewCard title={form.title} category={form.category} photo={form.imagePreviews?.[0]} budget={form.quoteReview ? 0 : form.budgetNum} details={previewDetailsOf(form)} />
      </aside>
    </div>
  );

  function checkout(quoteAsk?: QuoteAsk) {
    // JOBS-18: a quote request carries the photos, the license choice and one day. What it does not carry is left off
    // its Review and said once, instead of being listed and then lost.
    const materials = materialsNoteForPost({ includeMaterials: !!form.includeMaterials, materialsNote: form.materialsNote ?? "" });
    const leftOut = quoteAsk && (!!form.scopeVideoPreviewUrl || !!form.specialRequirements?.trim() || !!materials || !!form.selectedPetIds?.length);
    return (
      <>
      {leftOut && <p data-quote-left-out="" className="text-ds-13 text-muted-foreground">{tr("postJob.m.quoteLeftOut")}</p>}
      <CheckoutStep
        quoteAsk={quoteAsk}
        beforeConfirm={
          posterIdFirst ? (
            <p className="font-sans text-ds-13 font-semibold text-foreground" data-offer-poster-id-first="">
              {posterIdFirstLine()}
            </p>
          ) : null
        }
        title={form.title}
        description={form.description}
        categoryLabel={form.categoryLabel}
        category={form.category}
        taxKind={form.taxKind}
        setTaxKind={form.setTaxKind}
        imagePreviews={form.imagePreviews}
        scopeVideoUrl={quoteAsk ? null : form.scopeVideoPreviewUrl}
        streetAddress={form.streetAddress}
        city={form.city}
        addrState={form.addrState}
        zipCode={form.zipCode}
        dateNeeded={form.dateNeeded}
        dateWindowEnd={quoteAsk ? null : form.dateWindowEnd}
        startTime={form.startTime}
        estimatedHours={form.estimatedHours}
        isFlexibleSchedule={form.isFlexibleSchedule}
        specialRequirements={quoteAsk ? "" : form.specialRequirements}
        materials={quoteAsk ? null : materials}
        isRecurring={form.isRecurring}
        isGroupJob={form.isGroupJob}
        helpersNeeded={parseInt(form.helpersNeeded) || 2}
        credentialTier={form.credentialTier}
        requirePhotoProof={form.requirePhotoProof}
        petCount={quoteAsk ? 0 : form.selectedPetIds?.length ?? 0}
        petNames={petNames}
        onEditRow={(s) => { if (canPick(s)) pick(s); }}
        offerToHelperName={form.offerToHelperId ? form.offerToHelperName : null}
        offerResponseHours={form.offerResponseHours}
        recurrenceInterval={form.recurrenceInterval}
        recurrenceEndDate={form.recurrenceEndDate}
        recurrenceDays={form.recurrenceDays}
        recurrenceWeeks={form.recurrenceWeeks}
        isUrgent={quoteAsk ? false : form.isUrgent}
        urgentFeeNum={form.urgentFeeNum}
        budgetNum={form.budgetNum}
        helprActivity={form.helprActivity}
        customerFeeAmount={form.customerFeeAmount}
        urgentCardFeeAmount={form.urgentCardFeeAmount}
        onboardingFeeAmount={form.onboardingFeeAmount}
        totalCharge={form.totalCharge}
        hasGift={form.hasGift}
        giftAppliedAmount={form.giftAppliedAmount}
        giftCreditAmount={form.giftCreditAmount}
        giftLoading={form.giftLoading}
        giftUnavailable={form.giftUnavailable}
        confirmed={form.confirmed}
        setConfirmed={form.setConfirmed}
        saveCardForFuture={form.saveCardForFuture}
        cardHoldOn={cardHoldOn}
        setSaveCardForFuture={form.setSaveCardForFuture}
        saving={form.saving || form.redirecting}
        uploading={form.uploading}
        uploadProgress={form.uploadProgress}
        // Straight to payment: no photo, phone or birthday prompt first
        // (owner, 2026-10-14, "no later prompt").
        onSubmit={form.handleSubmit}
      />
      </>
    );
  }
}

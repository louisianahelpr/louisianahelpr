import { jobFeeModelFor, serviceFeeCentsFor } from "@/lib/jobCheckout";

// Moved out of TermsSection.tsx (componentSizeRatchet, 12-15) with V-597; TermsSection reads all three.
/**
 * THE POSTER PAYS NOTHING ON TOP (owner 2026-10-20: the Terms describe the
 * current flat model). It says "no per-job posting fee", never a bare "no fee"
 * beside a fee that is charged (a misleading representation: FTC Act s.5, 15
 * U.S.C. 45(a); Louisiana Unfair Trade Practices Act, La. R.S. 51:1405). The
 * one-time account setup fee it used to name is retired (owner 2026-12-15,
 * audit V-006: platform_settings.onboarding_fee_cents is 0, nothing charged
 * since 10-30), so the sentence no longer mentions it. Read from the checkout's own fee functions at the
 * DEFAULT switch state (jobs_poster_fee off): if that ever charges a poster
 * fee, this sentence stops claiming none (termsPosterPaysNothing guards it).
 * If jobs_poster_fee is switched on for everyone, the Terms must change first
 * (Q2264): the fallback below is a guard, not a complete Terms text (the Helpr
 * fee lines would also be wrong on the poster-fee model).
 */
export const POSTER_FEE_ON_DEFAULT_CENTS = serviceFeeCentsFor(jobFeeModelFor({ switchOn: false }), 10_000, false);
export const POSTER_PAYS_SENTENCE =
  POSTER_FEE_ON_DEFAULT_CENTS === 0
    ? "There is no per-job posting fee: the poster pays the job price (and any urgent bonus they add) and nothing on top, apart from sales tax where it applies."
    : "The poster pays the job price plus the service fee shown at checkout, before they pay.";
/**
 * V-597 (audit 12-3): the short version's fee point was one ~60-word sentence ("nothing on top, apart from ...") that
 * read like hidden fees. It is now short labelled points, one per question (hiring, doing jobs,
 * Declutter), saying the same things: no per-job fee, the job price plus any urgent bonus and sales tax, nothing else
 * (the one-time setup fee is retired, owner 2026-12-15, V-006). The long "Posting a job" row keeps POSTER_PAYS_SENTENCE. Same default-model condition, so the
 * short version never claims no poster fee where the checkout charges one (termsPosterPaysNothing).
 */
export const POSTER_PAYS_SHORT =
  POSTER_FEE_ON_DEFAULT_CENTS === 0
    ? "Hiring: posting a job has no per-job fee. If you hire, you pay the job price, any urgent bonus you choose to add for a faster yes, and sales tax where it applies. Nothing else is added."
    : POSTER_PAYS_SENTENCE;

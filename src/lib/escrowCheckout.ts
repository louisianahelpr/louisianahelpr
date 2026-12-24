/**
 * THE one door to an escrow checkout: create-payment { action: 'escrow' }.
 * Post a Job (useJobSubmit.startPayment) and a booked quote
 * (src/pages/quotes/QuoteRequestPage.tsx) both call this, so a job is only
 * ever funded one way: create-payment charges jobs.budget for the job id it
 * is given and the webhook flips payment_status to 'escrow'. Nothing here
 * decides a price.
 */
import { supabase } from "@/integrations/supabase/client";
import { isNativePlatform } from "@/lib/nativeInit";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { functionErrorMessage } from "@/lib/supabaseResult";
import type { JobFeeQuote } from "@/lib/jobCheckout";
import { checkoutPageFrom, CheckoutRefusedError, type CheckoutPage } from "@/lib/payments/checkoutPage";

export interface EscrowCheckoutOptions {
  /** Ask Stripe to save the card (forced for a recurring series by the caller). */
  saveCardForFuture?: boolean;
  /** Gift card redemption: create-payment settles the gift instead of the full charge. */
  giftCardId?: string | null;
  /**
   * What this screen showed (owner 2026-10-18): the fee model and amounts.
   * create-payment refuses a poster-fee checkout whose request lacks or
   * mismatches it, so a stale screen is never charged a total it did not show.
   * Build it with buildFeeQuote (src/lib/jobCheckout.ts).
   */
  feeQuote?: JobFeeQuote;
  /**
   * Where a cancelled checkout comes back to (Q1862). create-payment accepts
   * only a quote request page (/quotes/request/<uuid>) and refuses any
   * other; omitted, it is Post a Job.
   */
  returnPath?: string;
  /** Ask for Stripe's form inside our own sheet (JOB-109, asksForEmbeddedCheckout). The server may still say hosted. */
  embedded?: boolean;
}

/** create-payment's answer: a payment page (checkoutPageFrom reads which kind), or a refusal sentence in `error`. */
type EscrowCheckoutAnswer = { url?: string; error?: string; client_secret?: string; publishable_key?: string };
interface EscrowCheckoutResponse {
  data: EscrowCheckoutAnswer | null;
  error: Error | null;
}

export function requestEscrowCheckout(jobId: string, opts: EscrowCheckoutOptions = {}): Promise<EscrowCheckoutResponse> {
  return supabase.functions.invoke<EscrowCheckoutAnswer>("create-payment", {
    body: {
      action: "escrow",
      jobId,
      native: isNativePlatform,
      saveCardForFuture: !!opts.saveCardForFuture,
      ...(opts.giftCardId ? { giftCardId: opts.giftCardId } : {}),
      ...(opts.feeQuote ? { feeQuote: opts.feeQuote, payInFour: opts.feeQuote.payInFour } : {}),
      ...(opts.returnPath ? { returnPath: opts.returnPath } : {}),
      ...(opts.embedded ? { embedded: true } : {}),
    },
  });
}

/**
 * Open the escrow checkout for `jobId` and hand the member to Stripe. Throws
 * an EscrowCheckoutError carrying the server's own sentence on a refusal, so the caller can
 * show it. Used by the quote screens; Post a Job keeps its own retry handling
 * around requestEscrowCheckout (useJobSubmit.startPayment).
 */
/** A refusal from create-payment, carrying the server's own sentence. */
export class EscrowCheckoutError extends CheckoutRefusedError {
  constructor(message: string) {
    super(message);
    this.name = "EscrowCheckoutError";
  }
}

export async function openEscrowCheckout(
  jobId: string,
  opts: EscrowCheckoutOptions = {},
  openPage: (page: CheckoutPage) => Promise<void> = openHosted,
): Promise<void> {
  await openPage(await pageOf(await requestEscrowCheckout(jobId, opts)));
}

/** Stripe's hosted page for the same job, when our own sheet cannot load. create-payment retires the first session. */
export async function hostedEscrowPage(jobId: string, opts: EscrowCheckoutOptions = {}): Promise<CheckoutPage> {
  return pageOf(await requestEscrowCheckout(jobId, { ...opts, embedded: false }));
}

/** JOB-110: the Checkout page that holds the poster's card again before the first hold ends (nothing is charged). */
export async function openCardReconfirm(jobId: string): Promise<void> {
  await openHosted(await pageOf(await supabase.functions.invoke<{ url?: string; error?: string }>("create-payment", {
    body: { action: "reconfirm_card_hold", jobId, native: isNativePlatform },
  })));
}

async function pageOf({ data, error }: EscrowCheckoutResponse): Promise<CheckoutPage> {
  const page = data ? checkoutPageFrom(data) : null;
  const refusal = data?.error;
  if (error || typeof refusal === "string" || !page) {
    const msg =
      typeof refusal === "string" && refusal.trim()
        ? refusal
        : error
          ? await functionErrorMessage(error, "Payment setup failed.")
          : "Payment setup failed.";
    throw new EscrowCheckoutError(msg);
  }
  return page;
}

async function openHosted(page: CheckoutPage): Promise<void> {
  // Only a caller that renders the sheet (useCheckoutPage) asks for an embedded page.
  if (page.kind !== "hosted") throw new EscrowCheckoutError("Payment setup failed.");
  await openExternalUrl(page.url);
}

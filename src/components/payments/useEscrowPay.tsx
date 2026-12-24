/**
 * Pays for a job from a page other than Post a Job (the quote request page): Stripe's hosted page as before, or, for
 * the people the `embedded_checkout` switch covers, Stripe's form in our own sheet (JOB-109). Render `sheet` once, in
 * a component that outlives the button: a request turning "booked" unmounts the button that started the payment.
 */
import { useCallback, type ReactNode } from "react";
import { useFeature } from "@/hooks/useFeature";
import { hostedEscrowPage, openEscrowCheckout, type EscrowCheckoutOptions } from "@/lib/escrowCheckout";
import { asksForEmbeddedCheckout } from "@/lib/payments/checkoutPage";
import { useCheckoutPage } from "./useCheckoutPage";

export type EscrowPay = (jobId: string, opts?: EscrowCheckoutOptions) => Promise<void>;

/** `onSheetClosed`: our own sheet was closed, so refetch. Not called for the hosted page, which never had a callback here. */
export function useEscrowPay(onSheetClosed: () => void): { pay: EscrowPay; sheet: ReactNode } {
  const embedded = asksForEmbeddedCheckout(useFeature("embedded_checkout"));
  const { open, sheet } = useCheckoutPage();
  const pay = useCallback<EscrowPay>(
    (jobId, opts = {}) =>
      embedded
        ? openEscrowCheckout(jobId, { ...opts, embedded }, (page) =>
            page.kind === "embedded" ? open(page, onSheetClosed, () => hostedEscrowPage(jobId, opts)) : open(page))
        : openEscrowCheckout(jobId, opts),
    [embedded, open, onSheetClosed],
  );
  return { pay, sheet };
}

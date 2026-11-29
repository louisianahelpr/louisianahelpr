import { functionErrorMessage } from "@/lib/supabaseResult";
import { checkoutPageFrom, type CheckoutPage } from "@/lib/payments/checkoutPage";

const START_FAILED = "Couldn't start your gift card. Please try again.";

/**
 * Read create-gift-card-checkout's answer into the gift's payment page: Stripe's hosted page (`{ url }`, always in the
 * app) or, on the website with the embedded_checkout switch on, Stripe's form for our own sheet (phase W, owner
 * 2026-11-27). The function's own sentence wins over a generic one; an answer with neither kind of page is a failure.
 */
export async function giftCheckoutPage({ data, error }: { data: unknown; error: unknown }): Promise<CheckoutPage> {
  if (error) throw new Error(await functionErrorMessage(error, START_FAILED));
  const body = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  if (typeof body?.error === "string" && body.error) throw new Error(body.error);
  const page = body ? checkoutPageFrom(body) : null;
  if (!page) throw new Error(START_FAILED);
  return page;
}

/**
 * FTUD-300: the buyer funnel's sub-rows in plain words. Under "Payment failed" the detail is Stripe's decline code
 * ("do_not_honor"), which meant nothing to the admin; under "Came back from the payment page" it is "paid" or "back".
 * An unknown code still shows, with its underscores as spaces, so nothing is hidden.
 */
const DETAIL_WORDS: Record<string, string> = {
  // returned_from_stripe
  paid: "Paid",
  back: "Left without paying",
  // Stripe decline codes (https://docs.stripe.com/declines/codes)
  generic_decline: "The bank said no, no reason given",
  card_declined: "The bank said no, no reason given",
  do_not_honor: "The bank said no, no reason given",
  insufficient_funds: "Not enough money on the card",
  expired_card: "The card has expired",
  incorrect_cvc: "Wrong security code",
  invalid_cvc: "Wrong security code",
  incorrect_number: "Wrong card number",
  invalid_number: "Wrong card number",
  invalid_expiry_month: "Wrong expiry date",
  invalid_expiry_year: "Wrong expiry date",
  incorrect_zip: "Wrong ZIP code",
  lost_card: "The card was reported lost",
  stolen_card: "The card was reported stolen",
  fraudulent: "Stripe blocked it as likely fraud",
  card_velocity_exceeded: "Too many tries on this card",
  authentication_required: "The bank's extra check wasn't finished",
  card_not_supported: "This kind of card can't pay here",
  currency_not_supported: "This card can't pay in US dollars",
  processing_error: "A processing error, it may work on a retry",
  try_again_later: "The bank asked to try again later",
  withdrawal_count_limit_exceeded: "The card hit its spending limit",
};

export function funnelDetailWords(detail: string | null | undefined): string {
  const d = (detail ?? "").trim();
  return DETAIL_WORDS[d] ?? d.replace(/_/g, " ");
}

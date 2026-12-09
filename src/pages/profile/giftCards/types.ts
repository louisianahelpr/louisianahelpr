// ─── Local types (until schema is regenerated from live DB) ──────────────────
export type GiftCardRow = {
  id: string;
  donor_id: string;
  recipient_id: string | null;
  recipient_email: string | null;
  amount: number;
  status: string;
  payment_status: string | null;
  message: string | null;
  category: string | null;
  parish: string | null;
  claim_token: string | null;
  job_id: string | null;
  expires_at: string | null;
  created_at: string;
  redeemed_at: string | null;
  /** FTU-1383: set on the leftover row a partial use splits off; the original is marked redeemed. */
  parent_credit_id?: string | null;
  /** FTU-1383: a row a cancelled job or Declutter order put back (not a split leftover). */
  restored_from_job_id?: string | null;
  restored_from_declutter_order_id?: string | null;
  /** FTU-1383: set on a split child when the parent was lowered to what it paid. */
  split_for_job_id?: string | null;
  split_for_shop_order_id?: string | null;
  split_for_declutter_order_id?: string | null;
  /** FTU-1350: what the sender picked on the form (gift_cards.occasion / design_id), so the recipient sees it too. */
  occasion?: string | null;
  design_id?: string | null;
  donor?: { full_name: string | null } | null;
  /** FTU-0663: "First L." of a recipient the sender picked by name; null when the sender typed the email. */
  recipient_label?: string | null;
  /** FTU-0663: the claimed recipient's display name (get_safe_profiles), for the sender's list. */
  recipient?: { full_name: string | null } | null;
  /** FTU-0676: set on a row a Stripe checkout bought (get_my_sent_gift_cards returns it); a split or restored row has none. */
  stripe_session_id?: string | null;
};

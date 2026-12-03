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
  donor?: { full_name: string | null } | null;
};

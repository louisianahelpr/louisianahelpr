/**
 * SET-01: what a member would lose by deleting their account, as delete-own-account answers it (`holdings`, from
 * supabase/functions/_shared/accountHoldings.ts). Null when an older deploy sent none.
 */
export interface AccountHoldings {
  giftCents: number;
  referralCents: number;
  openPosts: number;
  liveListings: number;
  boosts: number;
}

const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

export function readHoldings(body: unknown): AccountHoldings | null {
  const raw = (body as { holdings?: unknown } | null)?.holdings;
  if (!raw || typeof raw !== "object") return null;
  const h = raw as Record<string, unknown>;
  return {
    giftCents: count(h.gift_cents),
    referralCents: count(h.referral_cents),
    openPosts: count(h.open_posts),
    liveListings: count(h.live_listings),
    boosts: count(h.boosts),
  };
}

/** Gift card money is not lost: it goes back to whoever bought the card (owner 2026-12-30). */
export const moneyLostCents = (h: AccountHoldings): number => h.referralCents;

/**
 * SET-01 (settings audit 12-27): what a member would lose by deleting their account, read before anything is erased.
 *
 * Gift card money: purge_user_data clears a claimed card's recipient_email and the foreign key clears recipient_id, so
 * claim-gift-card refuses the card from then on and nobody can spend it. The delete screen never said so. Money is
 * counted here, shown with its exact amount, and delete-own-account refuses until the member has agreed to lose at
 * least that much (accepted_loss_cents). A card emailed to them but never claimed keeps its address and is not lost.
 *
 * Money still on its way to the member, money they owe, booked jobs and sales with money held are NOT here: those
 * refuse the delete outright (findActiveWork, findFeeDebtOwed in accountPurge.ts).
 */

/** Gift statuses that still hold money: ready to spend, or set aside on a checkout that has not finished. */
const UNSPENT_GIFT_STATUSES = ["sent", "available", "reserved"];

export interface AccountHoldings {
  /** Unspent gift card money, in cents. */
  gift_cents: number;
  /** Referral bonus not cashed out yet, in cents. */
  referral_cents: number;
  /** Open job posts nobody is hired on: they come down. */
  open_posts: number;
  /** Declutter items for sale now: they come down. */
  live_listings: number;
  /** Jobs and items with boost time left: it ends with them. */
  boosts: number;
}

export type HoldingsResult = { ok: true; holdings: AccountHoldings } | { ok: false; detail: string };

interface ReadError { code?: string | null; message: string }

/** A missing TABLE only (migration lag): it holds nothing. Never a missing column, which fails closed. */
const tableAbsent = (e: ReadError) => e.code === "42P01" || e.code === "PGRST205";

/** PostgREST answers at most this many rows: a full page could hide money past it, so it fails closed. */
const ROW_CAP = 1000;

const cents = (amount: unknown): number => Math.round(Number(amount ?? 0) * 100) || 0;

/** Fails closed: an unreadable money table is never "nothing to lose". */
// deno-lint-ignore no-explicit-any
export async function readAccountHoldings(admin: any, userId: string): Promise<HoldingsResult> {
  const gifts = await admin.from("gift_cards").select("id, amount")
    .eq("recipient_id", userId).eq("payment_status", "paid").in("status", UNSPENT_GIFT_STATUSES).limit(ROW_CAP);
  if (gifts.error && !tableAbsent(gifts.error)) return { ok: false, detail: `gift cards: ${gifts.error.message}` };
  const bonus = await admin.from("referral_credits").select("id, amount")
    .eq("user_id", userId).eq("redeemed", false).limit(ROW_CAP);
  if (bonus.error && !tableAbsent(bonus.error)) return { ok: false, detail: `referral credits: ${bonus.error.message}` };
  const giftRows = (gifts.data ?? []) as { amount: unknown }[];
  const bonusRows = (bonus.data ?? []) as { amount: unknown }[];
  if (giftRows.length >= ROW_CAP || bonusRows.length >= ROW_CAP) return { ok: false, detail: "more money rows than one page" };

  const nowIso = new Date().toISOString();
  const posts = await admin.from("jobs").select("id, boost_expires_at").eq("customer_id", userId).eq("status", "open").limit(ROW_CAP);
  if (posts.error) return { ok: false, detail: `open posts: ${posts.error.message}` };
  const listings = await admin.from("declutter_items").select("id, bumped_until").eq("seller_id", userId).eq("status", "live").limit(ROW_CAP);
  if (listings.error && !tableAbsent(listings.error)) return { ok: false, detail: `listings: ${listings.error.message}` };
  const postRows = (posts.data ?? []) as { boost_expires_at?: string | null }[];
  const listingRows = (listings.data ?? []) as { bumped_until?: string | null }[];
  const running = (until?: string | null) => !!until && Date.parse(until) > Date.parse(nowIso);
  return {
    ok: true,
    holdings: {
      gift_cents: giftRows.reduce((sum, r) => sum + cents(r.amount), 0),
      referral_cents: bonusRows.reduce((sum, r) => sum + cents(r.amount), 0),
      open_posts: postRows.length,
      live_listings: listingRows.length,
      boosts: postRows.filter((r) => running(r.boost_expires_at)).length + listingRows.filter((r) => running(r.bumped_until)).length,
    },
  };
}

export const moneyLostCents = (h: AccountHoldings): number => h.gift_cents + h.referral_cents;

/** Has the person agreed to lose at least what is there now? A card claimed after they agreed asks again. */
export function lossAccepted(h: AccountHoldings, accepted: unknown): boolean {
  const lost = moneyLostCents(h);
  return lost === 0 || (typeof accepted === "number" && Number.isFinite(accepted) && accepted >= lost);
}

export function dollars(centsAmount: number): string {
  return `$${(centsAmount / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** For an app version that can't show the question yet: what is lost, and that the delete did not happen. */
export function moneyLostMessage(h: AccountHoldings): string {
  const parts = [
    h.gift_cents > 0 ? `${dollars(h.gift_cents)} in gift cards` : "",
    h.referral_cents > 0 ? `${dollars(h.referral_cents)} in referral bonuses` : "",
  ].filter(Boolean).join(" and ");
  return `You still have ${parts}, and it would be lost. Nothing was deleted. Use it first, or open the delete screen again to delete anyway. If you don't see that choice, update the app or contact support.`;
}

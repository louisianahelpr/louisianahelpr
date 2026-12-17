// JOB-399: the pure words of the held-then-paid tip notice, in their own file so the app tests can import them
// (heldTipRepay.ts itself reads Stripe and Deno).
/**
 * Tell the Helpr a held tip reached them: kept (the hold was released before it was pulled back) or
 * re-paid. Owner 2026-10-21: say who tipped, as "First L." (one notice text for every path).
 * JOB-399: the same words and link as the paid-tip notice (trg_notify_helper_tip): "<Name> tipped you $X",
 * "All of it is yours, for "<job>".", opening /tips/<id>.
 */
export function keptTipNotice(tipperName: string, tipId: string, amount: number | null, jobTitle: string | null): { title: string; message: string; link: string } {
  const amt = amount != null && Number.isFinite(amount) ? ` $${amount.toFixed(2)}` : "";
  return {
    title: `${tipperName} tipped you${amt}`,
    message: `All of it is yours, for "${jobTitle || "your work"}".`,
    link: `/tips/${tipId}`,
  };
}

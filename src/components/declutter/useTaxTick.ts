/**
 * The sales-tax tick, asked once (TICK-1, owner 2026-12-11). Every form that puts a listing up or saves one uses this:
 *   - `askBox`: show the four statements and the checkbox. Only once the server has said this seller never confirmed
 *     them (or the read failed, so we can't tell). False while the answer loads, so the box never flashes.
 *   - `confirm()`: called when Post, Save or Approve is tapped. True when the listing may go up. If the answer has not
 *     come back yet it is read here, so an early tap still works and a first listing is still asked; then `askBox`
 *     turns on and the form points at the box.
 * When `askBox` is false the form shows TaxByPosting by its button. The record is the server's and is sent either way.
 */
import { useState } from "react";
import { useQuery, useQueryClient, type Query } from "@tanstack/react-query";
import { fetchSellerAttested, sellerAttestedKey } from "@/lib/declutter/sellerAttested";

/** `userId` undefined: a guest, or a card with nothing to approve. Nothing is read and the box is not shown. */
export function useTaxTick(userId: string | undefined) {
  const qc = useQueryClient();
  const [attested, setAttested] = useState(false);
  const [checking, setChecking] = useState(false);
  // A tap could not read the answer: the box is needed, whatever the query below is doing.
  const [mustAsk, setMustAsk] = useState(false);
  const before = useQuery({
    queryKey: sellerAttestedKey(userId),
    queryFn: () => fetchSellerAttested(userId as string),
    enabled: !!userId,
    // Yes stays yes. A kept "no" is read again first: they may have listed since, here or on another device.
    refetchOnMount: (q: Query<boolean, Error, boolean, ReturnType<typeof sellerAttestedKey>>) => (q.state.data === true ? false : "always"),
  });
  const askBox = !!userId && before.data !== true && (mustAsk || before.isError || (before.data === false && before.isFetchedAfterMount));

  async function confirm(): Promise<boolean> {
    if (attested) return true;
    if (!userId || askBox) return false;
    if (qc.getQueryData(sellerAttestedKey(userId)) === true) return true;
    setChecking(true);
    try {
      const yes = await fetchSellerAttested(userId);
      qc.setQueryData(sellerAttestedKey(userId), yes);
      return yes;
    } catch {
      // Not silent: we can't tell if they confirmed before, so the box is shown and they can tick it and go on.
      setMustAsk(true);
      return false;
    } finally {
      setChecking(false);
    }
  }

  return { attested, setAttested, askBox, checking, confirm };
}

export type TaxTick = ReturnType<typeof useTaxTick>;

/**
 * The bunch and moving-sale screens never ask (owner 2026-12-11, 5:25 PM: "They don't need to check this just add it to
 * the terms bc I really don't even care"). Listing is the confirmation: the Terms say so ("Only your own personal
 * things"), the screen shows TaxByPosting by its button, and the list path still records it per item (attestItem in
 * lib/declutter/moves.ts, which declutter_publish_item requires).
 */
export const TAX_BY_LISTING: TaxTick = {
  attested: true,
  setAttested: () => {},
  askBox: false,
  checking: false,
  confirm: async () => true,
};

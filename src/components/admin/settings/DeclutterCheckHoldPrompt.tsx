/**
 * FTUD-59 (first-time-user Declutter audit 12-11): after an admin decides a problem on a sale that failed its check,
 * the sale leaves both cards and looks finished, but the check's payout hold stays on and freezes all the seller's pay
 * (Helpr job pay too): declutter_admin_decide_problem never touches payout_holds. So the Problems card asks right away:
 * "Lift this seller's payout hold now?", says whether other sales of theirs still wait on a check, and lifts it with
 * the same admin RPC as Payouts' Release (admin_release_payout_hold, audited in SQL), then tells Stripe as every
 * Release does. With no hold on, it says so and nothing more.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { Button } from "@/components/ui/button";
import { fetchFlaggedSales, syncStripeAfterRelease } from "@/lib/declutter/adminFlaggedSales";
import { rpcErrorMessage } from "@/components/admin/adminRpcErrorCopy";
import { userFacingError } from "@/lib/userFacingError";
import { confirmConsequential } from "@/lib/toastPolicy";

async function readHoldState(sellerId: string) {
  const holds = unwrap(await supabase.from("payout_holds").select("helper_id, reason").eq("helper_id", sellerId)) ?? [];
  const flagged = (await fetchFlaggedSales(false)) ?? [];
  return { held: holds.length > 0, othersWaiting: flagged.filter((f) => f.seller_id === sellerId).length };
}

export function CheckHoldPrompt({ sellerId, sellerName, onDone }: { sellerId: string; sellerName: string | null; onDone: () => void }) {
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ["admin-payout-holds", "check-prompt", sellerId], queryFn: () => readHoldState(sellerId), meta: { persist: false } });
  const [busy, setBusy] = useState(false);
  const who = sellerName ?? "this seller";
  if (state.isPending) return <p className="text-ds-13 text-muted-foreground" role="status">Checking {who}'s payout hold…</p>;
  if (state.isError) {
    return (
      <div className="rounded-xl border border-border p-3 text-ds-13" role="alert" data-check-hold-prompt="">
        <p>Couldn't check {who}'s payout hold. Look for them in Payout batches, Other payout holds.</p>
        <Button size="sm" variant="outline" className="mt-2" onClick={() => void state.refetch()}>Try again</Button>
      </div>
    );
  }
  if (!state.data.held) {
    return (
      <div className="rounded-xl border border-border p-3 text-ds-13" data-check-hold-prompt="" data-hold-off="">
        <p>{who}'s payouts aren't on hold. Nothing else to do.</p>
        <Button size="sm" variant="outline" className="mt-2" onClick={onDone}>OK</Button>
      </div>
    );
  }
  const others = state.data.othersWaiting;
  const lift = async () => {
    setBusy(true);
    try {
      unwrap(await supabase.rpc("admin_release_payout_hold", { p_helper_id: sellerId }));
    } catch (err) {
      setBusy(false);
      toast.error(rpcErrorMessage("admin_release_payout_hold", err) ?? userFacingError(err, "Couldn't lift the hold. Try again."));
      return;
    }
    const synced = await syncStripeAfterRelease(sellerId);
    setBusy(false);
    confirmConsequential(synced ? `Hold lifted. ${who}'s payouts start again.` : "Hold lifted, but Stripe automatic payouts couldn't be switched back on yet. It tries again every 10 minutes.");
    void qc.invalidateQueries({ queryKey: ["admin-payout-holds"] });
    void qc.invalidateQueries({ queryKey: ["declutter", "admin-flagged-sales"] });
    onDone();
  };
  return (
    <div className="space-y-2 rounded-xl border border-border p-3 text-ds-13" data-check-hold-prompt="">
      <p className="font-semibold">Lift {sellerName ? `${sellerName}'s` : "this seller's"} payout hold now?</p>
      <p className="text-muted-foreground">
        {others === 0
          ? "That was their last sale waiting on a check. The hold still freezes all their pay, Helpr jobs too."
          : `They still have ${others} ${others === 1 ? "sale" : "sales"} waiting on a check, below. You can lift it now or after you decide ${others === 1 ? "it" : "them"}.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={onDone}>Keep it on</Button>
        <Button size="sm" disabled={busy} onClick={() => void lift()}>{busy ? "Lifting…" : "Lift the hold"}</Button>
      </div>
    </div>
  );
}

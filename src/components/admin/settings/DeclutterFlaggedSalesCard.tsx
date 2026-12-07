/**
 * DEC-569 (fix queue 12-03, Q1-05): Admin > Declutter "Sales waiting on a check". When a sold listing fails its check
 * (or the check never finishes) the seller's payouts go on hold and every admin is told "lift the hold to pay them, or
 * refund the buyer". Lifting was possible on Payouts; refunding was not possible anywhere. Each row here is one such
 * sale with two answers:
 *   Looks fine: pay the seller   approves the listing; when it was the seller's last flagged sale and the hold is the
 *                                check's, the hold is lifted (and Stripe told, like every Release).
 *   Refund the buyer             opens a problem on the order, so the Problems card above refunds the buyer with its
 *                                usual choices (whose fault, a strike). Nothing is refunded by this tap alone.
 * Rows come from declutter_admin_flagged_sales (admin only, test data only with the switch, 20261207102543).
 * Guard: src/test/fixQueue1203/q1-05.flaggedSales.test.tsx.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { FallbackImg } from "@/components/declutter/FallbackImg";
import { photoPublicUrl } from "@/lib/declutter/api";
import { squarePhotoUrl, THUMB_PHOTO_PX } from "@/lib/declutter/photoSizes";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import { endSentence } from "@/lib/utils";
import {
  fetchFlaggedSales, flaggedSaleLooksFine, flaggedSaleToProblem, syncStripeAfterRelease, type FlaggedSale,
} from "@/lib/declutter/adminFlaggedSales";
import { AdminCard } from "../AdminViewShell";

type Ask = { kind: "fine" | "refund"; sale: FlaggedSale } | null;

function SaleRow({ s, busy, onAsk }: { s: FlaggedSale; busy: boolean; onAsk: (a: Ask) => void }) {
  const url = s.photo_path ? photoPublicUrl(s.photo_path) : null;
  return (
    <li data-flagged-sale={s.item_id} className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex gap-3">
        {url ? (
          <FallbackImg src={squarePhotoUrl(url, THUMB_PHOTO_PX) ?? url} retrySrc={url} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX}
            decoding="async" alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover bg-muted" />
        ) : (
          <PhotoPlaceholder icon={Package} seed={s.item_id} className="h-16 w-16 shrink-0 rounded-lg" iconClassName="h-6 w-6" />
        )}
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold [overflow-wrap:anywhere]">{s.title}</p>
          <p className="[overflow-wrap:anywhere]">Flagged: {s.flag}</p>
          <p className="text-muted-foreground">
            Order {s.order_id.slice(0, 8)}. {s.order_status === "handed_over" ? "Handed over." : "Paid, not handed over yet."}
            {s.total_cents != null ? ` Paid ${formatPrice(s.total_cents)}.` : ""}
            {s.flagged_at ? ` Flagged ${orderWhen(s.flagged_at)}.` : ""}
          </p>
          <p>Buyer: {endSentence(s.buyer_name ?? ADMIN_DELETED_ACCOUNT_LABEL)} Seller: {endSentence(s.seller_name ?? ADMIN_DELETED_ACCOUNT_LABEL)}</p>
          <p className="text-muted-foreground">{s.seller_on_hold ? "The seller's payouts are on hold." : "The seller's payouts are not on hold."}</p>
        </div>
      </div>
      {s.problem_open ? (
        <p className="font-medium">Sent to Problems. Decide it there.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onAsk({ kind: "fine", sale: s })}>Looks fine: pay the seller</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onAsk({ kind: "refund", sale: s })}>Refund the buyer</Button>
        </div>
      )}
    </li>
  );
}

export function DeclutterFlaggedSalesCard({ includeTest = false }: { includeTest?: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["declutter", "admin-flagged-sales", includeTest ? "with-test" : "real-only"],
    queryFn: () => fetchFlaggedSales(includeTest),
  });
  const [ask, setAsk] = useState<Ask>(null);
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["declutter", "admin-flagged-sales"] }),
      qc.invalidateQueries({ queryKey: ["declutter", "admin-problems"] }),
      qc.invalidateQueries({ queryKey: ["admin-payout-holds"] }),
    ]);
  };
  const fine = useMutation({
    mutationFn: async (s: FlaggedSale) => {
      const r = await flaggedSaleLooksFine(s.item_id);
      if (r.released && !(await syncStripeAfterRelease(r.seller_id))) {
        toast.error("Hold lifted, but Stripe automatic payouts could not be switched back on yet. It tries again every 10 minutes and ops has been alerted.");
      }
      return r;
    },
    onSuccess: async (r) => {
      toast.success(r.released ? "Approved. The seller's hold is lifted." : r.still_on_hold ? "Approved. The seller still has a payout hold: see Payouts." : "Approved.");
      await refresh();
    },
    onError: (e) => toast.error(declutterErrorMessage(e)),
    onSettled: () => setAsk(null),
  });
  const refund = useMutation({
    mutationFn: (s: FlaggedSale) => flaggedSaleToProblem(s.item_id),
    onSuccess: async () => {
      toast.success("Sent to Problems. Pick whose fault it was and refund the buyer there.");
      await refresh();
    },
    onError: (e) => toast.error(declutterErrorMessage(e)),
    onSettled: () => setAsk(null),
  });
  const busy = fine.isPending || refund.isPending;

  // Before the read is on the server the card stays hidden.
  if (q.data === null) return null;
  return (
    <AdminCard title="Sales waiting on a check" subtitle="These sold after our automatic check flagged them, or before the check finished. The seller's payouts wait until you decide. Look at the photo first.">
      {q.isError ? (
        <p className="text-sm" role="alert">{declutterErrorMessage(q.error)}</p>
      ) : q.isLoading ? (
        <p className="text-sm text-muted-foreground" role="status">Loading…</p>
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No sales waiting on a check.</p>
      ) : (
        <ul className="space-y-3">
          {(q.data ?? []).map((s) => <SaleRow key={s.item_id} s={s} busy={busy} onAsk={setAsk} />)}
        </ul>
      )}
      <BrandConfirmDialog
        open={!!ask}
        onOpenChange={(open) => { if (!open && !busy) setAsk(null); }}
        title={ask?.kind === "refund" ? "Refund the buyer?" : "Pay the seller?"}
        description={ask?.kind === "refund"
          ? "This opens a problem on the order. In Problems, pick whose fault it was and refund the buyer. Both sides are told we're looking at it."
          : "The listing counts as checked and the sale goes ahead. If this was the seller's last flagged sale, their payout hold is lifted. It's logged for every admin."}
        primaryLabel={busy ? "Saving…" : ask?.kind === "refund" ? "Send to Problems" : "Pay the seller"}
        primaryTone="bark"
        primaryDisabled={busy}
        onPrimary={(e) => {
          e.preventDefault();
          if (!ask) return;
          if (ask.kind === "refund") refund.mutate(ask.sale);
          else fine.mutate(ask.sale);
        }}
        secondaryLabel="Cancel"
      />
    </AdminCard>
  );
}

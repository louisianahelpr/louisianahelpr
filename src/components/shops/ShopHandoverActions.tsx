/**
 * The handover part of one Shops order card (Shops M2, migration
 * 20261018211820; owner pop-up 2026-10-18: the shop picks "left out" or "in
 * person", NO codes anywhere).
 *
 *   Shop: "Mark ready" (left out: a photo is required; in person: optional),
 *         in person "Handed over" from the ready date, and once handed over the
 *         payout line. The shop can NEVER finish its own order (owner
 *         2026-10-18 ~21:00Z): its "Handed over" (or left-out photo) only starts
 *         the buyer's 48 hours (H5, Declutter's 10-30 rule).
 *   Buyer: "I got it" (the shop is paid), "I didn't get it" (the money waits
 *         for Louisiana Helpr), and the shop's ready photo.
 *
 * Services and at-home work (shops audit 11-08 #3): always in person on the
 * server; the shop taps "Mark complete" (no ready photo), the buyer "It's done" or
 * "Something's wrong", and the 48-hour auto-confirm runs from the shop's tap.
 *
 * Loads its own handover row (one small query per card), so the screens keep
 * their one loading gate.
 */
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import type { ShopOrder } from "@/lib/shops/orders";
import {
  confirmPickup,
  fetchHandovers,
  markHandedOver,
  markReady,
  payoutText,
  shopPayoutLineShows,
  type ShopPayout,
  readyPhotoUrl,
  reportNotReceived,
  uploadReadyPhoto,
} from "@/lib/shops/handover";
import { addDays, preorderReadyFrom, shortDate } from "@/lib/shops/preorders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { buyerHandoverSafety, handoverIntro, handoverWords, isServiceOrder } from "@/lib/shops/handoverWords";
// The words payoutText and confirmPickup's refusals draw (shb.payout.*, shb.pickupErr.*; src/lib/shops/handover.ts).
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopOrders";
import { t as tr } from "@/lib/i18n/language";

const NOTE_MAX = 500;

/** Today in Louisiana (ready dates are local dates; the server uses shop_local_today()). */
function louisianaToday(now: number = Date.now()): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/**
 * SHO-255 (Shops audit 12-03, the finding's own "if it slips" step): the shop's card while a problem report is open.
 * The shop has no in-app way to give its side yet, so the card names the way to tell our team: support.
 */
function ShopProblemNotice() {
  return (
    <div className="space-y-1" data-testid="shop-handover-problem">
      <p className="text-ds-11 font-semibold">The buyer reported a problem. Louisiana Helpr looks at it before anyone is paid.</p>
      <p className="text-ds-11">
        <Link to="/support" className="font-medium text-foreground underline underline-offset-2" data-shop-problem-support="">{tr("sho.problemSideSupport")}</Link>
      </p>
    </div>
  );
}

/**
 * SHO-258 (review): `payout` is this order's shop payout row, read ONCE for the whole Shop dashboard
 * (useShopPayoutsByOrder); the card never sends its own shop_payouts request.
 */
export function ShopHandoverActions({ order, side, userId, payout }: { order: ShopOrder; side: "buyer" | "shop"; userId: string; payout?: ShopPayout | null }) {
  const qc = useQueryClient();
  const fileId = useId();
  const [confirming, setConfirming] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState("");
  // S018 (Shops audit 11-12): one optional photo with the problem report, kept on the device until "Report it".
  const [problemPhoto, setProblemPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const open = order.status === "accepted" && !!order.captured_at;
  // Services and at-home work: "Mark complete" (the jobs card owns the name "Mark done", AppliedJobCard.doneFloorFace guard), never a ready photo (shops audit 11-08 #3; the server keeps them in person).
  const service = isServiceOrder(order);
  const w = handoverWords(order);
  const handover = useQuery({
    queryKey: ["shops", "handover", order.id],
    queryFn: async () => (await fetchHandovers([order.id])).get(order.id) ?? null,
    enabled: open || order.status === "handed_over",
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["shops", "handover", order.id] });
    void qc.invalidateQueries({ queryKey: ["shops", side === "shop" ? "shop-orders" : "my-orders"] });
    void qc.invalidateQueries({ queryKey: ["shops", "payouts"] });
  };
  const onError = (err: unknown) => {
    toast.error(shopsErrorMessage(err));
    refresh();
  };

  const ready = useMutation({
    mutationFn: async (file: File | null) => markReady(order.id, file ? await uploadReadyPhoto(userId, order.id, file) : null),
    onSuccess: () => { toast.success("Marked ready. The buyer is told."); refresh(); },
    onError,
  });
  const handedOver = useMutation({
    mutationFn: () => markHandedOver(order.id),
    onSuccess: () => {
      toast(w.shopDoneToast);
      setHandingOver(false);
      refresh();
    },
    onError: (err) => { setHandingOver(false); onError(err); },
  });
  const finish = useMutation({
    mutationFn: () => confirmPickup(order.id),
    onSuccess: () => {
      toast.success("Thanks. The order is done.");
      setConfirming(false);
      refresh();
    },
    onError: (err) => { setConfirming(false); onError(err); },
  });
  const report = useMutation({
    mutationFn: () => reportNotReceived(order.id, note, problemPhoto ? { userId, file: problemPhoto } : null),
    onSuccess: () => {
      toast.success("Reported. Louisiana Helpr looks at it before anyone is paid.");
      setReporting(false);
      setNote("");
      setProblemPhoto(null);
      refresh();
    },
    onError,
  });
  const photo = useMutation({
    mutationFn: async (path: string) => {
      const url = await readyPhotoUrl(path);
      if (!url) throw Object.assign(new Error("photo_unavailable"), { userMessage: "We couldn't open the photo. Try again." });
      return url;
    },
    onSuccess: (url) => setPhotoUrl(url),
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  const reportDialog = (
    <BrandConfirmDialog
      open={reporting}
      onOpenChange={(o) => { if (!o) setReporting(false); }}
      title={service ? "Problem with the work?" : "Didn't get your order?"}
      description="Nobody is paid until Louisiana Helpr looks at it."
      primaryLabel={report.isPending ? "Sending…" : "Report it"}
      primaryDisabled={report.isPending || !note.trim()}
      onPrimary={(e) => {
        e.preventDefault();
        report.mutate();
      }}
      secondaryLabel="Not now"
    >
      <div className="space-y-1">
        <Label htmlFor={`${fileId}-note`}>What happened?</Label>
        <Textarea id={`${fileId}-note`} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} placeholder={w.buyerProblemPlaceholder} />
      </div>
      <div className="space-y-1" data-testid="shop-problem-photo">
        <HiddenFileInput
          id={`${fileId}-problem-photo`}
          accept="image/*"
          tabIndex={-1}
          disabled={report.isPending}
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            e.target.value = "";
            if (f) setProblemPhoto(f);
          }}
        />
        {problemPhoto ? (
          <p className="flex items-center gap-2 text-ds-11">
            <span className="truncate" data-testid="shop-problem-photo-name">Photo added: {problemPhoto.name}</span>
            <Button type="button" size="sm" variant="ghost" disabled={report.isPending} onClick={() => setProblemPhoto(null)}>Remove</Button>
          </p>
        ) : (
          <Button type="button" size="sm" variant="outline" disabled={report.isPending} asChild>
            <label htmlFor={`${fileId}-problem-photo`}>Add a photo (optional)</label>
          </Button>
        )}
        <p className="text-ds-11 text-muted-foreground">Only Louisiana Helpr sees the photo, not the shop.</p>
      </div>
    </BrandConfirmDialog>
  );
  const h = handover.data ?? null;
  const busy = ready.isPending || finish.isPending || report.isPending || handedOver.isPending;
  // S015 (Shops audit 11-12): a Helpr-delivered order finishes on the Helpr's drop-off, so the shop has no
  // "Handed over" tap (the server refuses it: helpr_delivers_handover), unless it fell back to pickup.
  const byHelpr = order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at;
  // SHO-253 (Shops audit 12-03): the left-out photo rules are for pickup orders only. A delivery or Helpr order is in
  // person on the server (20261206172127); an older row still marked porch must not show "Take photo and mark ready".
  const porch = order.handover_mode === "porch" && order.fulfillment === "pickup";
  const today = louisianaToday();
  const due = today >= order.ready_date;
  // Preorders (money review 11-08): the ready tap counts only from 14 days before ready-by (the server refuses earlier).
  // S032 (Shops audit 11-12): any other goods order's ready tap counts from the day before its ready date (O2), so an
  // earlier tap is not offered. A service has no ready tap (its "Mark complete" waits for the ready date itself).
  const readyFrom = h?.ready_at ? null
    : order.preorder_item_id ? preorderReadyFrom(order.ready_date)
    : !service ? addDays(order.ready_date, -1) : null;
  const tooEarly = readyFrom !== null && today < readyFrom;
  // Area 07 M2 (design audit 11-18, UI only): a half-paid custom order whose second charge failed cannot be handed
  // over until the buyer pays the rest (DepositRest says so), so the shop is offered neither "Mark ready" nor
  // "Handed over" while it waits. The money rules stay on the server.
  const restOwed = order.payment_plan === "deposit_50" && (order.balance_cents ?? 0) > 0 && !order.balance_captured_at && !!order.balance_failed_at;

  if (side === "shop" && order.status === "handed_over") {
    const p = payout ?? null;
    // SHO-254 (Shops audit 12-03): only an open problem holds the card. Once Louisiana Helpr paid the shop
    // (shops_admin_pay_shop: confirmed_how 'admin'; problem_at is never cleared), the payout line shows.
    if (h?.problem_at && !h.confirmed_at) return <ShopProblemNotice />;
    const payoutLine = p ? <p className="text-ds-11 font-semibold" data-testid="shop-payout-line">{payoutText(p)}</p> : null;
    if (h?.confirmed_how !== "admin") return payoutLine;
    return (
      <div className="space-y-1">
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-handover-admin-paid">{tr("sho.adminPaidShop")}</p>
        {payoutLine}
      </div>
    );
  }
  // SHO-258: a late cancel or no-show the shop is paid for shows its payout line too (it showed nothing).
  if (side === "shop" && order.status === "cancelled" && shopPayoutLineShows(order)) {
    const p = payout ?? null;
    return p ? <p className="text-ds-11 font-semibold" data-testid="shop-payout-line">{payoutText(p)}</p> : null;
  }
  // SHO-254: the buyer who reported a problem hears how it ended when Louisiana Helpr paid the shop.
  if (side === "buyer" && order.status === "handed_over" && h?.confirmed_how === "admin") {
    return <p className="text-ds-11 font-semibold" data-testid="shop-handover-admin-paid">{tr("sho.adminPaidBuyer")}</p>;
  }
  if (!open) return null;

  if (h?.problem_at) {
    if (side === "shop") return <ShopProblemNotice />;
    return (
      <p className="text-ds-11 font-semibold" data-testid="shop-handover-problem">
        You reported a problem. Louisiana Helpr looks at it before anyone is paid.
      </p>
    );
  }

  return (
    <div className="space-y-2" data-testid="shop-handover-actions">
      <p className="text-ds-11 text-muted-foreground">
        {handoverIntro(order)}{" "}
        {h?.ready_at ? (side === "buyer" ? "The shop marked it ready." : "You marked it ready.") : ""}
        {side === "buyer" && h?.shop_confirmed_at ? w.buyerShopSaysDone : ""}
      </p>
      {side === "buyer" && buyerHandoverSafety(order, h) && (
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-handover-safety">{buyerHandoverSafety(order, h)}</p>
      )}
      {side === "shop" && restOwed ? (
        <p className="text-ds-11 font-semibold" data-testid="shop-handover-rest-owed">
          Waiting for the buyer to pay the rest. You can mark it ready and hand it over once it&apos;s paid.
        </p>
      ) : side === "shop" && tooEarly && readyFrom ? (
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-preorder-ready-from">
          {order.preorder_item_id
            ? `This is a preorder. You can mark it ready from ${shortDate(readyFrom)}.`
            : `You can mark it ready from ${shortDate(readyFrom)}, the day before it's due.`}
        </p>
      ) : side === "shop" && service ? (
        <div className="flex flex-wrap gap-2">
          {due && !h?.shop_confirmed_at && (
            <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => setHandingOver(true)}>
              {service ? "Mark complete" : "Handed over"}
            </Button>
          )}
          <p className="w-full text-ds-11 text-muted-foreground" data-testid="shop-handover-wait">
            {h?.shop_confirmed_at ? w.shopMarkedWait : w.shopOpenWait}
          </p>
        </div>
      ) : side === "shop" ? (
        <div className="flex flex-wrap gap-2">
          <Label htmlFor={fileId} className="sr-only">Photo of the order, ready</Label>
          <input
            id={fileId}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              e.target.value = "";
              if (f) ready.mutate(f);
            }}
          />
          {/* Area 07 M1 (design audit 11-18): one primary per stage. Before the ready mark it is "Mark ready" (a
              left-out order's photo IS its ready mark); after it, "Handed over". The ready photo of an in-person
              order is an optional link, never a second big button. */}
          {porch ? (
            h?.ready_at ? (
              <InlineTextButton className="w-full text-left text-ds-13 underline" disabled={busy} onClick={() => document.getElementById(fileId)?.click()}>
                {ready.isPending ? "Saving…" : "Retake ready photo"}
              </InlineTextButton>
            ) : (
              <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => document.getElementById(fileId)?.click()}>
                {ready.isPending ? "Saving…" : "Take photo and mark ready"}
              </Button>
            )
          ) : (
            <>
              {!h?.ready_at && (
                <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => ready.mutate(null)} data-testid="shop-mark-ready">
                  {ready.isPending ? "Saving…" : "Mark ready"}
                </Button>
              )}
              {!byHelpr && due && !h?.shop_confirmed_at && (
                <Button type="button" size="sm" variant={h?.ready_at ? "default" : "outline"} className={h?.ready_at ? "btn-grad-primary" : undefined}
                  disabled={busy} onClick={() => setHandingOver(true)} data-testid="shop-handed-over">
                  Handed over
                </Button>
              )}
              <InlineTextButton className="w-full text-left text-ds-13 underline" disabled={busy} onClick={() => document.getElementById(fileId)?.click()}>
                {h?.ready_photo_path ? "Retake ready photo" : "Add a ready photo (optional)"}
              </InlineTextButton>
            </>
          )}
          <p className="w-full text-ds-11 text-muted-foreground" data-testid="shop-handover-wait">
            {porch
              ? "The buyer taps \"I got it\". With your photo in, you're paid 48 hours after the photo (or after the ready day starts, if that is later) unless the buyer reports a problem."
              : h?.shop_confirmed_at
                ? w.shopMarkedWait
                : w.shopOpenWait}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {h?.ready_photo_path && !photoUrl && (
            <Button type="button" size="sm" variant="outline" disabled={photo.isPending} onClick={() => photo.mutate(h.ready_photo_path!)}>
              See the shop's photo
            </Button>
          )}
          {/* S002 (Shops audit 11-12): "I got it" pays the shop and ends the order, so it waits for the ready day, the
              shop's ready mark or its handover (the server refuses before: not_ready_yet). */}
          {(due || !!h?.ready_at || !!h?.shop_confirmed_at) && (
            <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => setConfirming(true)}>
              {w.buyerGotIt}
            </Button>
          )}
          {(due || !!h?.ready_at || !!h?.shop_confirmed_at) && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setNote(""); setProblemPhoto(null); setReporting(true); }}>
              {w.buyerProblem}
            </Button>
          )}
        </div>
      )}
      <BrandConfirmDialog
        open={handingOver}
        onOpenChange={(o) => { if (!o) setHandingOver(false); }}
        title={service ? "Mark complete?" : "Handed over?"}
        description={w.shopDoneBody}
        primaryLabel={handedOver.isPending ? "Saving…" : service ? "Mark complete" : "Handed over"}
        primaryDisabled={handedOver.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          handedOver.mutate();
        }}
        secondaryLabel="Not now"
      />
      <BrandConfirmDialog
        open={confirming}
        onOpenChange={(o) => { if (!o) setConfirming(false); }}
        title={service ? "Is the work done?" : "Got your order?"}
        description={w.buyerGotItBody}
        primaryLabel={finish.isPending ? "Saving…" : w.buyerGotIt}
        primaryDisabled={finish.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          finish.mutate();
        }}
        secondaryLabel="Not now"
      />
      {photoUrl && <img src={photoUrl} alt="The shop's photo of your order, ready" className="max-h-64 w-full rounded-xl object-cover" />}
      {reportDialog}
    </div>
  );
}

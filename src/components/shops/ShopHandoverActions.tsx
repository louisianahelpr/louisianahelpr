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
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { BuyerProblemNotice, ShopProblemSide } from "@/components/shops/ShopProblemSides";
import { ShopPayoutLine } from "./ShopPayoutLine";
import type { ShopOrder } from "@/lib/shops/orders";
import {
  confirmPickup,
  fetchHandovers,
  markHandedOver,
  markReady,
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
import { t as tr, useLanguage } from "@/lib/i18n/language";

const NOTE_MAX = 500;

/** Today in Louisiana (ready dates are local dates; the server uses shop_local_today()). */
function louisianaToday(now: number = Date.now()): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/**
 * SHO-258 (review): `payout` is this order's shop payout row, read ONCE for the whole Shop dashboard
 * (useShopPayoutsByOrder); the card never sends its own shop_payouts request.
 */
export function ShopHandoverActions({ order, side, userId, payout }: { order: ShopOrder; side: "buyer" | "shop"; userId: string; payout?: ShopPayout | null }) {
  useLanguage();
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

  // SHO-267: the toast follows what the server did. A retake (ready_at already set) tells nobody again, and a tap
  // after the buyer finished the order changes nothing.
  const ready = useMutation({
    mutationFn: async (file: File | null) => {
      const retake = !!handover.data?.ready_at;
      const result = await markReady(order.id, file ? await uploadReadyPhoto(userId, order.id, file) : null);
      return { result, retake };
    },
    onSuccess: ({ result, retake }) => {
      toast.success(result === "already_handed_over" ? tr("sho.ho.alreadyFinished") : retake ? tr("sho.ho.photoUpdated") : tr("sho.ho.readyToast"));
      refresh();
    },
    onError,
  });
  const handedOver = useMutation({
    mutationFn: () => markHandedOver(order.id),
    onSuccess: (result) => {
      toast(result === "already_handed_over" ? tr("sho.ho.alreadyFinished")
        : result === "already_marked" ? (service ? tr("sho.ho.alreadyMarkedDone") : tr("sho.ho.alreadyMarkedHandedOver"))
          : w.shopDoneToast);
      setHandingOver(false);
      refresh();
    },
    onError: (err) => { setHandingOver(false); onError(err); },
  });
  const finish = useMutation({
    mutationFn: () => confirmPickup(order.id),
    onSuccess: () => {
      toast.success(tr("sho.ho.doneToast"));
      setConfirming(false);
      refresh();
    },
    onError: (err) => { setConfirming(false); onError(err); },
  });
  const report = useMutation({
    mutationFn: () => reportNotReceived(order.id, note, problemPhoto ? { userId, file: problemPhoto } : null),
    onSuccess: () => {
      toast.success(tr("sho.ho.reportedToast"));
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
      if (!url) throw Object.assign(new Error("photo_unavailable"), { userMessage: tr("sho.ho.photoFailed") });
      return url;
    },
    onSuccess: (url) => setPhotoUrl(url),
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  const reportDialog = (
    <BrandConfirmDialog
      open={reporting}
      onOpenChange={(o) => { if (!o) setReporting(false); }}
      title={service ? tr("sho.ho.problemTitleService") : tr("sho.ho.problemTitle")}
      description={tr("sho.ho.problemBody")}
      primaryLabel={report.isPending ? tr("sho.ho.sending") : tr("sho.ho.reportIt")}
      primaryDisabled={report.isPending || !note.trim()}
      onPrimary={(e) => {
        e.preventDefault();
        report.mutate();
      }}
      secondaryLabel={tr("sho.ho.notNow")}
    >
      <div className="space-y-1">
        <Label htmlFor={`${fileId}-note`}>{tr("sho.ho.whatHappened")}</Label>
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
            <span className="truncate" data-testid="shop-problem-photo-name">{tr("sho.ho.photoAdded", { name: problemPhoto.name })}</span>
            <Button type="button" size="sm" variant="ghost" disabled={report.isPending} onClick={() => setProblemPhoto(null)}>{tr("sho.ho.remove")}</Button>
          </p>
        ) : (
          <Button type="button" size="sm" variant="outline" disabled={report.isPending} asChild>
            <label htmlFor={`${fileId}-problem-photo`}>{tr("sho.ho.addPhoto")}</label>
          </Button>
        )}
        <p className="text-ds-11 text-muted-foreground">{tr("sho.ho.photoPrivate")}</p>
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
  // SHO-265: the rest of a deposit order is charged from its ready date (shop_balances_due), and the server refuses a
  // ready photo until it is (trg_shop_handovers_balance_gate). Before then no photo control is offered: a left-out
  // order says when it can be photographed, an in-person one keeps its plain "Mark ready".
  const restNotYet = order.payment_plan === "deposit_50" && (order.balance_cents ?? 0) > 0 && !order.balance_captured_at && !order.balance_failed_at;

  if (side === "shop" && order.status === "handed_over") {
    const p = payout ?? null;
    // SHO-254 (Shops audit 12-03): only an open problem holds the card. Once Louisiana Helpr paid the shop
    // (shops_admin_pay_shop: confirmed_how 'admin'; problem_at is never cleared), the payout line shows.
    if (h?.problem_at && !h.confirmed_at) return <ShopProblemSide order={order} h={h} userId={userId} canAnswer={false} onChanged={refresh} />;
    const payoutLine = p ? <ShopPayoutLine payout={p} /> : null;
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
    return p ? <ShopPayoutLine payout={p} /> : null;
  }
  // SHO-254: the buyer who reported a problem hears how it ended when Louisiana Helpr paid the shop.
  if (side === "buyer" && order.status === "handed_over" && h?.confirmed_how === "admin") {
    return <p className="text-ds-11 font-semibold" data-testid="shop-handover-admin-paid">{tr("sho.adminPaidBuyer")}</p>;
  }
  if (!open) return null;

  // SHO-255: the shop tells its side; the buyer can take their own report back.
  if (h?.problem_at) {
    if (side === "shop") return <ShopProblemSide order={order} h={h} userId={userId} canAnswer onChanged={refresh} />;
    return <BuyerProblemNotice order={order} h={h} onChanged={refresh} />;
  }

  return (
    <div className="space-y-2" data-testid="shop-handover-actions">
      <p className="text-ds-11 text-muted-foreground">
        {handoverIntro(order, side)}{" "}
        {h?.ready_at ? (side === "buyer" ? tr("sho.ho.shopMarkedReady") : tr("sho.ho.youMarkedReady")) : ""}
        {side === "buyer" && h?.shop_confirmed_at ? w.buyerShopSaysDone : ""}
      </p>
      {side === "buyer" && buyerHandoverSafety(order, h) && (
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-handover-safety">{buyerHandoverSafety(order, h)}</p>
      )}
      {side === "shop" && restOwed ? (
        <p className="text-ds-11 font-semibold" data-testid="shop-handover-rest-owed">
          {tr("sho.ho.restOwed")}
        </p>
      ) : side === "shop" && tooEarly && readyFrom ? (
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-preorder-ready-from">
          {order.preorder_item_id
            ? tr("sho.ho.preorderReadyFrom", { date: shortDate(readyFrom) })
            : tr("sho.ho.readyFrom", { date: shortDate(readyFrom) })}
        </p>
      ) : side === "shop" && service ? (
        <div className="flex flex-wrap gap-2">
          {due && !h?.shop_confirmed_at && (
            <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => setHandingOver(true)}>
              {w.shopDone}
            </Button>
          )}
          <p className="w-full text-ds-11 text-muted-foreground" data-testid="shop-handover-wait">
            {h?.shop_confirmed_at ? w.shopMarkedWait : w.shopOpenWait}
          </p>
        </div>
      ) : side === "shop" ? (
        <div className="flex flex-wrap gap-2">
          <Label htmlFor={fileId} className="sr-only">{tr("sho.ho.photoLabel")}</Label>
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
          {porch && restNotYet && !h?.ready_at ? (
            <p className="w-full text-ds-11 font-semibold" data-testid="shop-photo-after-rest">
              {tr("sho.ho.photoAfterRest", { date: shortDate(order.ready_date) })}
            </p>
          ) : porch ? (
            h?.ready_at ? (
              <InlineTextButton className="w-full text-left text-ds-13 underline" disabled={busy} onClick={() => document.getElementById(fileId)?.click()}>
                {ready.isPending ? tr("sho.ho.saving") : tr("sho.ho.retake")}
              </InlineTextButton>
            ) : (
              <>
                <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => document.getElementById(fileId)?.click()}>
                  {ready.isPending ? tr("sho.ho.saving") : tr("sho.ho.takePhotoReady")}
                </Button>
                {/* SHO-073: what shop_refund_sweep does when the photo never comes. */}
                <p className="text-ds-11 text-muted-foreground" data-testid="shop-porch-photo-rule">{tr("sho.ho.porchNoPhotoRule")}</p>
              </>
            )
          ) : (
            <>
              {!h?.ready_at && (
                <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => ready.mutate(null)} data-testid="shop-mark-ready">
                  {ready.isPending ? tr("sho.ho.saving") : tr("sho.ho.markReady")}
                </Button>
              )}
              {!byHelpr && due && !h?.shop_confirmed_at && (
                <Button type="button" size="sm" variant={h?.ready_at ? "default" : "outline"} className={h?.ready_at ? "btn-grad-primary" : undefined}
                  disabled={busy} onClick={() => setHandingOver(true)} data-testid="shop-handed-over">
                  {w.shopDone}
                </Button>
              )}
              {!restNotYet && (
                <InlineTextButton className="w-full text-left text-ds-13 underline" disabled={busy} onClick={() => document.getElementById(fileId)?.click()}>
                  {h?.ready_photo_path ? tr("sho.ho.retake") : tr("sho.ho.addReadyPhoto")}
                </InlineTextButton>
              )}
            </>
          )}
          <p className="w-full text-ds-11 text-muted-foreground" data-testid="shop-handover-wait">
            {porch
              ? tr("sho.ho.porchWait")
              : h?.shop_confirmed_at
                ? w.shopMarkedWait
                : w.shopOpenWait}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {h?.ready_photo_path && !photoUrl && (
            <Button type="button" size="sm" variant="outline" disabled={photo.isPending} onClick={() => photo.mutate(h.ready_photo_path!)}>
              {tr("sho.ho.seePhoto")}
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
        title={service ? tr("sho.ho.markCompleteQ") : tr("sho.ho.handedOverQ")}
        description={w.shopDoneBody}
        primaryLabel={handedOver.isPending ? tr("sho.ho.saving") : w.shopDone}
        primaryDisabled={handedOver.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          handedOver.mutate();
        }}
        secondaryLabel={tr("sho.ho.notNow")}
      />
      <BrandConfirmDialog
        open={confirming}
        onOpenChange={(o) => { if (!o) setConfirming(false); }}
        title={service ? tr("sho.ho.workDoneQ") : tr("sho.ho.gotOrderQ")}
        description={w.buyerGotItBody}
        primaryLabel={finish.isPending ? tr("sho.ho.saving") : w.buyerGotIt}
        primaryDisabled={finish.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          finish.mutate();
        }}
        secondaryLabel={tr("sho.ho.notNow")}
      />
      {photoUrl && <img src={photoUrl} alt={tr("sho.ho.photoAlt")} className="max-h-64 w-full rounded-xl object-cover" />}
      {reportDialog}
    </div>
  );
}

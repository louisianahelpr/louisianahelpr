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
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { BuyerProblemNotice, ShopProblemSide } from "@/components/shops/ShopProblemSides";
import { ShopPayoutLine } from "./ShopPayoutLine";
import { markReviewPrompt } from "@/lib/declutter/reviewPrompt";
import type { ShopOrder } from "@/lib/shops/orders";
import {
  confirmPickup,
  markHandedOver,
  markReady,
  shopPayoutLineShows,
  type ShopPayout,
  readyPhotoUrl,
  contestNoShow,
  reportNotReceived,
  reportProblemAfterHandover,
  reportWrongOrder,
  uploadReadyPhoto,
} from "@/lib/shops/handover";
import { fetchHandover } from "@/lib/shops/handoverBatch";
import { fetchOrderHelprTask } from "@/lib/shops/delivery";
import { fetchTaskView } from "@/lib/helprTasks/api";
import { heldPastADay } from "@/lib/declutter/stillInHand";
import { preorderReadyFrom, shortDate } from "@/lib/shops/preorders";
import { readyTapLine } from "@/lib/shops/readyTap";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { buyerClockLine, buyerHandoverSafety, handoverDay, handoverIntro, handoverUntil, handoverWords, isDeliveryOrder, isServiceOrder, readyDayMissed, shopWaitLine } from "@/lib/shops/handoverWords";
// The words payoutText and confirmPickup's refusals draw (shb.payout.*, shb.pickupErr.*; src/lib/shops/handover.ts).
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopOrders";
import { t as tr, useLanguage } from "@/lib/i18n/language";

const NOTE_MAX = 500;
/** SHO-300: the "I was there" note is shorter (shops_contest_no_show). */
const NO_SHOW_NOTE_MAX = 400;
const HOUR_MS = 3_600_000;

/** Today in Louisiana (ready dates are local dates; the server uses shop_local_today()). */
function louisianaToday(now: number = Date.now()): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/**
 * SHO-258 (review): `payout` is this order's shop payout row, read ONCE for the whole Shop dashboard
 * (useShopPayoutsByOrder); the card never sends its own shop_payouts request.
 */
export function ShopHandoverActions({ order, side, userId, payout, onFinished }: {
  order: ShopOrder; side: "buyer" | "shop"; userId: string; payout?: ShopPayout | null;
  /** SHO-290: the buyer's "I got it" moved the order to Done (the screen shows it even under the Accepted filter). */
  onFinished?: () => void;
}) {
  useLanguage();
  const qc = useQueryClient();
  const fileId = useId();
  // SHO-283/SHO-287: the ready-photo picker is the shared HiddenFileInput, opened through its ref.
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const [reporting, setReporting] = useState(false);
  // SSH-02: "Something's wrong" on an order the buyer has, while the shop's 48 hours run ("I didn't get it" is the other).
  const [wrong, setWrong] = useState(false);
  const askReport = (hasIt = false) => { setNote(""); setProblemPhoto(null); setWrong(hasIt); setReporting(true); };
  const [note, setNote] = useState("");
  // S018 (Shops audit 11-12): one optional photo with the problem report, kept on the device until "Report it".
  const [problemPhoto, setProblemPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const open = order.status === "accepted" && !!order.captured_at;
  // Services and at-home work: "Mark complete" (the jobs card owns the name "Mark done", AppliedJobCard.doneFloorFace guard), never a ready photo (shops audit 11-08 #3; the server keeps them in person).
  const service = isServiceOrder(order);
  const w = handoverWords(order);
  // SHO-253 (Shops audit 12-03): the left-out photo rules are for pickup orders only. A delivery or Helpr order is in
  // person on the server (20261206172127); an older row still marked porch must not show "Take photo and mark ready".
  const porch = order.handover_mode === "porch" && order.fulfillment === "pickup";
  const handover = useQuery({
    queryKey: ["shops", "handover", order.id],
    queryFn: () => fetchHandover(order.id),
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
      // SHO-290: the review sheet opens by itself once the card shows it done (Declutter's UX-7 prompt).
      markReviewPrompt(`shop:${order.id}`);
      onFinished?.();
      refresh();
    },
    onError: (err) => { setConfirming(false); onError(err); },
  });
  // SHO-263 / SHO-300: one dialog, three reports. After "I got it" it reopens the order for a look; on a reported no-show
  // it is the buyer's "I was there"; otherwise it is "I didn't get it".
  const afterGotIt = order.status === "handed_over";
  const missedSaid = !afterGotIt && !!handover.data?.no_show_at;
  const report = useMutation({
    mutationFn: () => {
      const withPhoto = problemPhoto ? { userId, file: problemPhoto } : null;
      if (afterGotIt) return reportProblemAfterHandover(order.id, note, withPhoto);
      if (missedSaid) return contestNoShow(order.id, note, withPhoto);
      return wrong ? reportWrongOrder(order.id, note, withPhoto) : reportNotReceived(order.id, note, withPhoto);
    },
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
  // SHO-287: a signed link lasts 10 minutes (readyPhotoUrl); a photo that stops loading is fetched again, once.
  const photoRetried = useRef(false);
  const thumbRetried = useRef(false);
  const readyPath = handover.data?.ready_photo_path ?? null;
  // SHO-287: the shop sees its own ready photo (a small thumbnail that opens it full size).
  const ownPhoto = useQuery({
    queryKey: ["shops", "ready-photo", readyPath],
    queryFn: () => readyPhotoUrl(readyPath as string),
    enabled: side === "shop" && open && !!readyPath,
    staleTime: 8 * 60_000,
  });
  useEffect(() => { photoRetried.current = false; thumbRetried.current = false; }, [readyPath]);

  const reportDialog = (
    <BrandConfirmDialog
      open={reporting}
      onOpenChange={(o) => { if (!o) setReporting(false); }}
      title={missedSaid ? tr("sho.ho.wasThereTitle") : afterGotIt || wrong ? tr("sho.ho.afterTitle") : service ? tr("sho.ho.problemTitleService") : tr("sho.ho.problemTitle")}
      description={missedSaid || afterGotIt || wrong ? tr("sho.ho.nobodyPaidYet") : tr("sho.ho.problemBody")}
      primaryLabel={report.isPending ? tr("sho.ho.sending") : tr("sho.ho.reportIt")}
      primaryDisabled={report.isPending || (!missedSaid && !note.trim())}
      onPrimary={(e) => {
        e.preventDefault();
        report.mutate();
      }}
      secondaryLabel={tr("sho.ho.notNow")}
    >
      <div className="space-y-1">
        <Label htmlFor={`${fileId}-note`}>{tr("sho.ho.whatHappened")}</Label>
        <Textarea id={`${fileId}-note`} value={note} maxLength={missedSaid ? NO_SHOW_NOTE_MAX : NOTE_MAX} onChange={(e) => setNote(e.target.value)}
          placeholder={missedSaid ? tr("sho.ho.wasTherePlaceholder") : afterGotIt || wrong ? tr("sho.ho.afterPlaceholder") : porch ? tr("sho.ho.porchProblemPlaceholder") : w.buyerProblemPlaceholder} aria-describedby={`${fileId}-note-hint`} />
        {/* SHO-292: "Report it" waits for a note, and says so. */}
        {!note.trim() && !missedSaid && <p id={`${fileId}-note-hint`} className="text-ds-12 text-muted-foreground" data-testid="shop-problem-note-hint">{tr("sho.ho.noteHint")}</p>}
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
  // SHO-261: the buyer of a Helpr delivery can say "I didn't get it" only once the Helpr marked it delivered, or has held it
  // a day without saying so. Same query keys as ShopHelprDelivery, so the card still sends each read once.
  const watchTask = side === "buyer" && byHelpr && open;
  const helprTask = useQuery({ queryKey: ["shops", "order-helpr-task", order.id], queryFn: () => fetchOrderHelprTask(order.id), enabled: watchTask });
  const helprView = useQuery({
    queryKey: ["helpr-tasks", "view", helprTask.data ?? null],
    queryFn: () => fetchTaskView(helprTask.data as string),
    enabled: watchTask && !!helprTask.data,
    meta: { persist: false },
  });
  const helprCouldHaveIt = helprView.data?.status === "delivered" || (helprView.data?.status === "picked_up" && heldPastADay(helprView.data.picked_up_at));
  const today = louisianaToday();
  const due = today >= order.ready_date;
  // SSH-01: the day is over and the shop never marked it ready or handed it over.
  const dayMissed = side === "buyer" && !porch && readyDayMissed(order, h, today);
  // SHO-376 (an early handover for a preorder marked ready) was reverted in the landing train: it starts the payout
  // clock early, a money-timing change for the owner to decide. Every order waits for its ready date (the server too).
  const canHandOver = due;
  // Preorders (money review 11-08): the ready tap counts only from 14 days before ready-by (the server refuses earlier).
  // SHO-273 (owner, 2026-12-22): any other order's ready tap shows once it is accepted, with a line that says what it does
  // to the buyer's free cancel (readyTapLine). A service has no ready tap ("Mark complete" waits for the ready date).
  const readyFrom = h?.ready_at ? null
    : order.preorder_item_id ? preorderReadyFrom(order.ready_date) : null;
  const tooEarly = readyFrom !== null && today < readyFrom;
  // Area 07 M2 (design audit 11-18, UI only): a half-paid custom order whose second charge failed cannot be handed
  // over until the buyer pays the rest (DepositRest says so), so the shop is offered neither "Mark ready" nor
  // "Handed over" while it waits. The money rules stay on the server.
  const restOwed = order.payment_plan === "deposit_50" && (order.balance_cents ?? 0) > 0 && !order.balance_captured_at && !!order.balance_failed_at;
  // SHO-265: the rest of a deposit order is charged from its ready date (shop_balances_due), and the server refuses a
  // ready photo until it is (trg_shop_handovers_balance_gate). Before then no photo control is offered: a left-out
  // order says when it can be photographed, an in-person one keeps its plain "Mark ready".
  const restNotYet = order.payment_plan === "deposit_50" && (order.balance_cents ?? 0) > 0 && !order.balance_captured_at && !order.balance_failed_at;

  // SHO-282: a failed handover read never shows the wrong buttons; it says so and offers Try again.
  if ((open || order.status === "handed_over") && handover.isError && !handover.data) {
    return (
      <p className="text-ds-13" data-testid="shop-handover-failed">
        {tr("sho.ho.loadFailed")}{" "}
        <InlineTextButton className="underline" onClick={() => void handover.refetch()}>{tr("sho.tryAgain")}</InlineTextButton>
      </p>
    );
  }
  if (side === "shop" && order.status === "handed_over") {
    const p = payout ?? null;
    // SHO-254 (Shops audit 12-03): only an open problem holds the card. Once Louisiana Helpr paid the shop
    // (shops_admin_pay_shop: confirmed_how 'admin'; problem_at is never cleared), the payout line shows.
    if (h?.problem_at && !h.confirmed_at) return <ShopProblemSide order={order} h={h} userId={userId} canAnswer={false} onChanged={refresh} />;
    const payoutLine = p ? <ShopPayoutLine payout={{ ...p, handed_over_at: order.handed_over_at }} /> : null;
    if (h?.confirmed_how !== "admin") return payoutLine;
    return (
      <div className="space-y-1">
        <p className="text-ds-13 text-foreground" data-testid="shop-handover-admin-paid">{tr("sho.adminPaidShop")}</p>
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
    return <p className="text-ds-13 font-semibold" data-testid="shop-handover-admin-paid">{tr("sho.adminPaidBuyer")}</p>;
  }
  // SHO-263 (owner, 2026-12-22): the shop is paid 24 hours after "I got it", and until then the buyer can still say
  // something is wrong. A report they already took back can't be sent again.
  if (side === "buyer" && afterGotIt && !order.is_digital && h?.confirmed_how === "buyer" && !h.problem_at && !h.problem_withdrawn_at && order.handed_over_at) {
    const until = Date.parse(order.handed_over_at) + 24 * HOUR_MS;
    if (Date.now() >= until) return null;
    return (
      <div className="space-y-2" data-testid="shop-problem-after">
        <p className="text-ds-13 text-foreground">{tr("sho.ho.afterLine", { until: handoverUntil(until) })}</p>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => askReport()}>
          {tr("sho.ho.service.buyerProblem")}
        </Button>
        {reportDialog}
      </div>
    );
  }
  // SSH-02: an order that finished on its own (nobody tapped in time) keeps a way to tell us.
  if (side === "buyer" && afterGotIt && !order.is_digital && h?.confirmed_how === "auto") {
    return (
      <p className="text-ds-13 text-foreground" data-testid="shop-finished-on-its-own">
        {tr("sho.ho.finishedAlone")}{" "}
        <Link to="/support" className="font-semibold underline underline-offset-2">{tr("sho.ho.contactSupport")}</Link>
      </p>
    );
  }
  if (!open) return null;

  // SHO-255: the shop tells its side; the buyer can take their own report back.
  if (h?.problem_at) {
    if (side === "shop") return <ShopProblemSide order={order} h={h} userId={userId} canAnswer onChanged={refresh} />;
    return <BuyerProblemNotice order={order} h={h} onChanged={refresh} />;
  }

  const handedOverDialog = (
      <BrandConfirmDialog
        open={handingOver}
        onOpenChange={(o) => { if (!o) setHandingOver(false); }}
        title={service ? tr("sho.ho.markCompleteQ") : isDeliveryOrder(order) ? tr("sho.ho.deliveredQ") : tr("sho.ho.handedOverQ")}
        description={w.shopDoneBody}
        primaryLabel={handedOver.isPending ? tr("sho.ho.saving") : w.shopDone}
        primaryDisabled={handedOver.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          handedOver.mutate();
        }}
        secondaryLabel={tr("sho.ho.notNow")}
      />
  );

  // SHO-300 / SHO-364 (owner, 2026-12-22): a reported no-show waits 48 hours for the buyer's answer. Nothing is paid and
  // nobody gets a strike until then, and the shop can still say it handed the order over after all.
  if (h?.no_show_at) {
    const until = handoverUntil(Date.parse(h.no_show_at) + 48 * HOUR_MS);
    return (
      <div className="space-y-2" data-testid="shop-no-show-wait">
        <p className="text-ds-13 text-foreground">
          {side === "buyer" ? tr("sho.ho.noShowBuyer", { until }) : tr("sho.ho.noShowShop", { until })}
        </p>
        {side === "buyer" ? (
          <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => askReport()}>
            {tr("sho.ho.wasThere")}
          </Button>
        ) : (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setHandingOver(true)}>{w.shopDone}</Button>
        )}
        {handedOverDialog}
        {reportDialog}
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid="shop-handover-actions">
      {/* SHO-289: what happens next and when money moves is body text, never the smallest grey line on the card. */}
      <p className="text-ds-13 text-foreground" data-testid="shop-handover-intro">
        {handoverIntro(order, side)}{" "}
        {h?.ready_at ? (side === "buyer" ? tr("sho.ho.shopMarkedReady") : tr("sho.ho.youMarkedReady")) : ""}
        {/* SHO-270: the buyer's 48 hours end at a date and time, not "within 48 hours". */}
        {side === "buyer" ? buyerClockLine(order, h) : ""}
      </p>
      {dayMissed ? (
        <p className="text-ds-13 font-semibold" data-testid="shop-day-missed">
          {tr(service ? "sho.ho.dayMissedService" : "sho.ho.dayMissed", { day: handoverDay(order.ready_date) })}
        </p>
      ) : side === "buyer" && buyerHandoverSafety(order, h) && (
        <p className="text-ds-13 text-foreground" data-testid="shop-handover-safety">{buyerHandoverSafety(order, h)}</p>
      )}
      {side === "shop" && restOwed ? (
        <p className="text-ds-13 font-semibold" data-testid="shop-handover-rest-owed">
          {tr("sho.ho.restOwed")}
        </p>
      ) : side === "shop" && tooEarly && readyFrom ? (
        <p className="text-ds-13 text-foreground" data-testid="shop-preorder-ready-from">
          {tr("sho.ho.preorderReadyFrom", { date: shortDate(readyFrom) })}
        </p>
      ) : side === "shop" && service ? (
        <div className="flex flex-wrap gap-2">
          {due && !h?.shop_confirmed_at && (
            <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => setHandingOver(true)}>
              {w.shopDone}
            </Button>
          )}
          <p className="w-full text-ds-13 text-foreground" data-testid="shop-handover-wait">
            {shopWaitLine(order, h, today)}
          </p>
        </div>
      ) : side === "shop" ? (
        <div className="flex flex-wrap gap-2">
          <Label htmlFor={fileId} className="sr-only">{tr("sho.ho.photoLabel")}</Label>
          <HiddenFileInput
            ref={fileRef}
            id={fileId}
            accept="image/*"
            capture="environment"
            tabIndex={-1}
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
              <InlineTextButton className="w-full text-left text-ds-13 underline" disabled={busy} onClick={() => fileRef.current?.click()}>
                {ready.isPending ? tr("sho.ho.saving") : tr("sho.ho.retake")}
              </InlineTextButton>
            ) : (
              <>
                <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => fileRef.current?.click()}>
                  {ready.isPending ? tr("sho.ho.saving") : tr("sho.ho.takePhotoReady")}
                </Button>
                {/* SHO-073: what shop_refund_sweep does when the photo never comes. */}
                <p className="text-ds-11 text-muted-foreground" data-testid="shop-porch-photo-rule">{tr("sho.ho.porchNoPhotoRule")}</p>
                <p className="w-full text-ds-13 text-foreground" data-testid="shop-ready-tap-line">{readyTapLine(order)}</p>
              </>
            )
          ) : (
            <>
              {!h?.ready_at && (
                <Button type="button" size="sm" className="btn-grad-primary" disabled={busy} onClick={() => ready.mutate(null)} data-testid="shop-mark-ready">
                  {ready.isPending ? tr("sho.ho.saving") : tr("sho.ho.markReady")}
                </Button>
              )}
              {!h?.ready_at && (
                <p className="w-full text-ds-13 text-foreground" data-testid="shop-ready-tap-line">
                  {readyTapLine(order)}{" "}
                  {!byHelpr && !due ? tr("sho.ho.readyForNoShow") : ""}
                </p>
              )}
              {!byHelpr && canHandOver && !h?.shop_confirmed_at && (
                <Button type="button" size="sm" variant={h?.ready_at ? "default" : "outline"} className={h?.ready_at ? "btn-grad-primary" : undefined}
                  disabled={busy} onClick={() => setHandingOver(true)} data-testid="shop-handed-over">
                  {w.shopDone}
                </Button>
              )}
              {!restNotYet && (
                <InlineTextButton className="w-full text-left text-ds-13 underline" disabled={busy} onClick={() => fileRef.current?.click()}>
                  {h?.ready_photo_path ? tr("sho.ho.retake") : tr("sho.ho.addReadyPhoto")}
                </InlineTextButton>
              )}
            </>
          )}
          {h?.ready_photo_path && ownPhoto.data && (
            <InlineTextButton className="flex w-full items-center gap-2 text-left text-ds-13" onClick={() => setPhotoUrl(ownPhoto.data ?? null)} data-testid="shop-own-ready-photo">
              <img src={ownPhoto.data} alt="" className="h-16 w-16 rounded-lg bg-muted object-cover" onError={() => { if (!thumbRetried.current) { thumbRetried.current = true; void ownPhoto.refetch(); } }} />
              <span className="underline">{tr("sho.ho.yourReadyPhoto")}</span>
            </InlineTextButton>
          )}
          {/* SHO-270/271/272: the wait line matches the buttons the shop can see, with the payday as a date. */}
          <p className="w-full text-ds-13 text-foreground" data-testid="shop-handover-wait">
            {shopWaitLine(order, h, today)}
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
          {/* SHO-261: a Helpr-delivered order is finished by the delivery's own "I got it" (ShopHelprDelivery), which pays the
              Helpr too; this one would leave the delivery open. */}
          {!byHelpr && (due || !!h?.ready_at || !!h?.shop_confirmed_at) && (
            <Button type="button" size="sm" variant={dayMissed ? "outline" : "default"} className={dayMissed ? "order-last" : "btn-grad-primary"} disabled={busy} onClick={() => setConfirming(true)}>
              {/* The dictionary keys handoverWords reads, named here so the words' quoted button names resolve. */}
              {service ? tr("sho.ho.service.buyerGotIt") : tr("sho.ho.goods.buyerGotIt")}
            </Button>
          )}
          {/* SHO-277: a left-out order can't be reported missing before the shop has put it out (its photo). */}
          {(byHelpr ? helprCouldHaveIt : porch ? !!h?.ready_photo_path : (due || !!h?.ready_at || !!h?.shop_confirmed_at)) && (
            <Button type="button" size="sm" variant={dayMissed ? "default" : "outline"} className={dayMissed ? "btn-grad-primary" : undefined} disabled={busy} onClick={() => askReport()}>
              {service ? tr("sho.ho.service.buyerProblem") : tr("sho.ho.goods.buyerProblem")}
            </Button>
          )}
          {/* SSH-02: once the shop says the buyer has it, an order that is wrong or damaged has its own button. */}
          {!service && !byHelpr && (!!h?.shop_confirmed_at || (porch && !!h?.ready_photo_path)) && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => askReport(true)} data-testid="shop-buyer-something-wrong">
              {tr("sho.ho.service.buyerProblem")}
            </Button>
          )}
        </div>
      )}
      {handedOverDialog}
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
      {/* SHO-287: the whole photo shows (object-contain), and an expired link is fetched again once. */}
      {photoUrl && (
        <img src={photoUrl} alt={tr("sho.ho.photoAlt")} className="max-h-64 w-full rounded-xl bg-muted object-contain" data-testid="shop-ready-photo"
          onError={() => {
            if (photoRetried.current || !h?.ready_photo_path) return;
            photoRetried.current = true;
            setPhotoUrl(null);
            if (side === "shop") void ownPhoto.refetch().then((r) => setPhotoUrl(r.data ?? null));
            else photo.mutate(h.ready_photo_path);
          }} />
      )}
      {reportDialog}
    </div>
  );
}

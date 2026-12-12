/**
 * Declutter slice 5 screens, Helpr delivery (docs/specs/declutter-auctions.md
 * rows 24, 29-30, 40-43; B59-B72):
 *   - OrderDeliveryPanel: the buyer's and the seller's view of a paid delivery
 *     order (waiting for a Helpr, the pickup time, on its way, at the door), the
 *     buyer's "I got it" (no drop-off code: owner 2026-10-18), the photos from both ends;
 *   - DeliverView (/declutter?view=deliver): a Helpr's vehicle (row 41), the
 *     deliveries near them they can take with a pickup time, and their own
 *     deliveries: the exact addresses, "Picked up" photo at the pickup, the
 *     drop-off with a door photo, backing out, "The seller
 *     wasn't there", and their pay.
 * Built on the shared Helpr task module (src/lib/helprTasks/api.ts); every rule
 * is enforced in SQL (20261017055505), these screens only explain it.
 */
import { NextStep } from "@/components/ui/NextStep";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { stillInHandLine } from "@/lib/declutter/stillInHand";
import { useEffect, useState } from "react";
import { DeliveryTalkButton } from "./DeliveryTalk";
import { BuyerCantFinishPanel, buyerMayConfirm, cantFinishLine, nextStrikeLine, SellerReturnPanel, strikeCountLine } from "./DeliveryCantFinish";
import { invalidateTasks, useTaskSteps } from "./useTaskSteps";
import { DeliveryRoute } from "./DeliveryRoute";
import { SellerHandedOver } from "./SellerHandedOver";
import { SellerMoveHelprPickup } from "./SellerMoveHelprPickup";
import { HelprNoShowAnswer, HelprNoShowReportButton } from "./DeclutterNoHelpr";
import { GoOnlineCard } from "./GoOnlineCard";
import { Link } from "react-router-dom";
import { Check, PackageCheck, Truck } from "lucide-react";
import { DeclutterEmptyCard } from "./DeclutterEmptyCard";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { DeclutterNotice } from "./declutterUi";
import { payoutAccountReady } from "@/lib/payoutAfterHire";
import { StepTracker } from "@/components/tracker/StepTracker";
import { DeliveryRaisePanel } from "./DeliveryRaisePanel";
import { deliveryRaiseQuery } from "@/lib/declutter/deliveryRaiseQuery";
import { DeliveryTipPanel } from "./DeliveryTipPanel";
import { HelprDeliveryReview } from "./HelprDeliveryReview";
import { ProblemForm } from "./DeclutterProblemForm";
import { fetchTipsOnMyDeliveries } from "@/lib/declutter/deliveryTip";
import { DeliveryLiveMap } from "./DeliveryLiveMap";
import { TaskPhotos } from "./DeliveryTaskPhotos";
import { HelprComing } from "./HelprComing";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { currentPosition } from "@/lib/declutter/position";
import { BusyAreasCard } from "@/components/busyAreas/BusyAreasCard";
import { DeliverExplainer } from "./DeclutterDeliverExplainer";
import { OpenTaskRow, sizeWords } from "./DeliverOpenTaskRow";
import { DeliverPayoutPromptHost } from "./DeliverPayoutPrompt";
import { t as tl, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclDeliver";
import { VehicleForm } from "./DeliverVehicleForm";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { markHelprReviewPrompt, markReviewPrompt } from "@/lib/declutter/reviewPrompt";
import { useDeliverFirstPayFee } from "@/lib/helprTasks/deliverFirstPay";
import { firstDeliveryPay } from "@/lib/declutter/firstDeliveryPay";
import { myTaskEndLine } from "./deliveryEndLine";
import { customerEndLine } from "@/lib/declutter/deliveryCustomerEndLine";
import {
  confirmReceived,
  fetchMyDeliveryStrikes,
  fetchMyTasks,
  fetchMyVehicle,
  fetchOpenCount,
  fetchOpenTasks,
  fetchRouteSuggestions,
  fetchTaskView,
  releaseTask,
  type MyTask,
  type TaskView,
} from "@/lib/helprTasks/api";


const deliverySteps = () => [tl("ddw.step.booked"), tl("ddw.step.picked"), tl("ddw.step.delivered")];
const DELIVERY_STEP: Partial<Record<TaskView["status"], number>> = { accepted: 0, picked_up: 1, delivered: 2, confirmed: 2 };
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** AUD31-27: the Louisiana day a finished delivery ended, "Thu, Oct 29". */
const ENDED_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * BUY-22 (buying audit 10-30), the D2-9 rule for a Helpr delivery: pickups hold "Report a problem" back until the
 * booked pickup is over (pickupTimeOver, 15 minutes past it), and a Helpr delivery offered it while nobody had even
 * taken the job. Now the button shows once the Helpr has the item (picked up, delivered or confirmed), or 15 minutes
 * after the Helpr's booked pickup time (a Helpr who never came). Still finding a Helpr, unfilled or closed: none (no
 * Helpr is what DeclutterNoHelpr answers). The sheet itself can still be opened from the order's other buttons.
 */
export function deliveryProblemTimeCame(v: Pick<TaskView, "status" | "pickup_slot_start">, now = Date.now()): boolean {
  if (v.status === "picked_up" || v.status === "delivered" || v.status === "confirmed") return true;
  return v.status === "accepted" && !!v.pickup_slot_start && now >= new Date(v.pickup_slot_start).getTime() + 15 * 60_000;
}

/**
 * What the buyer or the seller reads about a paid delivery order. `tipOnly`: the handed-over
 * order card (after "I got it" the order is handed_over and the card no longer shows this
 * panel) shows just the buyer's tip, so the Helpr can still be tipped (audit 2026-10-28 A3-1).
 */
/** `askGot` (D3-7): opened from the card's "I got it", so the confirm sheet opens once the task says it can. */
/** `problemForm`: the order card's "Report a problem" lives here, so it can wait for the task (deliveryProblemTimeCame). */
/** `inCard` (FTU-1163): the order card's head already draws the one tracker and the one status line, so this panel draws neither. */
export function OrderDeliveryPanel({ taskId, side, orderId, tipOnly = false, askGot: askOnOpen = false, problemForm = false, inCard = false }: { taskId: string; side: "buyer" | "seller"; orderId: string; tipOnly?: boolean; askGot?: boolean; problemForm?: boolean; inCard?: boolean }) {
  const qc = useQueryClient();
  const { t: tr } = useLanguage();
  const task = useQuery({ queryKey: ["helpr-tasks", "view", taskId], queryFn: () => fetchTaskView(taskId), meta: { persist: false } });
  // A2-7: the buyer's raise read starts NOW, beside the task read, not once the task has loaded and the panel mounts.
  useQuery({ ...deliveryRaiseQuery(orderId), enabled: side === "buyer" });
  // "I got it" asks in the app, never window.confirm (lead 2026-10-28; DeclutterConfirmSheet).
  const [askGot, setAskGot] = useState(false);
  const gotIt = useMutation({
    mutationFn: () => confirmReceived(taskId),
    onSettled: () => setAskGot(false),
    onSuccess: () => {
      markReviewPrompt(orderId);
      // DEC-207: and the delivery Helpr's rating (HelprDeliveryReview on the done card).
      markHelprReviewPrompt(taskId);
      toast(tl("ddw.v.done"));
      invalidateTasks(qc);
      void qc.invalidateQueries({ queryKey: ["declutter", "handover", orderId] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const mayAsk = askOnOpen && !tipOnly && side === "buyer" && (task.data?.status === "picked_up" || task.data?.status === "delivered");
  useEffect(() => { if (mayAsk) setAskGot(true); }, [mayAsk]);
  if (task.isError) {
    return <ErrorState variant="inline" title={tr("ddw.v.loadErr")} body={declutterErrorMessage(task.error)} onRetry={() => void task.refetch()} />;
  }
  if (task.isLoading || !task.data) return tipOnly ? null : <p className="text-sm text-muted-foreground" role="status">{tr("ddw.v.loading")}</p>;
  const v = task.data;
  if (tipOnly) {
    if (side !== "buyer" || v.status !== "confirmed") return null;
    // DEC-207: the buyer rates the delivery Helpr here too, beside the tip.
    return <><HelprDeliveryReview taskId={taskId} helprFirstName={v.helpr_first_name} /><DeliveryTipPanel taskId={taskId} helprFirstName={v.helpr_first_name} /></>;
  }
  const who = v.helpr_first_name ?? tr("ddw.yourHelpr");
  let line: string;
  if (v.status === "open") {
    line = side === "buyer"
      ? tr("ddv.findingBuyer", { when: when(v.open_until) })
      // DEC-213: the seller is told what happens if nobody takes it, and by when.
      : tl("ddv.q4.sellerFinding", { when: when(v.open_until) });
  } else if (v.status === "accepted" && v.pickup_slot_start) {
    // FTU-0983: the buyer hears it comes to their door; the seller's hand-over-or-porch words are handHint's.
    line = side === "buyer"
      ? tl("ddv.q319.buyerAccepted", { who, when: when(v.pickup_slot_start) })
      : tl("ddv.q319.sellerAccepted", { who, when: when(v.pickup_slot_start) });
  } else if (v.status === "picked_up") {
    // Audit 1c #1: without the seller's "Handed over" the seller reads it as the Helpr's word.
    line = side === "buyer"
      ? stillInHandLine(who, v.picked_up_at) ?? tr("ddw.v.onTheWay", { who })
      : v.handed_over_at
        // DEC-212: the seller's one payout rule for a Helpr delivery, not "when the buyer has it".
        ? tl("ddv.q4.sellerPicked", { who, rule: tl("ddv.q4.ruleDelivery") })
        : tl("ddv.q4.sellerSaysPicked", { who, rule: tl("ddv.q4.ruleDelivery") });
  } else if (v.status === "delivered" && v.delivered_at) {
    line = side === "buyer"
      ? tr("ddw.v.buyerDelivered", { who, when: when(v.delivered_at), by: when(new Date(new Date(v.delivered_at).getTime() + 24 * 3_600_000).toISOString()) })
      // LEAD-DOOR-PAYLINE: the seller's rule for a Helpr delivery (sellerPayoutRule): "after 24 hours" was a day early.
      : tr("ddw.v.sellerDelivered", { who, rule: tr("ddv.q4.ruleDelivery") });
  } else if (v.status === "confirmed") {
    line = tr("ddw.v.delivered");
  } else if (v.status === "unfilled") {
    line = tr("ddw.v.unfilled");
  } else if (v.status === "failed") {
    // BUY-45: the buyer read only "This delivery was closed" (declutter_admin_decide_delivery_damage: decided as damaged).
    // FTU-1274: only a delivery decided as damaged says damaged (helpr_task_view end_reason).
    line = customerEndLine(v, side, who, side === "buyer" ? tr("ddw.v.failedBuyer") : tr("ddw.v.failedSeller"));
  } else if (v.status === "cancelled") {
    line = side === "buyer" ? tr("ddw.v.cancelledBuyer") : tr("ddw.v.cancelledSeller");
  } else {
    line = tr("ddw.v.closed");
  }
  // BUY-36: where a delivery the Helpr can't finish stands replaces the line above.
  const cantFinish = v.status === "picked_up" ? cantFinishLine(v, side, who) : null;
  if (cantFinish) line = cantFinish;
  const collecting = v.stuck_stage === "collecting";
  // DEC-215: the seller's card while a booked Helpr is coming (nothing held).
  const sellerPickup = side === "seller" && v.status === "accepted" && !v.problem_open;
  // BUY-39: never while it is on the road (it finished the sale with the item in the Helpr's car); from the drop-off,
  // or once the Helpr has held it 24 hours without marking it delivered (BUY-37's "If you have it, tap I got it").
  // BUY-36: a buyer collecting it from a Helpr at fault confirms when they have it (the server skips BUY-39 then).
  const canConfirm = side === "buyer" && buyerMayConfirm(v)
    && (v.status === "delivered" || (v.status === "picked_up" && (collecting || stillInHandLine(who, v.picked_up_at) !== null)));
  // Board 76: the one tracker, Booked -> Picked up -> Delivered, once a Helpr has it.
  const at = DELIVERY_STEP[v.status];
  // Each real step, with its own time, as a centred progress note (spec §3 status bubbles).
  const events = [
    v.accepted_at && { key: "a", text: tr("ddw.v.evTook", { who }), at: v.accepted_at },
    v.picked_up_at && { key: "p", text: tr(side === "seller" && !v.handed_over_at ? "ddw.v.evSaysPicked" : "ddw.v.evPicked", { who }), at: v.picked_up_at },
    v.delivered_at && { key: "d", text: tr("ddw.v.evLeft", { who }), at: v.delivered_at },
  ].filter(Boolean) as { key: string; text: string; at: string }[];
  return (
    <div className="space-y-3">
      {/* Area 06 M11 (design audit 11-18): the order card's head already names the item, so the delivery panel inside it
          says only the route and size (the title was repeated). */}
      <p className="text-ds-13 text-muted-foreground" data-delivery-route="">{tr("ddw.v.routeLine", { from: v.pickup_area, to: v.dropoff_area, size: sizeWords(v.size) })}</p>
      {/* FTU-1163: inside the order card the head's one line says where it stands (deliveryHeadStep carries the
          deadline, the can't-finish words and the self-confirm time), so no second tracker and no second line here. */}
      {at !== undefined && !inCard && <StepTracker steps={deliverySteps()} at={at} />}
      {!inCard && <p className="text-sm">{line}</p>}
      {/* FTU-1275 / FTU-0998: who is coming to the door. */}
      <HelprComing v={v} side={side} />
      {/* FTU-0983: inside the card too, the buyer is told whether they need to be home. */}
      {side === "buyer" && v.status === "accepted" && <p className="text-ds-13 text-muted-foreground" data-delivery-home-note="">{tl("ddv.q319.buyerHome")}</p>}
      {events.length > 0 && (
        <ul className="flex flex-col items-center gap-1.5" aria-label={tr("ddw.v.happened")}>
          {events.map((e) => (
            <li key={e.key} className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-ds-12 text-foreground">
              <Check className="h-3.5 w-3.5 text-primary" aria-hidden />
              {e.text} · {clock(e.at)}
            </li>
          ))}
        </ul>
      )}
      {/* Owner 11-01: the seller sees the Helpr coming (Start to Picked up), the buyer from Picked up to delivered. */}
      <DeliveryLiveMap taskId={taskId} side={side} status={v.status} who={who} />
      <TaskPhotos view={v} />
      {/* Q1929 (row 40): the buyer may raise the pay while no Helpr has it; it also lists their raises. */}
      {side === "buyer" && <DeliveryRaisePanel orderId={orderId} />}
      {/* Q2453: once it is done, the buyer may tip the Helpr (the job tip's money, 100% to the Helpr). */}
      {side === "buyer" && v.status === "confirmed" && <HelprDeliveryReview taskId={taskId} helprFirstName={v.helpr_first_name} />}
      {side === "buyer" && v.status === "confirmed" && <DeliveryTipPanel taskId={taskId} helprFirstName={v.helpr_first_name} />}
      {canConfirm && (
        <Button type="button" variant="primary" size="sm" disabled={gotIt.isPending} onClick={() => setAskGot(true)}>
          {tr("ddw.v.gotIt")}
        </Button>
      )}
      {!sellerPickup && ["accepted", "picked_up", "delivered"].includes(v.status) && <DeliveryTalkButton taskId={taskId} side={side} />}
      {side === "buyer" && v.status === "picked_up" && <BuyerCantFinishPanel taskId={taskId} view={v} who={who} />}
      {side === "seller" && v.status === "picked_up" && <SellerReturnPanel taskId={taskId} view={v} who={who} />}
      {sellerPickup ? (
        <>
          {/* DEC-215: before the pickup, one hint, then "Handed over" as the one main button (audit 1c #1: it changes no
              status and moves no money), then one row of text buttons (the SellerAfterActions pattern). */}
          {!v.handed_over_at && v.pickup_slot_start && Date.now() < new Date(v.pickup_slot_start).getTime() && (
            <p className="text-sm" data-hand-over-hint="">{tl("ddv.q4.handHint", { who })}</p>
          )}
          <SellerHandedOver taskId={taskId} orderId={orderId} who={who} handedOverAt={v.handed_over_at} pickupAt={v.pickup_slot_start} moveHere={false} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1" data-seller-delivery-actions="">
            {/* BUY-42: until it is handed over, the seller may move the Helpr's pickup once. */}
            {!v.handed_over_at && <SellerMoveHelprPickup taskId={taskId} orderId={orderId} who={who} current={v.pickup_slot_start} movedAlready={v.seller_moved_pickup} quiet />}
            <DeliveryTalkButton taskId={taskId} side="seller" quiet />
            {/* soldstates-5 (owner 10-31): the seller's "The Helpr didn't come"; the Helpr has 24 hours to answer. */}
            {v.pickup_slot_start && !v.handed_over_at && <HelprNoShowReportButton orderId={orderId} taskId={taskId} slotStart={v.pickup_slot_start} who={who} quiet />}
            {problemForm && <ProblemForm orderId={orderId} side={side} stage="delivery" trigger={deliveryProblemTimeCame(v)} quiet />}
          </div>
        </>
      ) : (
        problemForm && <ProblemForm orderId={orderId} side={side} stage="delivery" trigger={deliveryProblemTimeCame(v)} />
      )}
      <ConfirmSheet open={askGot} title={tr("ddw.v.haveIt")} confirmLabel={tr("ddw.v.gotIt")} pending={gotIt.isPending}
        onConfirm={() => gotIt.mutate()} onClose={() => setAskGot(false)} testId="delivery-got-it">
        {collecting ? tr("ddw.v.collectBody") : tl("ddv.q4.gotItBody")}
      </ConfirmSheet>
    </div>
  );
}

/**
 * Q2416: a Helpr who took deliveries without a payout account is told, on their own list, that the pay
 * waits for the account, with the way to set it up (or the paused / needs-hire notice). A test account
 * that is fixture-shaped (is_seed, no account) is never asked (payoutAccountReady's caller rule).
 */
function DeliveryPayoutHeld({ tasks }: { tasks: MyTask[] }) {
  const { profile } = useCurrentUser();
  const setupPaused = usePayoutSetupPaused();
  useLanguage();
  // Pay still to come: a delivery in hand, or a confirmed one whose payout has not gone out.
  const owed = tasks.some((t) => ["accepted", "picked_up", "delivered"].includes(t.status)
    || (t.status === "confirmed" && t.payout_status !== "succeeded" && t.payout_status !== "nothing_due"));
  if (!profile || !owed || payoutAccountReady(profile)) return null;
  if (profile.is_seed === true && !profile.stripe_account_id) return null;
  if (setupPaused) {
    return <PayoutSetupPausedNotice />;
  }
  return (
    <DeclutterNotice title={tl("ddw.v.payTitle")}>
      {tl("ddw.v.payBody")}{" "}
      <Link to="/profile?tab=payment" className="underline font-semibold">{tl("ddw.v.payLink")}</Link>
    </DeclutterNotice>
  );
}

/**
 * One delivery the Helpr took: the addresses, its state and Back out. Audit 1c D3-9: the photo steps live on Your route's
 * stop cards only (every delivery in hand is a stop there, except one held by a problem, which has no step anyway).
 */
function MyTaskCard({ t, userId, tipCents = 0 }: { t: MyTask; userId: string; tipCents?: number }) {
  // DEC-199 (fix queue 12-03 Q1-07): the Back out sheet says what a strike leads to (t is the task here).
  const { t: tr } = useLanguage();
  const active = t.status === "accepted" || t.status === "picked_up" || t.status === "delivered";
  // Exact addresses: never written to the on-device query cache (lh-authz-rls review #6).
  const view = useQuery({ queryKey: ["helpr-tasks", "view", t.task_id], queryFn: () => fetchTaskView(t.task_id), enabled: active, meta: { persist: false } });
  const { done } = useTaskSteps(t.task_id, userId);
  // Back out asks in the app, never window.confirm (lead 2026-10-28); "the seller wasn't there" is SellerAwayStep's.
  const [ask, setAsk] = useState<{ kind: "backOut" } | null>(null);
  const backOut = useMutation({
    mutationFn: () => releaseTask(t.task_id),
    onSettled: () => setAsk(null),
    onSuccess: (r) => done(r.strike ? tr("ddw.v.boStrike") : tr("ddw.v.boFree")),
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // FTU-1262: which strike backing out late would be (the Helpr's own count; a failed read only leaves it out).
  const strikes = useQuery({ queryKey: ["helpr-tasks", "strikes", userId], queryFn: fetchMyDeliveryStrikes, enabled: active && !!userId });
  const v = view.data;
  // DEC-200: until a payout row exists, say the first delivery payout loses the one-time setup fee (only one does).
  const { feeCents, feeKnown } = useDeliverFirstPayFee();
  const feeNote = feeKnown && active && t.payout_status == null && firstDeliveryPay(t.take_home_cents, feeCents).feeTaken;
  const late = backOutCostsStrike(v?.pickup_slot_start);
  const toRoute = (
    <InlineTextButton className="text-left text-ds-13 font-semibold underline" data-task-steps-on-route=""
      onClick={() => document.querySelector("[data-your-route]")?.scrollIntoView({ block: "start" })}>
      {/* DEC-226: once it is picked up, the drop-off steps and "I can't deliver this" live on the route stop only. */}
      {v?.status === "picked_up" ? tl("ddv.q4.stepsOnRoute") : tr("ddw.v.photoOnRoute")}
    </InlineTextButton>
  );
  return (
    <li className="rounded-2xl border border-border bg-card p-4 space-y-2">
      <p className="font-semibold truncate" title={t.title}>{t.title}</p>
      {/* AUD31-27: a delivery that ended unpaid (closed, unfilled, damaged) promises no pay; the line under says why. */}
      {/* DEC-206: no "for you" figure when nothing is sent (the pay covered a debt); once the payout row exists, the
          figure is what it really sends (myTaskPayCents). */}
      <p className="text-sm text-muted-foreground">{sizeWords(t.size)}{active || (t.status === "confirmed" && t.payout_status !== "nothing_due") ? <> · {tr("ddw.v.forYou", { price: formatPrice(myTaskPayCents(t)) })}</> : null}</p>
      {feeNote && <p className="text-ds-12 text-muted-foreground" data-delivery-setup-fee="">{tl("ddv.q118.feeMine", { fee: formatPrice(feeCents) })}</p>}
      {!active && (
        <p className="text-sm">
          {/* DEC-201: each ending in its own words (helpr_my_tasks end_reason), never "damaged" for all four. */}
          {myTaskEndLine(t, confirmedPayLine)}
          {/* FTU-1286: a pay that did not go through says where to fix it (as DeliveryPayoutHeld does). */}
          {t.status === "confirmed" && t.payout_status === "failed" && <>{" "}<Link to="/profile?tab=payment" className="underline font-semibold" data-pay-failed-link="">{tr("ddw.q518.payCheck")}</Link></>}
          {/* AUD31-27: every finished row says the day it ended (when the server sends it). */}
          {t.ended_at && <span className="text-muted-foreground" data-task-ended=""> {ENDED_DAY.format(new Date(t.ended_at))}</span>}
        </p>
      )}
      {/* Deep audit #40: after the drop-off photo the card said nothing until the buyer confirmed. */}
      {t.status === "delivered" && (
        <div role="status" data-task-delivered=""><NextStep className="!text-sm" value={{ who: "them", text: tr("ddw.v.waitBuyer") }} /></div>
      )}
      {/* Q2453: the buyer's tip, all of it the Helpr's (Stripe sends it straight to their account). */}
      {tipCents > 0 && <p className="text-sm">{tr("ddw.v.tipped", { tip: formatPrice(tipCents) })}</p>}
      {active && view.isError && <p className="text-sm" role="alert">{declutterErrorMessage(view.error)}</p>}
      {active && v && (
        <>
          {/* The shared next-step line (owner 11-01 12:02 PM), with the pickup time; the steps are on the route (toRoute). */}
          {!v.problem_open && v.status === "accepted" && (
            // SHO-288: on a shop delivery the pickup party is the shop.
            <NextStep className="!text-sm" value={{ who: "you", text: v.source_kind === "shop_delivery" ? tl("ddv.shop.pickItUp") : tr("ddw.v.pickFromSeller"), by: v.pickup_slot_start ? when(v.pickup_slot_start) : null }} />
          )}
          {v.status === "picked_up" && !v.stuck_stage && (
            <NextStep className="!text-sm" value={{ who: "you", text: tr("ddw.v.takeToBuyer") }} />
          )}
          {/* FTU-1287: the next-step line above already carries the pickup time while it shows. */}
          {v.pickup_slot_start && (v.problem_open || v.status !== "accepted") && <p className="text-sm">{tr("ddw.v.pickup")} <span className="font-medium">{when(v.pickup_slot_start)}</span></p>}
          {v.pickup_address && <p className="text-sm">{tr("ddw.v.pickAt")} <span className="font-medium">{v.pickup_address}</span></p>}
          {v.dropoff_address && <p className="text-sm">{tr("ddw.v.deliverTo")} <span className="font-medium">{v.dropoff_address}</span></p>}
          {/* Audit 1c #4: after "The seller wasn't there" (or any problem on the sale) the steps wait for the decision. */}
          {v.status === "accepted" && v.problem_open && (
            <p className="text-sm font-semibold" role="status" data-task-held="">{tr("ddw.v.reported")}</p>
          )}
          {v.status === "accepted" && !v.problem_open && (
            <>
              {v.handed_over_at && <p className="text-sm" data-task-handed-over="">{v.source_kind === "shop_delivery" ? tl("ddv.shop.handedOver") : tr("ddw.v.sellerHanded")}</p>}
              {toRoute}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" disabled={backOut.isPending}
                  onClick={() => setAsk({ kind: "backOut" })}>
                  {tr("ddv.bo.confirm")}
                </Button>
              </div>
            </>
          )}
          {(v.status === "accepted" || v.status === "picked_up") && <HelprNoShowAnswer taskId={t.task_id} sourceKind={v.source_kind} userId={userId} />}
          {v.status === "picked_up" && toRoute}
          {["accepted", "picked_up", "delivered"].includes(v.status) && <DeliveryTalkButton taskId={t.task_id} side="helpr" />}
          <TaskPhotos view={v} />
        </>
      )}
      <ConfirmSheet open={ask?.kind === "backOut"} title={tr("ddv.bo.title")} confirmLabel={tr("ddv.bo.confirm")} pending={backOut.isPending}
        onConfirm={() => backOut.mutate()} onClose={() => setAsk(null)} testId="delivery-back-out">
        {/* AUD31-26: say whether THIS back-out costs a strike (helpr_task_release: late = under 2 hours before the
            pickup, and free whenever the seller moved the time, which this view cannot see). FTU-1262 / DEC-199: all of
            it in the member's language, with which strike it would be. */}
        {[tr("ddv.bo.anotherTakes"),
          late ? tr("ddv.bo.late") : tr("ddv.bo.early"),
          late && strikes.isSuccess ? nextStrikeLine(strikes.data) : null,
          late ? tr("ddv.strikeLadder") : tr("ddv.backOutWeekly"),
        ].filter(Boolean).join(" ")}
      </ConfirmSheet>
    </li>
  );
}

/**
 * DEC-206: the "for you" figure. Before the payout row exists, the take-home (the rounded-down pay less the job fee);
 * once it exists, its amount_cents (helpr_my_tasks, 20261203200820), which also takes off any fee debt and the one-time
 * setup fee, so the card never promises more than is sent.
 */
export function myTaskPayCents(t: Pick<MyTask, "take_home_cents" | "payout_status" | "amount_cents">): number {
  return t.payout_status != null && typeof t.amount_cents === "number" ? t.amount_cents : t.take_home_cents;
}

/**
 * DEC-206: every helpr_task_payouts.status a confirmed delivery can have (the table's CHECK), in words. Only "succeeded"
 * and "settled_by_hand" say paid; a fee debt that took the whole pay, and a pay held for review, say so.
 */
export function confirmedPayLine(status: MyTask["payout_status"]): string {
  switch (status) {
    case "succeeded":
    case "settled_by_hand":
      return tl("ddv.q4.paidDone");
    case "failed":
      return tl("ddw.v.payFailed");
    case "nothing_due":
      return tl("ddv.q4.payNothingDue");
    case "held_for_review":
      return tl("ddv.q4.payHeld");
    default:
      return tl("ddw.v.payComing");
  }
}

/** helpr_task_release's late rule: under 2 hours before the booked pickup (or no time read yet: say the worst). */
export function backOutCostsStrike(pickupSlotStart: string | null | undefined, now: number = Date.now()): boolean {
  if (!pickupSlotStart) return true;
  const t = new Date(pickupSlotStart).getTime();
  return !Number.isFinite(t) || now > t - 2 * 3_600_000;
}

/**
 * The answers helpr_task_assert_helpr gives a member who may not deliver YET (Q2351, measured
 * 2026-10-27: 233 of 234 members on prod had no payout account, so every one of them who opened
 * this page saw "We couldn't load deliveries." and filed an error_logs row). They are who-may-deliver
 * rules, not failures: a plain notice with the next step, never ErrorState.
 */
const DELIVER_NOT_YET = ["payout_setup_incomplete", "under_18", "declutter_strikes_blocked", "account_restricted"] as const;
type DeliverNotYet = (typeof DELIVER_NOT_YET)[number];

export function deliverNotYet(err: unknown): DeliverNotYet | null {
  const m = (err as { message?: unknown } | null)?.message;
  return typeof m === "string" && (DELIVER_NOT_YET as readonly string[]).includes(m.trim()) ? (m.trim() as DeliverNotYet) : null;
}

function DeliverNotYetNotice({ code }: { code: DeliverNotYet }) {
  const setupPaused = usePayoutSetupPaused();
  const { t: tr } = useLanguage();
  if (code === "payout_setup_incomplete") {
    if (setupPaused) return <PayoutSetupPausedNotice />;
    return (
      <DeclutterNotice title={tr("ddv.ny.payTitle")}>
        {tr("ddv.ny.payBody")}{" "}
        <Link to="/profile?tab=payment" className="underline font-semibold">{tr("ddv.ny.payLink")}</Link>
      </DeclutterNotice>
    );
  }
  if (code === "under_18") return <DeclutterNotice title={tr("ddv.ny.under18")} />;
  return <DeclutterNotice title={tr("ddv.ny.closed")}>{declutterErrorMessage({ message: code })}</DeclutterNotice>;
}

/** /declutter?view=deliver: a Helpr's vehicle, deliveries to take, and their own deliveries. */
export function DeliverView() {
  // FTU-1271: the payout prompt after a take belongs to the tab, so it outlives the card that was taken.
  return <DeliverPayoutPromptHost><DeliverViewBody /></DeliverPayoutPromptHost>;
}

function DeliverViewBody() {
  const { user } = useCurrentUser();
  // Audit 11-30 #41: the tab's words in the member's language (enDeclSell ddv.*). `tr`: `t` names a task below.
  const { t: tr } = useLanguage();
  const userId = user?.id ?? "";
  const [where, setWhere] = useState<{ lat: number; lng: number } | null>(null);
  const mine = useQuery({ queryKey: ["helpr-tasks", "mine"], queryFn: fetchMyTasks, enabled: !!userId });
  // Q2452: no car, no deliveries (the server lists, offers and lets take none); the same query VehicleForm reads.
  const vehicle = useQuery({ queryKey: ["helpr-tasks", "vehicle", userId], queryFn: () => fetchMyVehicle(userId), enabled: !!userId });
  const noCar = vehicle.isSuccess && !vehicle.data?.has_car;
  // Where "Your vehicle" sits is decided once, from the first read, so saving the first car never moves (remounts) it.
  const [vehicleFirst, setVehicleFirst] = useState<boolean | null>(null);
  // FTU-1292: the explainer folds (or not) from the first read only, so saving the first car never shifts the page.
  const [explainerFolded, setExplainerFolded] = useState<boolean | null>(null);
  // FTU-1278: a failed read shows the form first too, with its own error and Retry (it never showed before).
  if (vehicleFirst === null && (vehicle.isSuccess || vehicle.isError)) setVehicleFirst(vehicle.isError ? true : !vehicle.data?.has_car);
  if (explainerFolded === null && (vehicle.isSuccess || vehicle.isError)) setExplainerFolded(vehicle.isSuccess && !!vehicle.data?.has_car);
  // Q2453: tips on the Helpr's deliveries (a failed read only hides the tip line).
  const tips = useQuery({ queryKey: ["helpr-tasks", "tips", userId], queryFn: () => fetchTipsOnMyDeliveries(userId), enabled: !!userId });
  const open = useQuery({ queryKey: ["helpr-tasks", "open", where?.lat ?? null, where?.lng ?? null], queryFn: () => fetchOpenTasks(where), enabled: !!userId });
  // Audit 1c D3-6: every open delivery, whatever the vehicle, by area (a failed read only hides the count and the map).
  const counts = useQuery({ queryKey: ["helpr-tasks", "open-count"], queryFn: fetchOpenCount, enabled: !!userId });
  // FTU-1262 (fix queue 12-03 Q1-07): the Helpr's own delivery strike count (a failed read only hides the line).
  const strikes = useQuery({ queryKey: ["helpr-tasks", "strikes", userId], queryFn: fetchMyDeliveryStrikes, enabled: !!userId });
  // FTU-1296: the two reasons the server refuses a new delivery, said once above the list (Accept goes off on the cards).
  // Shares the "my route" suggestions read with RouteSuggestions; a failed read only hides the release notice.
  const capRead = useQuery({ queryKey: ["helpr-tasks", "suggest", null], queryFn: () => fetchRouteSuggestions(null), enabled: !!userId && !!vehicle.data?.has_car, meta: { persist: false } });
  const locate = useMutation({
    mutationFn: currentPosition,
    onSuccess: (p) => setWhere(p),
    // Audit 3 (A3-2): the shared location_required words talk about a pickup address; sorting the list is not that.
    onError: (err) =>
      toast.error(err instanceof Error && err.message === "location_required" ? tr("ddv.locErr") : declutterErrorMessage(err)),
  });
  if (!userId) return null;
  const myList = mine.data ?? [];
  // What Deliver is and what a driver earns, from the real pay rule (owner 2026-10-28: "just explain it better").
  const intro = <DeliverExplainer />;
  // Q2351: who may deliver is a designed answer (helpr_task_assert_helpr), never an error screen.
  const notYet = deliverNotYet(open.error) ?? deliverNotYet(mine.error);
  const notPickedUp = myList.filter((t) => t.status === "accepted").length;
  const takeBlock: "too_many_taken" | "too_many_releases" | null =
    notPickedUp >= 2 || capRead.data?.reason === "too_many_taken" ? "too_many_taken" : capRead.data?.reason === "too_many_releases" ? "too_many_releases" : null;
  const inHand = myList.some((t) => t.status === "accepted" || t.status === "picked_up" || t.status === "delivered");
  // DEC-198: a Helpr who may not take new deliveries (3 Declutter strikes, say) still finishes the ones in hand: the
  // notice then stands only in place of "Deliveries you can take" (the server still takes every step on those).
  if (notYet && !inHand) {
    return (
      <div className="space-y-6">
        {intro}
        <DeliverNotYetNotice code={notYet} />
      </div>
    );
  }
  // Audit DD D1 (lead 2026-10-30): a Helpr with no car starts at "Your vehicle" (step 1) under the full explainer; once a
  // car is saved, Go online comes first (#145), then the deliveries to take, and the explainer folds to its title.
  const setUp = vehicle.isSuccess && !!vehicle.data?.has_car;
  const openList = open.data ?? [];
  const busyRows = counts.data ?? openList;
  const waiting = (counts.data ?? []).reduce((n, r) => n + r.open_count, 0);
  // FTU-1001: "Your vehicle" is the last block for a returning Helpr, so the hints that name it carry a way to it.
  const toVehicle = () => document.getElementById("your-vehicle")?.scrollIntoView({ block: "start" });
  const toVehicleLink = <> <InlineTextButton className="text-ds-13 font-semibold underline" data-to-vehicle="" onClick={toVehicle}>{tr("ddw.q518.toVehicle")}</InlineTextButton></>;
  // FTU-1293: no empty box for deliveries the Helpr has not taken (a failed or loading read still shows).
  const hasStrikes = strikes.isSuccess && strikes.data > 0;
  const showMine = mine.isError || mine.isLoading || myList.length > 0 || hasStrikes;
  const yourDeliveries = (
    <section className="space-y-3" aria-label={tr("ddv.mine")} data-your-deliveries="">
      <h2 className="text-base font-semibold">{tr("ddv.mine")}</h2>
      {/* FTUD-116: no "You have no delivery strikes" line at 0; the count shows once there is one. */}
      {strikes.isSuccess && strikes.data > 0 && <p className="text-sm" data-delivery-strikes={strikes.data}>{strikeCountLine(strikes.data)}</p>}
      {mine.isError ? (
        <ErrorState variant="inline" title={tr("ddv.mineErr")} body={declutterErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />
      ) : mine.isLoading ? (
        <p className="text-sm text-muted-foreground" role="status">{tr("ddv.mineLoading")}</p>
      ) : myList.length === 0 ? (
        hasStrikes ? null : <DeclutterEmptyCard icon={PackageCheck} title={tr("ddv.mineNone")} data-deliver-mine-empty="">{tr("ddv.mineNoneBody")}</DeclutterEmptyCard>
      ) : (
        <>
          <DeliveryPayoutHeld tasks={myList} />
          <ul className="space-y-3">{myList.map((t) => <MyTaskCard key={t.task_id} t={t} userId={userId} tipCents={tips.data?.get(t.task_id) ?? 0} />)}</ul>
        </>
      )}
    </section>
  );
  return (
    <div className="space-y-6">
      {explainerFolded === true ? <DeliverExplainer collapsed /> : intro}
      {vehicleFirst === true && <VehicleForm userId={userId} />}
      {/* Audit 1122 #145: the switch that brings deliveries to you sits above both lists (under a just-saved first car, which never moves). */}
      {setUp && !notYet && <GoOnlineCard userId={userId} where={where} />}
      {myList.some((t) => t.status === "accepted" || t.status === "picked_up") && <DeliveryRoute userId={userId} where={where} />}
      {/* DEC-214 / FTU-1273: with work in hand, the Helpr's own deliveries sit right under the route, above the open list. */}
      {inHand && showMine && yourDeliveries}
      <section className="space-y-3" aria-label={tr("ddv.nearAria")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{tr("ddv.canTake")}</h2>
          {setUp && !notYet && (
            <Button type="button" variant="outline" size="sm" disabled={locate.isPending} onClick={() => locate.mutate()}>
              {where ? tr("ddv.updateLoc") : tr("ddv.nearest")}
            </Button>
          )}
        </div>
        {!notYet && noCar && waiting > 0 && (
          <p className="text-sm font-semibold" data-open-count="">{waiting === 1 ? tr("ddv.waiting1") : tr("ddv.waitingN", { n: waiting })}</p>
        )}
        {notYet ? (
          <DeliverNotYetNotice code={notYet} />
        ) : noCar ? (
          <p className="text-sm text-muted-foreground" role="status">{tr("ddv.addCar")}{toVehicleLink}</p>
        ) : open.isError ? (
          <ErrorState variant="inline" title={tr("ddv.loadErr")} body={declutterErrorMessage(open.error)} onRetry={() => void open.refetch()} />
        ) : open.isLoading ? (
          <p className="text-sm text-muted-foreground" role="status">{tr("ddv.loading")}</p>
        ) : openList.length === 0 ? (
          <DeclutterEmptyCard icon={Truck} title={tr("ddv.noneTitle")} data-deliver-open-empty="">{busyRows.length > 0 ? tr(vehicle.data?.has_truck ? "ddw.q518.noneBusyFar" : "ddw.q518.noneBusy") : vehicle.data?.has_truck ? tr("ddv.noneTruck") : <>{tr("ddv.noneCar")}{toVehicleLink}</>}</DeclutterEmptyCard>
        ) : (
          <>
            {takeBlock && <p className="text-sm font-semibold" role="status" data-take-blocked={takeBlock}>{takeBlock === "too_many_taken" ? tr("ddw.q519.tooManyTaken") : tr("ddw.sug.tooManyReleases")}</p>}
            <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3" data-open-list="">{openList.map((t) => <OpenTaskRow key={t.task_id} t={t} blocked={takeBlock !== null} />)}</ul>
          </>
        )}
      </section>
      {!inHand && showMine && yourDeliveries}
      {/* Q2435, narrowed by audit DD D2: where open deliveries wait, by parish (counts only); shown only when one does. */}
      {busyRows.length > 0 && <BusyAreasCard deliveries={busyRows} />}
      {vehicleFirst === false && <VehicleForm userId={userId} />}
    </div>
  );
}

/**
 * Admin > Shops Orders (Shops M4, migration 20261019071055_shops_refunds_cancels_strikes;
 * spec L43, L75; docs/OPEN.md Q1952 / Q2156).
 *
 * One read, shops_admin_queue (admin only): open "I didn't get it" problems
 * (the shop's payout waits for this screen), refunds Stripe has not finished,
 * shop payouts pending / failed / on hold, and active Shops strikes.
 *
 *   Pay the shop      shops_admin_pay_shop (the buyer did get it; a note is required)
 *   Refund by reason  shop-checkout admin_refund (the SQL decides who carries the
 *                     card fee: shop fault = the shop, no fault = the buyer keeps
 *                     paying the card cost, our mistake = Louisiana Helpr, shop
 *                     removed = the shop); a note is required
 *   Strikes           shops_admin_remove_strike / shops_admin_give_strike (note required)
 *   Record a refund made in Stripe
 *                     shop-checkout admin_record_hand_refund (/code-review of shops-m3-v1 #1,
 *                     v2 rule B: the edge reads the refund from Stripe and checks it is
 *                     on this order's payment for this amount, then records it):
 *                     a refund made by hand in the Stripe Dashboard, recorded by its
 *                     re_ id and amount. No new Stripe refund is made; the order
 *                     closes as refunded / partly refunded and the shop's payout is
 *                     held. The webhook records most of these on its own; the ops
 *                     alert points here when it could not.
 * A brand-new RPC the database has not deployed yet (PGRST202) shows as "not on the
 * server yet", never as an empty queue or a raw error (/code-review of shops-m3-v1 #8).
 *   Payout hold       the existing admin_set_payout_hold / admin_release_payout_hold
 *                     (usePayoutHolds, which also freezes Stripe's automatic payouts)
 *
 * Test rows (an order with a test account on either side) are left out (owner 2026-10-27).
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SHOP_PAYOUT_MAX_TRIES } from "@/lib/shops/handover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { AdminCard, AdminViewShell } from "./AdminViewShell";
import { withoutTestRows } from "./seedRows";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcErrorMessage } from "./adminRpcErrorCopy";
import { usePayoutHolds } from "./adminPayoutBatches/usePayoutHolds";
import { adminRecordHandRefund, adminRefundOrder, formatCents, type AdminRefundReason } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { taskPhotoUrl } from "@/lib/helprTasks/photoUrl";
import { isShopProblemPhotoPath, readyPhotoUrl } from "@/lib/shops/handover";
import ShopsPaperworkCard from "./ShopsPaperworkCard";
import { ShopItemsReviewCard } from "./settings/ShopItemsReviewCard";
import { useSinglePhotoViewer } from "@/components/useInAppPhotoViewer";
import { HELD_FOR_REVIEW_ID } from "./adminPayoutBatches/heldReason";

/** SHO-456: Payout batches' Held for review card, where held and stopped payouts and refunds are decided. */
const HELD_FOR_REVIEW_LINK = `/admin?view=payouts#${HELD_FOR_REVIEW_ID}`;

/**
 * SHO-456: a payout a person has to act on: on hold, held for review, or failed 3 times or more. Anything else is
 * pending or retrying on its own and pays on the next run.
 */
function payoutNeedsAdmin(p: Pick<PayoutRow, "status" | "attempts" | "on_hold">): boolean {
  return p.on_hold || p.status === "held_for_review" || (p.status === "failed" && p.attempts >= 3);
}

interface Problem {
  order_id: string; seller_id: string | null; shop_name: string | null; ready_date: string; total_cents: number;
  card_fee_cents: number | null; handover_mode: string; problem_at: string; problem_note: string; ready_at: string | null; is_seed: boolean;
  /**
   * The Helpr's answer photo (helpr-tasks bucket) when the Helpr answered a shop's "didn't come" with one (20261107035259),
   * or S018 (20261112090512) the buyer's own problem photo (shop-handover bucket, `<buyer>/shops/problem/<order>/<file>`).
   */
  problem_photo_path?: string | null;
  /**
   * SHO-442: the shop's own photo of the order left out or marked ready (shop-handover bucket), which shops_admin_queue
   * has returned since 20261107035259. On a "Left out" order it is the shop's proof, so it sits beside the buyer's side.
   */
  ready_photo_path?: string | null;
  /**
   * SHO-442 (20261203170024): on a Helpr delivery (fulfillment 'helpr_delivers'), the Helpr task's pickup and drop-off
   * photos (helpr-tasks bucket). NULL for every other order.
   */
  fulfillment?: string | null;
  helpr_pickup_photo_path?: string | null;
  helpr_dropoff_photo_path?: string | null;
}
interface RefundRow {
  refund_id: string; order_id: string; reason: string; refund_cents: number; status: string; attempts: number;
  last_error: string | null; created_at: string; is_seed: boolean;
}
interface PayoutRow {
  payout_id: string; order_id: string; seller_id: string | null; shop_name: string | null; amount_cents: number; status: string;
  attempts: number; last_error: string | null; review_reason?: string | null; on_hold: boolean; hold_reason: string | null; is_seed: boolean;
}
interface StrikeRow {
  strike_id: string; user_id: string; offender_side: "buyer" | "shop"; reason: string; order_id: string | null;
  given_at: string; expires_at: string; active_count: number; is_seed: boolean;
}
/** SHO-465: the year's Louisiana sales through Shops + Declutter (facilitated_la_sales_cents), as shops_admin_queue returns it. */
interface Facilitator { year: number; ytd_cents: number; warn_cents: number; duty_cents: number }
interface Queue {
  problems: Problem[]; refunds: RefundRow[]; payouts: PayoutRow[]; strikes: StrikeRow[]; facilitator?: Facilitator | null; notDeployed?: boolean;
}

const NOT_DEPLOYED = "This isn't on the server yet (it is still deploying). Try again in a few minutes.";

const REFUND_REASONS: { value: AdminRefundReason; label: string; detail: string }[] = [
  { value: "problem_shop_fault", label: "The shop's fault", detail: "Full refund. The shop pays the card fee and gets a Shops strike." },
  // SHO-471: says who keeps what. "Shop removed" is not offered on one order: hiding a shop applies it on its own.
  { value: "problem_no_fault", label: "Nobody's fault", detail: "The buyer gets the price and its tax back. The card-processing cost isn't refunded. No strike." },
  { value: "problem_our_mistake", label: "Our mistake", detail: "Full refund. Louisiana Helpr carries the card fee." },
];

/** SHO-464: refund reasons, payout and refund statuses and strike reasons in words, never the database key. */
const REFUND_REASON_WORDS: Record<string, string> = {
  problem_shop_fault: "Shop's fault", problem_no_fault: "Nobody's fault", problem_our_mistake: "Our mistake",
  shop_removed: "Shop removed", shop_cancelled: "Shop cancelled",
};
const STATUS_WORDS: Record<string, string> = {
  pending: "Waiting for Stripe", failed: "Failed, trying again", held_for_review: "Held for review",
};
const STRIKE_REASON_WORDS: Record<string, string> = {
  buyer_cancelled_late: "Cancelled too late", buyer_no_show: "Didn't pick up", no_ready_photo: "Left out with no photo",
  problem_shop_fault: "Refunded as the shop's fault", shop_cancelled: "Shop cancelled an accepted order", admin_strike: "Given by an admin",
};
const words = (map: Record<string, string>, key: string) => map[key] ?? key.replace(/_/g, " ");
/** " (2 tries)", or nothing before the first try. */
const tries = (n: number) => (n > 0 ? ` (${n === 1 ? "1 try" : `${n} tries`})` : "");
const dollars = (cents: number) => `$${Math.floor(cents / 100).toLocaleString("en-US")}`;

/** SHO-468: `about` restates what the dialog acts on ("Cajun Sweets · $24.00 · ready Fri, Dec 5"). */
type Action =
  | { kind: "pay"; orderId: string; about: string }
  | { kind: "refund"; orderId: string; about: string }
  | { kind: "remove_strike"; strikeId: string; about: string }
  | { kind: "give_strike"; orderId: string; side: "buyer" | "shop"; about: string }
  | { kind: "hold"; sellerId: string; about: string };

/** An admin RPC's refusal, carrying its words (read at each call site with rpcErrorMessage). */
function adminFail(error: { message: string }, notDeployed: boolean, userMessage: string | null): never {
  throw Object.assign(new Error(error.message), error, { userMessage: (notDeployed ? NOT_DEPLOYED : userMessage) ?? undefined });
}

async function fetchQueue(): Promise<Queue> {
  const { data, error } = await supabase.rpc("shops_admin_queue");
  if (error && isMissingRpcNamed(error, "shops_admin_queue")) return { problems: [], refunds: [], payouts: [], strikes: [], notDeployed: true };
  if (error) adminFail(error, false, rpcErrorMessage("shops_admin_queue", error));
  const q = (data ?? {}) as Partial<Queue>;
  // Owner 2026-10-27: admin never shows a test (is_seed) row.
  return {
    problems: withoutTestRows(q.problems ?? []),
    refunds: withoutTestRows(q.refunds ?? []),
    payouts: withoutTestRows(q.payouts ?? []),
    strikes: withoutTestRows(q.strikes ?? []),
    facilitator: q.facilitator ?? null,
  };
}

/** Runs one decision. A refund answers the cents sent back to the buyer (SHO-468); anything else answers 0. */
async function runAction(a: Action, note: string, reason: AdminRefundReason | null): Promise<number> {
  if (a.kind === "pay") {
    const { error } = await supabase.rpc("shops_admin_pay_shop", { p_order_id: a.orderId, p_note: note });
    if (error) adminFail(error, isMissingRpcNamed(error, "shops_admin_pay_shop"), rpcErrorMessage("shops_admin_pay_shop", error));
  } else if (a.kind === "refund") {
    if (!reason) throw new Error("invalid_reason");
    return await adminRefundOrder(a.orderId, reason, note);
  } else if (a.kind === "remove_strike") {
    const { error } = await supabase.rpc("shops_admin_remove_strike", { p_strike_id: a.strikeId, p_note: note });
    if (error) adminFail(error, isMissingRpcNamed(error, "shops_admin_remove_strike"), rpcErrorMessage("shops_admin_remove_strike", error));
  } else if (a.kind === "give_strike") {
    const { error } = await supabase.rpc("shops_admin_give_strike", { p_order_id: a.orderId, p_side: a.side, p_note: note });
    if (error) adminFail(error, isMissingRpcNamed(error, "shops_admin_give_strike"), rpcErrorMessage("shops_admin_give_strike", error));
  }
  return 0;
}

const TITLES: Record<Action["kind"], string> = {
  pay: "Pay the shop?",
  refund: "Refund this order?",
  remove_strike: "Remove this strike?",
  give_strike: "Give a Shops strike?",
  // SHO-463: the hold is account-wide (admin_set_payout_hold is keyed on the member), so the title says so.
  hold: "Hold all payouts to this shop's owner?",
};

/** SHO-468: each decision's button and what the toast says after it. */
const PRIMARY: Record<Action["kind"], string> = {
  pay: "Pay the shop",
  refund: "Refund the buyer",
  remove_strike: "Remove the strike",
  give_strike: "Give the strike",
  hold: "Hold payouts",
};
const DONE: Record<Action["kind"], string> = {
  pay: "Paid. The shop and the buyer were told.",
  refund: "Refunded. Both sides were told.",
  remove_strike: "Strike removed. They were told.",
  give_strike: "Strike given. They were told.",
  hold: "Payouts held.",
};

/** SHO-468: the toast after a decision; a refund names the amount the buyer got back. */
function doneMessage(kind: Action["kind"], refundCents: number): string {
  return kind === "refund" && refundCents > 0 ? `Refunded ${formatCents(refundCents)} to the buyer. Both sides were told.` : DONE[kind];
}

function actionDescription(a: Action | null): string {
  if (!a) return "";
  if (a.kind === "pay") return "The order finishes and the shop is paid (minus any card-fee debt).";
  // SHO-455: one order gives a member one strike (shop_give_strike, 20261203210504), so say which button gives it.
  if (a.kind === "give_strike" && a.side === "shop") return "Refunding as \"The shop's fault\" already gives this strike. Use this only if you're paying the shop. Other admins see your note in the audit log.";
  if (a.kind === "hold") return "This stops every payout to this member (Shops, Declutter and Helpr jobs) and pauses their Stripe automatic payouts until an admin releases it. Your note shows to other admins.";
  return "Other admins see your note in the audit log.";
}

/** "Fri, Dec 5" for a ready_date ("2026-12-05"), read as a calendar day. */
function readyDay(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "12.34" or "$12.34" -> 1234 cents; anything else -> null. */
function parseDollarsToCents(text: string): number | null {
  const m = /^\$?\s*(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}



const HAND_OUTCOME: Record<string, string> = {
  closed_refunded: "Recorded. The order is closed as refunded and the shop is not paid for it.",
  closed_partially_refunded: "Recorded. The order is closed as partly refunded; any shop payout is held for review.",
  recorded_refund_held: "Recorded. The order's own refund is held (never sent on top): settle or release it in Payout batches > Held for review.",
  recorded_other_order: "That refund is already recorded on a different order. Nothing changed.",
  recorded_not_charged: "Recorded. The order was never recorded as charged, so it is held: check it.",
  recorded_row_already_settled: "Recorded. The app's own refund had already gone out: the buyer may have been refunded twice.",
  recorded_after_payout: "Recorded. The shop had already been paid: recover it from the shop by hand.",
  already: "This refund was already recorded.",
};

function RecordHandRefund({ onDone }: { onDone: () => void }) {
  const ids = useId();
  const [orderId, setOrderId] = useState("");
  const [refundId, setRefundId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const cents = parseDollarsToCents(amount);
  const save = useMutation({
    mutationFn: () => adminRecordHandRefund(orderId.trim(), refundId.trim(), cents ?? 0, note.trim()),
    onSuccess: (outcome) => {
      toast.success(HAND_OUTCOME[outcome] ?? "Recorded.");
      setOrderId(""); setRefundId(""); setAmount(""); setNote("");
      onDone();
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const ready = /^[0-9a-f-]{36}$/i.test(orderId.trim()) && /^(re|pyr)_[A-Za-z0-9]+$/.test(refundId.trim()) && cents !== null
    && note.trim().length > 0 && note.length <= 500;
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      data-testid="admin-shops-hand-refund"
      onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}
    >
      <div className="space-y-1">
        <Label htmlFor={`${ids}-order`}>Order id</Label>
        <Input id={`${ids}-order`} value={orderId} onChange={(e) => setOrderId(e.target.value)} autoComplete="off" />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${ids}-refund`}>Stripe refund id (re_…)</Label>
        <Input id={`${ids}-refund`} value={refundId} onChange={(e) => setRefundId(e.target.value)} autoComplete="off" />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${ids}-amount`}>Amount refunded ($)</Label>
        <Input id={`${ids}-amount`} value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} autoComplete="off" />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${ids}-note`}>Note (required)</Label>
        <Textarea id={`${ids}-note`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" disabled={!ready || save.isPending}>{save.isPending ? "Saving…" : "Record the refund"}</Button>
      </div>
    </form>
  );
}

const short = (id: string | null) => (id ? id.slice(0, 8) : "gone");

export default function AdminShopsOrders() {
  const qc = useQueryClient();
  const noteId = useId();
  const { user } = useCurrentUser();
  const holds = usePayoutHolds(user?.id);
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<AdminRefundReason | null>(null);
  // SHO-463: Release asks first, then says it worked.
  const [releaseFor, setReleaseFor] = useState<string | null>(null);
  const queue = useQuery({ queryKey: ["admin-shops-queue"], queryFn: fetchQueue, meta: { persist: false } });
  const open = (a: Action) => { setNote(""); setReason(null); setAction(a); };
  const act = useMutation({
    mutationFn: async (): Promise<number> => {
      if (!action) return 0;
      if (action.kind === "hold") {
        if (!(await holds.addHold(action.sellerId, note.trim()))) throw Object.assign(new Error("hold_failed"), { toasted: true });
        return 0;
      }
      return runAction(action, note.trim(), reason);
    },
    onSuccess: (refundCents) => { toast.success(action ? doneMessage(action.kind, refundCents) : "Saved."); setAction(null); },
    onError: (err) => {
      // usePayoutHolds already said why a hold failed.
      if (!(err as { toasted?: boolean }).toasted) toast.error(shopsErrorMessage(err));
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["admin-shops-queue"] }); },
  });
  const release = useMutation({
    mutationFn: async (sellerId: string) => {
      // usePayoutHolds says why when it fails.
      if (!(await holds.releaseHold(sellerId))) throw Object.assign(new Error("release_failed"), { toasted: true });
    },
    onSuccess: () => { toast.success("Hold released."); setReleaseFor(null); },
    onError: (err) => { if (!(err as { toasted?: boolean }).toasted) toast.error(shopsErrorMessage(err)); },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["admin-shops-queue"] }); },
  });

  if (queue.isError) {
    return <ErrorState variant="inline" title="We couldn't load the Shops queue." body={shopsErrorMessage(queue.error)} onRetry={() => void queue.refetch()} />;
  }
  if (queue.isLoading || !queue.data) {
    return (
      <AdminViewShell>
        <div role="status" aria-label="Loading the Shops queue" className="space-y-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
        </div>
      </AdminViewShell>
    );
  }
  const q = queue.data;
  const needsReason = action?.kind === "refund";
  const needsYou = q.payouts.filter(payoutNeedsAdmin);
  const onTheirWay = q.payouts.filter((p) => !payoutNeedsAdmin(p));
  const notDeployedNotice = (
    <p role="status" className="rounded-xl border border-border p-3 text-sm" data-testid="admin-shops-not-deployed">
      The Shops queue isn't on the server yet (it is still deploying). Check again in a few minutes.
    </p>
  );
  // Q1952: permits and Secretary of State numbers (the paperwork part of the one Shops queue, L73). One element for
  // both returns below.
  const paperwork = <ShopsPaperworkCard />;
  // SHO-462: with no queue read, the four queue cards would read as "all clear". Show only the notice and the
  // Paperwork card (it has its own not-deployed check).
  if (q.notDeployed) {
    return (
      <AdminViewShell>
        {notDeployedNotice}
        {paperwork}
      </AdminViewShell>
    );
  }
  const fac = q.facilitator;
  return (
    <AdminViewShell>
      {/* SHO-465: the year's Louisiana sales total, always, not only after the one-time warning notice. */}
      {fac && (
        <p role="status" className="rounded-xl border border-border p-3 text-sm" data-testid="admin-shops-facilitator">
          Louisiana sales through Shops + Declutter this year: {dollars(fac.ytd_cents)} of the {dollars(fac.duty_cents)} registration line (warning at {dollars(fac.warn_cents)}).
        </p>
      )}
      {/* SHO-459: one line saying what this screen is for, under its title. */}
      <p className="text-sm text-muted-foreground" data-testid="admin-shops-intro">
        Everything in Shops that waits on a person. Reports about shops, items and reviews are in Reports.
      </p>

      <AdminCard title="Problems" subtitle="A buyer says they didn't get a paid order. The shop's payout waits for you.">
        {q.problems.length === 0 ? <p className="text-sm text-muted-foreground">No open problems.</p> : (
          <ul className="space-y-3">
            {q.problems.map((p) => {
              const about = `${p.shop_name ?? "A shop"} · ${formatCents(p.total_cents)} · ready ${readyDay(p.ready_date)}`;
              return (
              <li key={p.order_id} className="space-y-1 rounded-xl border border-border p-3" data-testid="admin-shops-problem">
                <p className="text-sm font-semibold">{p.shop_name ?? "A shop"} · {formatCents(p.total_cents)} · ready {p.ready_date}</p>
                <p className="text-sm [overflow-wrap:anywhere]">"{p.problem_note}"</p>
                <ProblemSides p={p} />
                <p className="text-xs text-muted-foreground">
                  {p.handover_mode === "porch" ? "Left out" : "In person"}; {p.ready_at ? "the shop marked it ready" : "never marked ready"}.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "pay", orderId: p.order_id, about })}>Pay the shop</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "refund", orderId: p.order_id, about })}>Refund…</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "give_strike", orderId: p.order_id, side: "shop", about })}>Strike the shop</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "give_strike", orderId: p.order_id, side: "buyer", about })}>Strike the buyer</Button>
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </AdminCard>

      {/* SHO-443 / SHO-459: items the photo or word check held, in the one Shops queue (spec L73), after Problems. */}
      <ShopItemsReviewCard />

      {/* Q1952: the paperwork card. */}
      {paperwork}

      <AdminCard title="Payouts that need you" subtitle="On hold, held for review, or failed 3 times or more.">
        {needsYou.length === 0 ? <p className="text-sm text-muted-foreground">Nothing needs you.</p> : (
          <ul className="space-y-2">
            {needsYou.map((p) => (
              <li key={p.payout_id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="admin-shops-payout">
                <span>{p.shop_name ?? "A shop"} · {formatCents(p.amount_cents)} · {words(STATUS_WORDS, p.status)}{tries(p.attempts)}{p.on_hold ? ` · ON HOLD: ${p.hold_reason ?? ""}` : ""}</span>
                {p.status === "failed" && p.attempts >= SHOP_PAYOUT_MAX_TRIES && (
                  <span className="block w-full text-xs text-muted-foreground" data-testid="admin-shops-payout-gave-up">
                    Stopped after 12 tries. Pay it in Stripe, then mark it settled in{" "}
                    <Link to={HELD_FOR_REVIEW_LINK} className="underline">Payout batches &gt; Held for review</Link>.
                  </span>
                )}
                {p.status === "held_for_review" && p.review_reason && (
                  <span className="block w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    Held for review: {p.review_reason}. Decide it in{" "}
                    <Link to={HELD_FOR_REVIEW_LINK} className="underline">Payout batches &gt; Held for review</Link>.
                  </span>
                )}
                {p.seller_id && (p.on_hold ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => setReleaseFor(p.seller_id!)}>Release hold</Button>
                ) : (
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "hold", sellerId: p.seller_id!, about: `${p.shop_name ?? "A shop"} · ${formatCents(p.amount_cents)}` })}>Hold payouts</Button>
                ))}
              </li>
            ))}
          </ul>
        )}
        {onTheirWay.length > 0 && (
          <>
            <p className="mt-3 text-sm text-muted-foreground" data-testid="admin-shops-payouts-on-their-way">
              {onTheirWay.length === 1 ? "1 payout on its way (nothing to do)." : `${onTheirWay.length} payouts on their way (nothing to do).`}
            </p>
            {/* Still holdable (a fraud worry, say) before the next run pays it. */}
            <ul className="mt-2 space-y-2">
              {onTheirWay.map((p) => (
                <li key={p.payout_id} className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="admin-shops-payout-on-way">
                  <span>{p.shop_name ?? "A shop"} · {formatCents(p.amount_cents)}</span>
                  {p.seller_id && (
                    <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "hold", sellerId: p.seller_id!, about: `${p.shop_name ?? "A shop"} · ${formatCents(p.amount_cents)}` })}>Hold payouts</Button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </AdminCard>

      <AdminCard title="Refunds not finished" subtitle="Refunds we started that Stripe hasn't finished. We try again every 10 minutes, so most clear on their own. Act only on one that keeps failing or is held for review. After 12 tries, settle it in Payout batches > Held for review.">
        {q.refunds.length === 0 ? <p className="text-sm text-muted-foreground">Every refund went through.</p> : (
          <ul className="space-y-2">
            {q.refunds.map((r) => (
              <li key={r.refund_id} className="text-sm" data-testid="admin-shops-refund">
                {formatCents(r.refund_cents)} · {words(REFUND_REASON_WORDS, r.reason)} · {words(STATUS_WORDS, r.status)}{tries(r.attempts)} · order {short(r.order_id)}
                {r.last_error && <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.last_error}</span>}
              </li>
            ))}
          </ul>
        )}
      </AdminCard>

      <AdminCard title="Active Shops strikes" subtitle="Shops has its own count; 3 active strikes pause Shops for that member. Each ends after a year.">
        {q.strikes.length === 0 ? <p className="text-sm text-muted-foreground">No active strikes.</p> : (
          <ul className="space-y-2">
            {q.strikes.map((s) => (
              <li key={s.strike_id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="admin-shops-strike">
                <span>{s.offender_side === "shop" ? "Shop" : "Buyer"} {short(s.user_id)} · {words(STRIKE_REASON_WORDS, s.reason)} · {s.active_count} of 3 · ends {new Date(s.expires_at).toLocaleDateString()}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "remove_strike", strikeId: s.strike_id, about: `${s.offender_side === "shop" ? "Shop" : "Buyer"} ${short(s.user_id)} · ${words(STRIKE_REASON_WORDS, s.reason)}` })}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
      </AdminCard>

      <AdminCard
        title="Record a refund made in Stripe"
        subtitle="Refunded a Shops order by hand in the Stripe Dashboard? Record it here. No new refund is made; the order closes and the shop is not paid for it."
      >
        <RecordHandRefund onDone={() => { void qc.invalidateQueries({ queryKey: ["admin-shops-queue"] }); }} />
      </AdminCard>

      <BrandConfirmDialog
        open={!!action}
        onOpenChange={(o) => { if (!o) setAction(null); }}
        title={action ? TITLES[action.kind] : ""}
        description={action ? (
          <>
            <span className="block font-semibold text-foreground" data-testid="admin-shops-action-about">{action.about}</span>
            {actionDescription(action)}
          </>
        ) : ""}
        primaryLabel={act.isPending ? "Saving…" : action ? PRIMARY[action.kind] : ""}
        primaryDisabled={act.isPending || !note.trim() || note.length > 500 || (needsReason && !reason)}
        onPrimary={(e) => { e.preventDefault(); act.mutate(); }}
        secondaryLabel="Cancel"
      >
        {needsReason && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Whose fault?</legend>
            {REFUND_REASONS.map((r) => (
              <label key={r.value} className="flex min-h-11 items-start gap-2 text-sm">
                <input type="radio" className="mt-0.5 h-4 w-4 min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }} name="shop-refund-reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} />
                <span><span className="font-semibold">{r.label}.</span> {r.detail}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="space-y-1">
          <Label htmlFor={noteId}>Note (required)</Label>
          <Textarea id={noteId} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </div>
      </BrandConfirmDialog>

      <BrandConfirmDialog
        open={!!releaseFor}
        onOpenChange={(o) => { if (!o && !release.isPending) setReleaseFor(null); }}
        title="Release the hold?"
        description="Payouts to this member start again on the next run, and Stripe automatic payouts switch back on."
        primaryLabel={release.isPending ? "Saving…" : "Release the hold"}
        primaryDisabled={release.isPending}
        onPrimary={(e) => { e.preventDefault(); if (releaseFor) release.mutate(releaseFor); }}
        secondaryLabel="Cancel"
      />
    </AdminViewShell>
  );
}

/** "Tue, Dec 5, 4:10 PM": the moment each side's photo was taken, in the member's own locale. */
const whenShort = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * A photo in the private shop-handover bucket (the shop's ready photo, S018 the buyer's problem photo; an admin reads it
 * with a 10-minute link), or (helpr) one in the private helpr-tasks bucket (SHO-442: the Helpr's pickup, drop-off and
 * answer photos). A tap opens it in the app's own viewer.
 */
function ShopHandoverPhoto({ path, alt, failText, onOpen, helpr = false }: {
  path: string; alt: string; failText: string; onOpen: (src: string, alt: string) => void; helpr?: boolean;
}) {
  const url = useQuery({
    queryKey: helpr ? ["helpr-tasks", "photo", path] : ["shops", "problem-photo", path],
    queryFn: () => (helpr ? taskPhotoUrl(path) : readyPhotoUrl(path)),
    staleTime: 5 * 60_000,
  });
  if (url.isError || url.data === null) return <p className="text-xs" role="alert">{failText}</p>;
  if (!url.data) return <div className="aspect-square w-full max-w-40 rounded-lg bg-muted" aria-hidden />;
  const src = url.data;
  return (
    <PhotoOpenButton className="block w-full max-w-40 rounded-lg" onClick={() => onOpen(src, alt)} aria-label={`Open ${alt.toLowerCase()}`}>
      <img loading="lazy" src={src} alt={alt} className="aspect-square w-full rounded-lg object-cover" />
    </PhotoOpenButton>
  );
}

/**
 * SHO-442: the two sides of an "I didn't get it", side by side as DeclutterProblemCase draws them. The shop's side is
 * when it marked the order ready and its ready (or left-out) photo; the buyer's side is when they reported it and their
 * photo. The Helpr's answer photo (20261107035259), when there is one, stays under the buyer's side. SHO-442: on a Helpr
 * delivery, "Helpr picked it up" sits on the shop's side and "Helpr dropped it off" on the buyer's, as
 * DeclutterProblemCase's sideShots does; every photo opens in the viewer.
 */
function ProblemSides({ p }: { p: Problem }) {
  const single = useSinglePhotoViewer();
  const buyerPhoto = p.problem_photo_path && isShopProblemPhotoPath(p.problem_photo_path) ? p.problem_photo_path : null;
  const helprPhoto = p.problem_photo_path && !buyerPhoto ? p.problem_photo_path : null;
  const helprDelivery = p.fulfillment === "helpr_delivers";
  const helprPickup = helprDelivery ? p.helpr_pickup_photo_path ?? null : null;
  const helprDropoff = helprDelivery ? p.helpr_dropoff_photo_path ?? null : null;
  return (
    <section className="grid max-w-md grid-cols-2 gap-3" aria-label="Both sides, side by side" data-testid="admin-shops-problem-sides">
      <div className="min-w-0 space-y-1">
        <h5 className="text-xs font-semibold">Shop's side</h5>
        <p className="text-xs text-muted-foreground">{p.ready_at ? `Marked ready ${whenShort(p.ready_at)}` : "Never marked ready"}</p>
        {p.ready_photo_path ? (
          <div data-testid="admin-shops-ready-photo">
            <ShopHandoverPhoto path={p.ready_photo_path} alt="The shop's photo of the order" failText="The shop's photo couldn't load." onOpen={single.show} />
          </div>
        ) : <p className="text-xs text-muted-foreground">No photo from the shop.</p>}
        {helprPickup && (
          <div data-testid="admin-shops-helpr-pickup-photo">
            <p className="text-xs font-semibold">Helpr picked it up</p>
            <ShopHandoverPhoto helpr path={helprPickup} alt="Helpr picked it up" failText="The Helpr's photo couldn't load." onOpen={single.show} />
          </div>
        )}
        {helprDelivery && !helprPickup && <p className="text-xs text-muted-foreground">No pickup photo from the Helpr.</p>}
      </div>
      <div className="min-w-0 space-y-1">
        <h5 className="text-xs font-semibold">Buyer's side</h5>
        <p className="text-xs text-muted-foreground">Reported {whenShort(p.problem_at)}</p>
        {buyerPhoto && (
          <div data-testid="admin-shops-problem-photo">
            <ShopHandoverPhoto path={buyerPhoto} alt="The buyer's photo with their report" failText="The buyer's photo couldn't load." onOpen={single.show} />
          </div>
        )}
        {!buyerPhoto && !helprPhoto && <p className="text-xs text-muted-foreground">No photo from the buyer.</p>}
        {helprPhoto && (
          <div data-testid="admin-shops-problem-photo">
            <ShopHandoverPhoto helpr path={helprPhoto} alt="The Helpr's photo with their answer" failText="The Helpr's photo couldn't load." onOpen={single.show} />
          </div>
        )}
        {helprDropoff && (
          <div data-testid="admin-shops-helpr-dropoff-photo">
            <p className="text-xs font-semibold">Helpr dropped it off</p>
            <ShopHandoverPhoto helpr path={helprDropoff} alt="Helpr dropped it off" failText="The Helpr's photo couldn't load." onOpen={single.show} />
          </div>
        )}
        {helprDelivery && !helprDropoff && <p className="text-xs text-muted-foreground">No photo from the Helpr at drop-off.</p>}
      </div>
      {single.viewer}
    </section>
  );
}
